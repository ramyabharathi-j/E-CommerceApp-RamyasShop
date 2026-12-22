import { asc, desc, eq, sql } from 'drizzle-orm';
import type { AuthUser } from '../../auth/jwt.js';
import { db } from '../../db/client.js';
import { aiConversations, aiMessages, type AiMessageRow } from '../../db/schema.js';
import { ApiError } from '../../http/errors.js';
import type { ChatLink } from '../runtime/events.js';

/*
 * Chat history in Postgres. Only the visible text of each turn is kept (plus the products, cards and
 * page buttons shown with it), not tool calls: it is what the customer saw, it keeps follow-up
 * requests small, and the agent can look products up again by id. A conversation started while
 * signed in belongs to that customer; one started signed out is reachable by its random id and is
 * claimed on sign-in.
 */

export interface StoredMessage {
  role: 'user' | 'assistant';
  content: string;
  productIds: number[];
  actionIds: string[];
  links: ChatLink[];
}

export interface NewMessage extends StoredMessage {
  agent?: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs?: number;
}

/** How many earlier messages are sent to the model with a new one. */
export const HISTORY_LIMIT = 20;

/** The shape of a UUID; anything else is rejected before it reaches the database. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Finds a conversation the caller may use. A conversation with an owner is only visible to that owner;
 * the error is "not found" either way. Returns undefined when there is no such conversation.
 */
async function find(id: string, user: AuthUser | undefined) {
  if (!UUID.test(id)) return undefined;
  const conversation = await db.query.aiConversations.findFirst({ where: eq(aiConversations.id, id) });
  if (!conversation) return undefined;
  if (conversation.userId !== null && conversation.userId !== user?.id) throw ApiError.notFound();
  return conversation;
}

/** Continues the given conversation, or starts a new one when there is none (or it was deleted). */
export async function openConversation(id: string | undefined, user: AuthUser | undefined): Promise<string> {
  const existing = id ? await find(id, user) : undefined;
  if (existing) {
    // Refresh the activity time; a signed-out chat that is continued while signed in is claimed by that customer.
    await db
      .update(aiConversations)
      .set({ lastActiveAt: sql`now()`, ...(existing.userId === null && user ? { userId: user.id } : {}) })
      .where(eq(aiConversations.id, existing.id));
    return existing.id;
  }
  const [created] = await db
    .insert(aiConversations)
    .values({ userId: user?.id ?? null })
    .returning({ id: aiConversations.id });
  return created!.id;
}

const toStored = (r: AiMessageRow): StoredMessage => ({
  role: r.role,
  content: r.content,
  productIds: r.productIds,
  actionIds: r.actionIds,
  links: r.links,
});

/** The latest messages of a conversation, oldest first. */
export async function recentMessages(conversationId: string, limit = HISTORY_LIMIT): Promise<StoredMessage[]> {
  const rows = await db
    .select()
    .from(aiMessages)
    .where(eq(aiMessages.conversationId, conversationId))
    .orderBy(desc(aiMessages.id))
    .limit(limit);
  return rows.reverse().map(toStored);
}

/** Every message, for showing the chat again after a reload. Throws 404 for someone else's chat. */
export async function conversationMessages(id: string, user: AuthUser | undefined): Promise<StoredMessage[]> {
  const conversation = await find(id, user);
  if (!conversation) throw ApiError.notFound();
  const rows = await db
    .select()
    .from(aiMessages)
    .where(eq(aiMessages.conversationId, conversation.id))
    .orderBy(asc(aiMessages.id));
  return rows.map(toStored);
}

export async function appendMessage(conversationId: string, m: NewMessage): Promise<void> {
  await db.insert(aiMessages).values({ conversationId, ...m });
}
