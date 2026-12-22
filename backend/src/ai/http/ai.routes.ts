// HTTP endpoints of the assistant under /api/ai: status, chat (streamed), chat history, and confirm/dismiss.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { currentUser, requireAuth } from '../../auth/middleware.js';
import { config } from '../../config.js';
import { ApiError } from '../../http/errors.js';
import { parseBody, parseParams } from '../../http/validate.js';
import { message } from '../../i18n/messages.js';
import * as catalog from '../../services/catalog.service.js';
import { actionCards, confirmAction, dismissAction } from '../actions/actions.service.js';
import * as store from '../memory/conversation.store.js';
import type { ChatService } from '../orchestrator/chat.service.js';
import { openEventStream } from './sse.js';

export const MAX_MESSAGE_LENGTH = 1000;

/** The body of POST /ai/chat. `context.productId` is the product page the customer has open, if any. */
const chatBody = z.object({
  conversationId: z.uuid().optional(),
  message: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
  context: z.object({ productId: z.number().int().positive().max(2_147_483_647).optional() }).default({}),
});

/** `chat` is null when the assistant is switched off: the endpoints then say so, the shop runs on. */
export function createAiRouter(chat: ChatService | null): Router {
  const router = Router();

  const chatLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: config.AI_CHAT_LIMIT_PER_10_MIN,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => process.env['NODE_ENV'] === 'test',
    handler: (_req, _res, next) => next(new ApiError(429, 'ai.tooManyMessages')),
  });

  router.get('/ai/status', (_req, res) => {
    res.json({ enabled: chat !== null });
  });

  /** Answers as a server-sent event stream (see runtime/events.ts for the event types). */
  router.post('/ai/chat', chatLimiter, async (req, res) => {
    if (!chat) throw new ApiError(503, 'ai.disabled');
    const body = parseBody(chatBody, req.body);

    // If the browser disconnects, the model and the tools are stopped, so no more tokens are spent on it.
    const abort = new AbortController();
    res.on('close', () => abort.abort());

    const stream = openEventStream(res);
    try {
      await chat.handle(
        {
          conversationId: body.conversationId,
          message: body.message,
          productId: body.context.productId,
          user: req.user,
          uiLang: req.lang,
        },
        stream.send,
        abort.signal,
      );
    } catch (err) {
      // Errors after a disconnect are not reported, because nobody is listening any more.
      if (!abort.signal.aborted) {
        req.log.error({ err }, 'AI chat failed');
        const text = err instanceof ApiError ? message(req.lang, err.key, err.args) : message(req.lang, 'ai.failed');
        stream.send({ type: 'error', message: text });
      }
    } finally {
      stream.end();
    }
  });

  /** The messages of a chat, so the panel can show it again after a reload. */
  router.get('/ai/conversations/:id', async (req, res) => {
    const { id } = parseParams(z.object({ id: z.uuid() }), req.params);
    const messages = await store.conversationMessages(id, req.user);
    const [products, actions] = await Promise.all([
      catalog.byIds([...new Set(messages.flatMap((m) => m.productIds))], req.lang),
      actionCards(
        messages.flatMap((m) => m.actionIds),
        req.user?.id,
        req.lang,
      ),
    ]);
    const productById = new Map(products.map((p) => [p.id, p]));
    const actionById = new Map(actions.map((a) => [a.id, a]));
    res.json({
      id,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
        products: m.productIds.flatMap((pid) => productById.get(pid) ?? []),
        actions: m.actionIds.flatMap((aid) => actionById.get(aid) ?? []),
        links: m.links,
      })),
    });
  });

  // Confirm or dismiss a change the assistant proposed. Only the customer it was proposed to can.
  // These work even while the assistant is switched off: they run the normal shop services.
  const actionId = z.object({ id: z.uuid() });

  router.post('/ai/actions/:id/confirm', requireAuth, async (req, res) => {
    const { id } = parseParams(actionId, req.params);
    res.json(await confirmAction(currentUser(req), id, req.lang));
  });

  router.post('/ai/actions/:id/dismiss', requireAuth, async (req, res) => {
    const { id } = parseParams(actionId, req.params);
    res.json({ action: await dismissAction(currentUser(req), id, req.lang) });
  });

  return router;
}
