// Tools that show things to the customer (product cards and page buttons) rather than fetch data.
import { z } from 'zod';
import * as catalog from '../../services/catalog.service.js';
import { myOrder } from '../../services/order.service.js';
import type { ChatLink } from '../runtime/events.js';
import { defineTool, signedInUser, ToolError } from './tool.js';

/**
 * How an agent recommends products: it names ids, the shop renders them as product cards with live
 * prices, stock and its own add-to-cart button. Only ids that a tool returned in this conversation
 * are accepted, so the model cannot show a product it never looked up.
 */
export const showProducts = defineTool({
  name: 'show_products',
  description:
    'Show products to the customer as product cards (picture, live price, rating, add-to-cart button), best ' +
    'first. Call it once with your recommendations before writing the answer. Only ids returned by other tools ' +
    'in this conversation are accepted.',
  input: z.object({
    productIds: z.array(z.number().int().positive().max(2_147_483_647)).min(1).max(8),
  }),
  async run({ productIds }, ctx) {
    const wanted = [...new Set(productIds)];
    const accepted = wanted.filter((id) => ctx.turn.knownProductIds.has(id) && !ctx.turn.shownProductIds.includes(id));
    // Reload the accepted products, so the cards show the live price and stock.
    const cards = await catalog.byIds(accepted, ctx.lang);
    if (cards.length) {
      ctx.turn.shownProductIds.push(...cards.map((c) => c.id));
      ctx.emit({ type: 'products', products: cards });
    }
    // Tell the model which ids were not shown and why, so it can correct itself.
    const rejected = wanted.filter((id) => !cards.some((c) => c.id === id));
    return rejected.length
      ? {
          shown: cards.map((c) => c.id),
          notShown: rejected,
          reason: 'Not found by a tool in this conversation, already shown, or no longer available.',
        }
      : { shown: cards.map((c) => c.id) };
  },
});

const LINK_PAGES = ['cart', 'wishlist', 'orders', 'order'] as const;

/**
 * A button to one of the shop's own pages. The model picks a page, never an address, and an order
 * link is only offered for the customer's own order.
 */
export const showLink = defineTool({
  name: 'show_link',
  description:
    'Shows the customer a button to a page of the shop: "cart", "wishlist", "orders" (all orders) or "order" (one order; needs orderId).',
  input: z.object({
    page: z.enum(LINK_PAGES),
    orderId: z.number().int().positive().max(2_147_483_647).optional(),
  }),
  async run({ page, orderId }, ctx) {
    const user = signedInUser(ctx);
    let link: ChatLink;
    if (page === 'order') {
      if (orderId === undefined) throw new ToolError('page "order" needs an orderId.');
      // Loading the order checks that it belongs to this customer; someone else's order is "not found".
      await myOrder(user.id, orderId, ctx.lang);
      link = { kind: 'order', orderId };
    } else {
      link = { kind: page };
    }
    if (!ctx.turn.links.some((l) => JSON.stringify(l) === JSON.stringify(link))) {
      ctx.turn.links.push(link);
      ctx.emit({ type: 'link', link });
    }
    return { shown: link };
  },
});
