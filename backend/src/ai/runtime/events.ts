import type { ProductSummaryDto } from '../../domain/dto.js';

/*
 * What the chat endpoint streams to the browser (one server-sent event each). The frontend mirrors
 * these types in src/lib/assistant.ts.
 */

/**
 * A button to a page of the shop. Only these pages exist, so the model can never send the customer
 * to an address of its choosing; the browser turns the kind into a route.
 */
export type ChatLink =
  | { kind: 'signIn' }
  | { kind: 'cart' }
  | { kind: 'wishlist' }
  | { kind: 'orders' }
  | { kind: 'order'; orderId: number };

/** The state of a proposed change as the browser shows it. EXPIRED is worked out when the card is read. */
export type ActionCardStatus = 'PENDING' | 'CONFIRMED' | 'DISMISSED' | 'FAILED' | 'EXPIRED';

/**
 * A change the assistant proposed, waiting for the customer's click (docs/AI_AGENTS_PLAN.md section
 * 6). The card says exactly what confirming will do; prices and names are read live.
 */
export interface ActionCard {
  id: string;
  type: 'CART_ADD' | 'CART_SET_QUANTITY' | 'CART_REMOVE' | 'MOVE_TO_WISHLIST' | 'CANCEL_ORDER';
  status: ActionCardStatus;
  expiresAt: string;
  product?: { id: number; name: string; imageUrl: string; price: number };
  /** CART_ADD: how many to add. CART_SET_QUANTITY: the new quantity. */
  quantity?: number;
  order?: { id: number; orderNumber: string; total: number; itemCount: number; paid: boolean };
}

export type ChatEvent =
  /** First event: the conversation to continue with next time. */
  | { type: 'conversation'; id: string }
  /** A short progress line while tools run ("Searching products…"). */
  | { type: 'status'; text: string }
  /** The next piece of the answer text. */
  | { type: 'text'; delta: string }
  /** Products to show as cards, with live prices and stock, in the shop's language. */
  | { type: 'products'; products: ProductSummaryDto[] }
  /** A proposed change with Confirm / Dismiss buttons. */
  | { type: 'action'; action: ActionCard }
  | { type: 'link'; link: ChatLink }
  | { type: 'done' }
  /** Something went wrong; the message is already in the customer's language. */
  | { type: 'error'; message: string };

export type ChatEventSink = (event: ChatEvent) => void;
