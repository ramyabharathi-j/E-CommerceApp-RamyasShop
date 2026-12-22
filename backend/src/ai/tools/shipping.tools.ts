import { z } from 'zod';
import { euros, FREE_SHIPPING_FROM_CENTS, SHIPPING_FEE_CENTS, toCents } from '../../domain/money.js';
import { getCart } from '../../services/cart.service.js';
import { defineTool } from './tool.js';

/** The shipping rule comes from the same constants the cart and checkout use, never from the prompt. */
export const getFreeShippingStatus = defineTool({
  name: 'get_free_shipping_status',
  description:
    'The free-delivery threshold and delivery fee and, for a signed-in customer, their cart subtotal and how ' +
    'much is missing for free delivery. Use it for shipping questions, or to suggest a fitting low-priced item ' +
    'when the cart is just below the threshold.',
  status: 'ai.status.checkingCart',
  input: z.object({}),
  async run(_input, ctx) {
    const rule = { freeDeliveryFrom: euros(FREE_SHIPPING_FROM_CENTS), deliveryFee: euros(SHIPPING_FEE_CENTS) };
    // Signed-out visitors get only the rule; the cart is personal data.
    if (!ctx.user) return { ...rule, signedIn: false };
    const cart = await getCart(ctx.user.id, ctx.lang);
    const subtotal = toCents(cart.subtotal);
    return {
      ...rule,
      signedIn: true,
      cartItemCount: cart.itemCount,
      cartSubtotal: cart.subtotal,
      missingForFreeDelivery: subtotal > 0 ? euros(Math.max(FREE_SHIPPING_FROM_CENTS - subtotal, 0)) : null,
      cartProductIds: cart.items.map((i) => i.productId),
    };
  },
});
