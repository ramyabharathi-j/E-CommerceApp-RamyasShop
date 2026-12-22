import { z } from 'zod';
import type { OrderDto } from '../../domain/dto.js';
import { myOrder, myOrders } from '../../services/order.service.js';
import { openTicket } from '../../services/support.service.js';
import { propose } from '../actions/actions.service.js';
import { defineTool, signedInUser } from './tool.js';

/*
 * The order assistant's tools. Every one reads the customer from the JWT and the order service only
 * ever returns that customer's orders, so another customer's order cannot be reached through the chat.
 */

const orderId = z.number().int().positive().max(2_147_483_647);

function orderBrief(o: OrderDto) {
  return {
    orderId: o.id,
    orderNumber: o.orderNumber,
    placedOn: o.createdAt.slice(0, 10),
    status: o.status,
    lastStatusChange: o.updatedAt.slice(0, 10),
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    total: o.total,
    itemCount: o.itemCount,
    // Only a PLACED order (not yet shipped) can be cancelled by the customer.
    canCancel: o.status === 'PLACED',
  };
}

export const listMyOrders = defineTool({
  name: 'list_my_orders',
  description:
    "The customer's most recent orders, newest first: number, date, status, payment, total and items. Use it to " +
    'find the order the customer means ("my last order", "the kettle").',
  status: 'ai.status.checkingOrders',
  input: z.object({ limit: z.number().int().min(1).max(10).optional().describe('Default 5.') }),
  async run({ limit }, ctx) {
    const page = await myOrders(signedInUser(ctx).id, 0, limit ?? 5, ctx.lang);
    return {
      totalOrders: page.totalElements,
      orders: page.content.map((o) => ({
        ...orderBrief(o),
        items: o.items.map((i) => `${i.quantity} × ${i.productName}`),
      })),
    };
  },
});

export const getMyOrder = defineTool({
  name: 'get_my_order',
  description:
    'One order of the customer in full: items with prices, subtotal, delivery fee, total, payment method, ' +
    'payment status, order status, and the delivery town.',
  status: 'ai.status.checkingOrders',
  input: z.object({ orderId }),
  async run({ orderId: id }, ctx) {
    const o = await myOrder(signedInUser(ctx).id, id, ctx.lang);
    return {
      ...orderBrief(o),
      items: o.items.map((i) => ({
        productId: i.productId,
        name: i.productName,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        lineTotal: i.lineTotal,
      })),
      subtotal: o.subtotal,
      deliveryFee: o.shippingFee,
      // The town is enough to recognize the delivery; the full address stays out of the model.
      deliverTo: `${o.shippingAddress.postalCode} ${o.shippingAddress.city}, ${o.shippingAddress.country}`,
    };
  },
});

export const proposeCancelOrder = defineTool({
  name: 'propose_cancel_order',
  description:
    'Proposes cancelling an order that has not shipped yet (canCancel is true); the customer confirms it with a ' +
    'click. Cancelling puts the items back in stock and refunds a paid order. The shop refuses orders that ' +
    'have shipped and tells you why.',
  status: 'ai.status.preparingChange',
  input: z.object({ orderId }),
  async run({ orderId: id }, ctx) {
    // propose() checks that the order can be cancelled now and stores the card; nothing is cancelled yet.
    const card = await propose(signedInUser(ctx), ctx.conversationId, { type: 'CANCEL_ORDER', orderId: id }, ctx.lang);
    ctx.turn.actionIds.push(card.id);
    ctx.emit({ type: 'action', action: card });
    return {
      proposed: { cancelOrder: card.order?.orderNumber },
      note: 'Shown to the customer as a card with a button. The order is not cancelled until they click it.',
    };
  },
});

export const createSupportTicket = defineTool({
  name: 'create_support_ticket',
  description:
    'Hands the request to a person on the support team, who replies to the customer by email. Use it for ' +
    'returns, faulty items, payment or refund questions, anything the policies do not cover, and whenever the ' +
    'customer is upset. Asking twice about the same order in this chat does not open a second ticket.',
  status: 'ai.status.contactingSupport',
  input: z.object({
    subject: z.string().trim().min(3).max(150).describe('Short subject for the support team.'),
    message: z
      .string()
      .trim()
      .min(10)
      .max(2000)
      .describe(
        'What the customer wants and why, with the facts you know (order number, items, status, dates). ' +
          'Written in the language of the conversation.',
      ),
    orderId: orderId.optional(),
  }),
  async run({ subject, message, orderId: id }, ctx) {
    const ticket = await openTicket(signedInUser(ctx).id, {
      subject,
      message,
      orderId: id,
      conversationId: ctx.conversationId,
    });
    return {
      ticketNumber: ticket.id,
      // True when the chat already had an open ticket about this order, so none was opened.
      alreadyOpen: !ticket.created,
      next: 'A person on the support team will reply to the customer by email.',
    };
  },
});
