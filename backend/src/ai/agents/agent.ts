import type { Effort } from '../llm/llm-client.js';
import type { AiTool } from '../tools/tool.js';

/**
 * A specialist agent is configuration, not code: a prompt, a model setting and an allow-list of
 * tools. The generic runner (runtime/agent-runner.ts) executes any spec. A new specialist (product
 * Q&A, order support, FAQ) is a new spec in the registry plus its tools.
 */
export interface AgentSpec {
  /** Stable id, also the router's label for it ("shopping-assistant"). */
  readonly id: string;
  /** One or two sentences for the router: which messages belong to this agent. */
  readonly routingDescription: string;
  readonly model: string;
  readonly effort: Effort;
  readonly maxTokens: number;
  /** Tool rounds per turn before the agent must answer with what it has. */
  readonly maxToolRounds: number;
  /** The instructions for the model. Stable text, so the API can cache it. */
  readonly systemPrompt: string;
  /** The tools this agent may call; it cannot call any other tool. */
  readonly tools: readonly AiTool[];
  /**
   * What must be true before the agent runs; the supervisor enforces it, not the model. signIn: the
   * customer is asked to sign in first. productPage: without an open product page the message goes
   * to the shopping assistant instead.
   */
  readonly requires?: { readonly signIn?: boolean; readonly productPage?: boolean };
}
