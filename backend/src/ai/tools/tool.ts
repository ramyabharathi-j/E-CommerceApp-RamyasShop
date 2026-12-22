import { z } from 'zod';
import type { AuthUser } from '../../auth/jwt.js';
import type { Lang, MessageKey } from '../../i18n/messages.js';
import type { ToolDefinition } from '../llm/llm-client.js';
import type { ChatEventSink, ChatLink } from '../runtime/events.js';

/*
 * A tool is a typed function the model may call. Tools are thin wrappers around the existing
 * services, so business rules stay in one place. Identity and language come from the context,
 * never from the model's arguments.
 */

/** What tools may read and record during one chat turn. */
export interface TurnState {
  /** Products the tools returned in this conversation; only these may be shown as cards. */
  readonly knownProductIds: Set<number>;
  /** Products already shown as cards in this turn, in order. */
  readonly shownProductIds: number[];
  /** Confirmation cards proposed in this turn, in order. */
  readonly actionIds: string[];
  /** Page buttons shown in this turn. */
  readonly links: ChatLink[];
}

export interface ToolContext {
  readonly conversationId: string;
  /** The shop's language: product names and categories come back in it. */
  readonly lang: Lang;
  /** The language of the answer; texts the agent quotes (policies, reviews) are preferred in it. */
  readonly replyLang: Lang;
  /** The signed-in customer, from the JWT. */
  readonly user: AuthUser | undefined;
  /** The product page the customer has open, if any. */
  readonly productId: number | undefined;
  readonly turn: TurnState;
  readonly emit: ChatEventSink;
}

/**
 * A problem only the model needs to know about ("no product page is open"): it gets the message as
 * the tool's error result and can recover. Problems the customer could see use ApiError instead.
 */
export class ToolError extends Error {
  override readonly name = 'ToolError';
}

/** The signed-in customer. Tools with personal data call this, so identity always comes from the JWT. */
export function signedInUser(ctx: ToolContext): AuthUser {
  if (!ctx.user) throw new ToolError('The customer is not signed in. Ask them to sign in first.');
  return ctx.user;
}

export interface AiTool<S extends z.ZodType = z.ZodType> {
  readonly name: string;
  /** Read by the model: say what the tool does and when to use it. */
  readonly description: string;
  readonly input: S;
  /** Progress line shown while the tool runs; none for instant tools. */
  readonly status?: MessageKey;
  /** The result is sent to the model as JSON. Throw ApiError for problems the model should see. */
  run(input: z.output<S>, ctx: ToolContext): Promise<unknown>;
}

/** Identity helper: gives the tool's type checks (input type follows the schema) without changing the tool. */
export const defineTool = <S extends z.ZodType>(tool: AiTool<S>): AiTool<S> => tool;

/** The definition sent to the API. Inputs stream as generated; the runner validates them with `input`. */
export function toToolDefinition(tool: AiTool): ToolDefinition {
  const schema = z.toJSONSchema(tool.input, { io: 'input' }) as Record<string, unknown>;
  delete schema['$schema'];
  return {
    name: tool.name,
    description: tool.description,
    input_schema: { ...schema, type: 'object' },
    // Lets the API stream the arguments as they are generated, without waiting for the whole JSON.
    eager_input_streaming: true,
  };
}
