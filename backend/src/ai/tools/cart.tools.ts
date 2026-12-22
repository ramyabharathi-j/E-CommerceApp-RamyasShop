import { z } from 'zod';
import { euros, FREE_SHIPPING_FROM_CENTS, toCents } from '../../domain/money.js';
import { getCart as readCart, MAX_QTY_PER_ITEM, type CartDto } from '../../services/cart.service.js';
import { propose, type Proposal } from '../actions/actions.service.js';
import { defineTool, signedInUser, ToolError, type ToolContext } from './tool.js';

/*
 * The cart assistant's tools. Reading is direct; every change is only a proposal: the customer sees
 * a confirmation card and the cart changes when they click it (see actions/actions.service.ts).
 */

const productId = z.number().int().positive().max(2_147_483_647);
/** Enough for any sensible request; more in one answer would be a runaway loop. */
const MAX_PROPOSALS_PER_TURN = 5;

function cartView(cart: CartDto) {
  const subtotal = toCents(cart.subtotal);
  return {
    items: cart.items.map((i) => ({
      productId: i.productId,
      name: i.name,
      quantity: i.quantity,
      price: i.price,
      lineTotal: i.lineTotal,
      inStock: i.stock >= i.quantity,
      ...(i.stock < i.quantity ? { onlyLeft: i.stock } : {}),
    })),
    itemCount: cart.itemCount,
    subtotal: cart.subtotal,
    deliveryFee: cart.shippingFee,
    total: cart.total,
    freeDeliveryFrom: cart.freeShippingThreshold,
    // Null for an empty cart, otherwise the amount still missing for free delivery (0 once reached).
    missingForFreeDelivery: subtotal > 0 ? euros(Math.max(FREE_SHIPPING_FROM_CENTS - subtotal, 0)) : null,
    maxPerItem: MAX_QTY_PER_ITEM,
  };
}

/** Stores the proposal, shows its card, and tells the model that nothing has happened yet. */
async function proposeChange(ctx: ToolContext, proposal: Proposal) {
  const user = signedInUser(ctx);
  if (ctx.turn.actionIds.length >= MAX_PROPOSALS_PER_TURN) {
    throw new ToolError('Too many changes in one answer. Ask the customer to confirm these first.');
  }
  const card = await propose(user, ctx.conversationId, proposal, ctx.lang);
  ctx.turn.actionIds.push(card.id);
  ctx.emit({ type: 'action', action: card });
  return {
    proposed: { type: card.type, product: card.product?.name, quantity: card.quantity, order: card.order?.orderNumber },
    note: 'Shown to the customer as a card with a button. Nothing has changed yet: it happens only when they click that button.',
  };
}

export const getCart = defineTool({
  name: 'get_cart',
  description:
    "The customer's cart, live: items with quantity, price and line total, subtotal, delivery fee, total, and " +
    'how much is missing for free delivery.',
  status: 'ai.status.checkingCart',
  input: z.object({}),
  async run(_input, ctx) {
    const cart = cartView(await readCart(signedInUser(ctx).id, ctx.lang));
    // The products in the cart may be shown as cards later in this conversation.
    cart.items.forEach((i) => ctx.turn.knownProductIds.add(i.productId));
    return cart;
  },
});

export const proposeCartChange = defineTool({
  name: 'propose_cart_change',
  description:
    'Proposes a change to the cart; the customer confirms it with a click. "add" adds `quantity` to what is ' +
    'already in the cart; "set_quantity" makes `quantity` the new number; "remove" takes the product out. ' +
    'The shop checks stock and limits now and reports problems back to you.',
  status: 'ai.status.preparingChange',
  input: z.object({
    productId,
    change: z.enum(['add', 'set_quantity', 'remove']),
    quantity: z.number().int().min(1).max(MAX_QTY_PER_ITEM).optional().describe('Required for add and set_quantity.'),
  }),
  async run({ productId: id, change, quantity }, ctx) {
    if (change === 'remove') return proposeChange(ctx, { type: 'CART_REMOVE', productId: id });
    if (quantity === undefined) throw new ToolError(`"${change}" needs a quantity.`);
    return proposeChange(ctx, {
      type: change === 'add' ? 'CART_ADD' : 'CART_SET_QUANTITY',
      productId: id,
      quantity,
    });
  },
});

export const proposeMoveToWishlist = defineTool({
  name: 'propose_move_to_wishlist',
  description:
    'Proposes putting a product on the wish list and taking it out of the cart if it is there; the customer ' +
    'confirms it with a click. Also works for products that are not in the cart.',
  status: 'ai.status.preparingChange',
  input: z.object({ productId }),
  async run({ productId: id }, ctx) {
    return proposeChange(ctx, { type: 'MOVE_TO_WISHLIST', productId: id });
  },
});
