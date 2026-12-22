import type { Router } from 'express';
import { aiEnabled, config } from '../config.js';
import { createAgentRegistry } from './agents/registry.js';
import { createAiRouter } from './http/ai.routes.js';
import { AnthropicLlmClient } from './llm/anthropic-client.js';
import type { LlmClient } from './llm/llm-client.js';
import { createChatService } from './orchestrator/chat.service.js';
import { createRouter } from './orchestrator/router.js';

/*
 * The AI module's composition root. Everything else in src/ai is wired together here, so the rest of
 * the app sees one router. Tests pass their own LlmClient; in production it is the Claude API, and
 * without an API key (or with AI_ENABLED=false) the assistant is off and the shop runs unchanged.
 */

export { startSearchIndexing, syncSearchIndex } from './rag/indexer.js';
export type { LlmClient } from './llm/llm-client.js';

/**
 * Builds the router for the /api/ai endpoints. Without a model client the chat endpoint answers
 * "not available", but the action endpoints still work.
 */
export function createAiModule(options: { llm?: LlmClient } = {}): Router {
  const llm = options.llm ?? (aiEnabled ? new AnthropicLlmClient(config.ANTHROPIC_API_KEY!) : null);
  if (!llm) return createAiRouter(null);

  const registry = createAgentRegistry({ model: config.AI_MODEL });
  const router = createRouter({ llm, registry, model: config.AI_ROUTER_MODEL ?? config.AI_MODEL });
  return createAiRouter(createChatService({ llm, registry, router }));
}
