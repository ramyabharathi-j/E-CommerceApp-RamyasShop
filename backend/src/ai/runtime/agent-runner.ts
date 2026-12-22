import { z } from 'zod';
import { ApiError } from '../../http/errors.js';
import { message } from '../../i18n/messages.js';
import { logger } from '../../logger.js';
import type { AgentSpec } from '../agents/agent.js';
import {
  addUsage,
  NO_USAGE,
  type LlmClient,
  type MessageParam,
  type ToolResultBlockParam,
  type ToolUseBlock,
  type Usage,
} from '../llm/llm-client.js';
import { toToolDefinition, ToolError, type AiTool, type ToolContext } from '../tools/tool.js';

/*
 * The tool loop shared by every agent: stream a turn, run the tools it asks for (in parallel, all
 * results in one message), repeat until it answers. Inputs are validated before any tool runs, a
 * failing tool becomes an error result the model can recover from, and a declined or truncated turn
 * never runs its tools.
 */

export type RunOutcome = 'answered' | 'declined' | 'truncated' | 'round-limit';

export interface AgentRunResult {
  text: string;
  outcome: RunOutcome;
  usage: Usage;
  /** Names of the tools that were called, in order (for the log). */
  toolCalls: string[];
}

export interface AgentRunInput {
  agent: AgentSpec;
  llm: LlmClient;
  /** Earlier turns, then the new user message last. */
  messages: MessageParam[];
  ctx: ToolContext;
  signal?: AbortSignal;
}

const errorResult = (id: string, content: string): ToolResultBlockParam => ({
  type: 'tool_result',
  tool_use_id: id,
  is_error: true,
  content,
});

async function runTool(tool: AiTool | undefined, block: ToolUseBlock, ctx: ToolContext): Promise<ToolResultBlockParam> {
  if (!tool) return errorResult(block.id, `Unknown tool "${block.name}".`);
  const parsed = tool.input.safeParse(block.input);
  if (!parsed.success) {
    // Inputs stream unvalidated (eager input streaming), so this is where a bad one is caught.
    return errorResult(
      block.id,
      JSON.stringify({ INVALID_INPUT: JSON.stringify(block.input), problems: z.prettifyError(parsed.error) }),
    );
  }
  try {
    const output = await tool.run(parsed.data, ctx);
    return { type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(output) };
  } catch (err) {
    // ToolError and ApiError are expected problems: their message goes to the model (ApiError in English).
    if (err instanceof ToolError) return errorResult(block.id, err.message);
    if (err instanceof ApiError) return errorResult(block.id, message('en', err.key, err.args));
    // Anything else is a bug or an outage: it is logged, and the model gets a neutral message.
    logger.error({ err, tool: block.name }, 'AI tool failed');
    return errorResult(block.id, 'The tool failed unexpectedly. Try again or continue without it.');
  }
}

export async function runAgent({ agent, llm, messages: initial, ctx, signal }: AgentRunInput): Promise<AgentRunResult> {
  const tools = new Map(agent.tools.map((t) => [t.name, t]));
  const definitions = agent.tools.map(toToolDefinition);
  const messages = [...initial];
  const toolCalls: string[] = [];
  let usage = NO_USAGE;
  let text = '';

  // Rounds: each round is one model call. The last round allows no tools, so the model must answer.
  for (let round = 0; round <= agent.maxToolRounds; round++) {
    const lastRound = round === agent.maxToolRounds;
    let roundStarted = false;
    const turn = await llm.streamTurn(
      {
        model: agent.model,
        effort: agent.effort,
        maxTokens: agent.maxTokens,
        system: agent.systemPrompt,
        tools: definitions,
        // Out of rounds: answer with what has been found so far.
        toolChoice: lastRound ? 'none' : 'auto',
        messages,
      },
      (delta) => {
        // Text written before and after tool calls reads as separate paragraphs.
        const piece = !roundStarted && text ? `\n\n${delta}` : delta;
        roundStarted = true;
        text += piece;
        ctx.emit({ type: 'text', delta: piece });
      },
      signal,
    );
    usage = addUsage(usage, turn.usage);

    if (turn.stopReason === 'refusal') return { text, outcome: 'declined', usage, toolCalls };
    // The API paused a long turn: send back what it has written and continue.
    if (turn.stopReason === 'pause_turn') {
      messages.push({ role: 'assistant', content: turn.content });
      continue;
    }
    const uses = turn.content.filter((b): b is ToolUseBlock => b.type === 'tool_use');
    if (!uses.length) return { text, outcome: 'answered', usage, toolCalls };
    // A tool input cut off by max_tokens may still parse: never run it.
    if (turn.stopReason === 'max_tokens') return { text, outcome: 'truncated', usage, toolCalls };

    // Show the progress line of the first tool that has one (for example "Searching products…").
    const status = uses.map((u) => tools.get(u.name)?.status).find((s) => s !== undefined);
    if (status) ctx.emit({ type: 'status', text: message(ctx.lang, status) });
    toolCalls.push(...uses.map((u) => u.name));

    messages.push({ role: 'assistant', content: turn.content });
    const results = await Promise.all(uses.map((u) => runTool(tools.get(u.name), u, ctx)));
    messages.push({ role: 'user', content: results });
  }
  return { text, outcome: 'round-limit', usage, toolCalls };
}
