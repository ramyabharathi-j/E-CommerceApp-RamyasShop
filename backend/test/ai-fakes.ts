import request from 'supertest';
import { createApp } from '../src/app.js';
import type {
  ContentBlock,
  LlmClient,
  MessageParam,
  StopReason,
  StructuredRequest,
  StructuredResult,
  TurnRequest,
  TurnResult,
} from '../src/ai/llm/llm-client.js';

/*
 * A scripted stand-in for the Claude API: the router's decisions and the agent's turns are queued by
 * the test, and every request is recorded so the test can check what the model would have seen.
 */

export interface RouteScript {
  agent: string;
  confidence?: number;
  language?: 'en' | 'de';
  needsClarification?: boolean;
  reply?: string | null;
}

/** Builds the agent's next turn; it may read the conversation so far (e.g. earlier tool results). */
export type TurnScript = (request: TurnRequest) => { blocks: ContentBlock[]; stopReason?: StopReason };

let ids = 0;
export const text = (value: string) => ({ type: 'text', text: value, citations: null }) as unknown as ContentBlock;
export const toolUse = (name: string, input: unknown) =>
  ({ type: 'tool_use', id: `toolu_${++ids}`, name, input }) as unknown as ContentBlock;

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** The tool results in the latest user message (parsed when they are JSON). */
export function lastToolResults(messages: MessageParam[]): { content: unknown; isError: boolean }[] {
  const content = messages.at(-1)?.content;
  if (!Array.isArray(content)) return [];
  return content.flatMap((b) =>
    b.type === 'tool_result' ? [{ content: parseJson(String(b.content)), isError: b.is_error === true }] : [],
  );
}

export class ScriptedLlm implements LlmClient {
  readonly routes: RouteScript[] = [];
  readonly turns: TurnScript[] = [];
  readonly routerRequests: StructuredRequest<unknown>[] = [];
  readonly turnRequests: TurnRequest[] = [];

  async streamTurn(request: TurnRequest, onText: (delta: string) => void): Promise<TurnResult> {
    // Snapshot: the runner keeps appending to the same array.
    this.turnRequests.push({ ...request, messages: [...request.messages] });
    const script = this.turns.shift();
    if (!script) throw new Error('No scripted turn left');
    const { blocks, stopReason } = script(request);
    for (const b of blocks) if (b.type === 'text') onText(b.text);
    const hasTool = blocks.some((b) => b.type === 'tool_use');
    return {
      content: blocks,
      stopReason: stopReason ?? (hasTool ? 'tool_use' : 'end_turn'),
      usage: { inputTokens: 100, cachedInputTokens: 0, outputTokens: 20 },
    };
  }

  async structured<T>(request: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.routerRequests.push(request as StructuredRequest<unknown>);
    const route = this.routes.shift();
    if (!route) throw new Error('No scripted route left');
    const value = request.schema.parse({
      confidence: 0.9,
      language: 'en',
      needsClarification: false,
      reply: null,
      ...route,
    });
    return { value, usage: { inputTokens: 50, cachedInputTokens: 0, outputTokens: 10 } };
  }
}

export interface SseEvent {
  type: string;
  [key: string]: unknown;
}

/** Splits a server-sent event stream into its events. */
export function parseSse(body: string): SseEvent[] {
  return body
    .split('\n\n')
    .map((frame) => frame.split('\n').find((line) => line.startsWith('data: ')))
    .filter((line): line is string => line !== undefined)
    .map((line) => JSON.parse(line.slice(6)) as SseEvent);
}

/** A fresh app whose assistant talks to a scripted model; `chat` posts a message and returns the events. */
export function scriptedApp() {
  const llm = new ScriptedLlm();
  const app = createApp({ llm });
  const chat = (body: object, headers: Record<string, string> = {}) =>
    request(app)
      .post('/api/ai/chat')
      .set(headers)
      .send(body)
      .expect(200)
      .expect('Content-Type', /text\/event-stream/)
      .then((res) => parseSse(res.text));
  return { llm, app, chat };
}

export const ofType = (events: SseEvent[], type: string) => events.filter((e) => e.type === type);

export const answerText = (events: SseEvent[]) =>
  ofType(events, 'text')
    .map((e) => e.delta)
    .join('');
