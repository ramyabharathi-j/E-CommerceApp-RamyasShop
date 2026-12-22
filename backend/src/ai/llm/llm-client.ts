import type Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';

/*
 * The port between the AI module and the model provider. Agents, the router and the runner only
 * know this interface; src/ai/llm/anthropic-client.ts implements it with the Anthropic SDK, and the
 * tests implement it with a scripted fake. Message and block types are the SDK's own.
 */

export type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
export type ContentBlock = Anthropic.Beta.Messages.BetaContentBlock;
export type ToolUseBlock = Anthropic.Beta.Messages.BetaToolUseBlock;
export type ToolResultBlockParam = Anthropic.Beta.Messages.BetaToolResultBlockParam;
export type ToolDefinition = Anthropic.Beta.Messages.BetaTool;
export type StopReason = Anthropic.Beta.Messages.BetaStopReason;

/** How much thinking the model may spend: low for routing, medium for chat, high for hard tasks. */
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface Usage {
  /** All input tokens, cached or not. */
  inputTokens: number;
  /** The part of inputTokens read from the prompt cache (billed at a tenth). */
  cachedInputTokens: number;
  outputTokens: number;
}

export const NO_USAGE: Usage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };

export const addUsage = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  cachedInputTokens: a.cachedInputTokens + b.cachedInputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
});

export interface TurnRequest {
  model: string;
  effort: Effort;
  maxTokens: number;
  /** Stable text (cached by the provider): never put per-request data here. */
  system: string;
  tools: ToolDefinition[];
  /** "none" lets the model answer from what it has, without another tool call. */
  toolChoice?: 'auto' | 'none';
  messages: MessageParam[];
}

export interface TurnResult {
  content: ContentBlock[];
  stopReason: StopReason | null;
  usage: Usage;
}

export interface StructuredRequest<T> {
  model: string;
  effort: Effort;
  maxTokens: number;
  system: string;
  messages: MessageParam[];
  schema: z.ZodType<T>;
}

export interface StructuredResult<T> {
  /** null when the model declined or its answer did not match the schema. */
  value: T | null;
  usage: Usage;
}

export interface LlmClient {
  /** One assistant turn, streamed: `onText` receives the visible answer as it is written. */
  streamTurn(request: TurnRequest, onText: (delta: string) => void, signal?: AbortSignal): Promise<TurnResult>;
  /** One answer that must match `schema` (structured output). */
  structured<T>(request: StructuredRequest<T>, signal?: AbortSignal): Promise<StructuredResult<T>>;
}
