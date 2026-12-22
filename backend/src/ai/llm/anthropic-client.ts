// The Claude API client: the only file that talks to Anthropic's SDK.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { LlmClient, StructuredRequest, StructuredResult, TurnRequest, TurnResult, Usage } from './llm-client.js';

/**
 * Server-side fallback: if the model declines a request for policy reasons, the API retries it on
 * the model's default fallback inside the same call. Only some models offer it (Haiku has none, and
 * a fallback setting there is useless or rejected), so it is sent only for those. A request that is
 * still declined comes back with stop_reason "refusal", which the runner and the router handle.
 */
const MODELS_WITH_SERVER_FALLBACK = new Set([
  'claude-fable-5-2',
  'claude-mythos-5-2',
  'claude-fable-5-1',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-sonnet-5-5',
]);

const serverFallback = (model: string) =>
  MODELS_WITH_SERVER_FALLBACK.has(model)
    ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
    : {};

const usageOf = (u: {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number | null;
  cache_read_input_tokens: number | null;
}): Usage => {
  const cached = u.cache_read_input_tokens ?? 0;
  return {
    // input_tokens counts only what was neither read from nor written to the cache.
    inputTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + cached,
    cachedInputTokens: cached,
    outputTokens: u.output_tokens,
  };
};

/** The production LlmClient, backed by the Claude API (Messages API, beta namespace for fallbacks and parse). */
export class AnthropicLlmClient implements LlmClient {
  private readonly client: Anthropic;

  constructor(apiKey: string) {
    // The SDK retries rate limits, overloads and dropped connections twice by itself.
    this.client = new Anthropic({ apiKey, timeout: 90_000, maxRetries: 2 });
  }

  async streamTurn(request: TurnRequest, onText: (delta: string) => void, signal?: AbortSignal): Promise<TurnResult> {
    const stream = this.client.beta.messages.stream(
      {
        model: request.model,
        max_tokens: request.maxTokens,
        ...serverFallback(request.model),
        output_config: { effort: request.effort },
        // Tools and the system prompt never change between requests: cache them...
        system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
        // ...and the conversation so far, so each tool round re-reads the previous one from cache.
        cache_control: { type: 'ephemeral' },
        tools: request.tools,
        tool_choice: { type: request.toolChoice ?? 'auto' },
        messages: request.messages,
      },
      { signal },
    );
    stream.on('text', onText);
    const message = await stream.finalMessage();
    return { content: message.content, stopReason: message.stop_reason, usage: usageOf(message.usage) };
  }

  async structured<T>(request: StructuredRequest<T>, signal?: AbortSignal): Promise<StructuredResult<T>> {
    const message = await this.client.beta.messages.parse(
      {
        model: request.model,
        max_tokens: request.maxTokens,
        ...serverFallback(request.model),
        output_config: { effort: request.effort, format: betaZodOutputFormat(request.schema) },
        system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
        messages: request.messages,
      },
      { signal },
    );
    const declined = message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens';
    return { value: declined ? null : (message.parsed_output ?? null), usage: usageOf(message.usage) };
  }
}
