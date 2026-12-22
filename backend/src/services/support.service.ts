import { and, count, desc, eq, isNull, type SQL } from 'drizzle-orm';
import { db } from '../db/client.js';
import { orders, supportTickets, users, type SupportTicketStatus } from '../db/schema.js';
import { pageOf, type PageDto } from '../domain/dto.js';
import { ApiError } from '../http/errors.js';

/*
 * Support tickets: requests that need a person (a return, a fault, a payment question, an unhappy
 * customer). The order assistant opens them; the team sees them in the admin area and replies by email.
 */

export interface SupportTicketDto {
  id: number;
  status: SupportTicketStatus;
  subject: string;
  message: string;
  createdAt: string;
  closedAt: string | null;
  customerName: string;
  customerEmail: string;
  orderId: number | null;
  orderNumber: string | null;
}

export interface NewTicket {
  subject: string;
  message: string;
  orderId?: number;
  conversationId?: string;
}

/**
 * Opens a ticket for the customer. Asking twice in one chat about the same order does not open a
 * second ticket: the open one is returned with `created: false`.
 */
export async function openTicket(userId: number, input: NewTicket): Promise<{ id: number; created: boolean }> {
  // An order ticket is only allowed for one of the customer's own orders.
  if (input.orderId !== undefined) {
    const order = await db.query.orders.findFirst({
      where: and(eq(orders.id, input.orderId), eq(orders.userId, userId)),
    });
    if (!order) throw ApiError.notFound('order.notFound');
  }
  // Look for an open ticket from the same chat about the same order (or about no order).
  if (input.conversationId) {
    const existing = await db.query.supportTickets.findFirst({
      where: and(
        eq(supportTickets.conversationId, input.conversationId),
        eq(supportTickets.status, 'OPEN'),
        input.orderId === undefined ? isNull(supportTickets.orderId) : eq(supportTickets.orderId, input.orderId),
      ),
    });
    if (existing) return { id: existing.id, created: false };
  }
  const [ticket] = await db
    .insert(supportTickets)
    .values({
      userId,
      subject: input.subject,
      message: input.message,
      orderId: input.orderId ?? null,
      conversationId: input.conversationId ?? null,
    })
    .returning({ id: supportTickets.id });
  return { id: ticket!.id, created: true };
}

async function ticketPage(where: SQL | undefined, page: number, size: number): Promise<PageDto<SupportTicketDto>> {
  const [rows, [total]] = await Promise.all([
    db
      .select({ ticket: supportTickets, name: users.name, email: users.email, orderNumber: orders.orderNumber })
      .from(supportTickets)
      .innerJoin(users, eq(supportTickets.userId, users.id))
      // leftJoin: a ticket without an order keeps its row, with orderNumber null.
      .leftJoin(orders, eq(supportTickets.orderId, orders.id))
      .where(where)
      .orderBy(desc(supportTickets.createdAt), desc(supportTickets.id))
      .limit(size)
      .offset(page * size),
    db.select({ n: count() }).from(supportTickets).where(where),
  ]);
  return pageOf(
    rows.map(({ ticket: t, name, email, orderNumber }) => ({
      id: t.id,
      status: t.status,
      subject: t.subject,
      message: t.message,
      createdAt: t.createdAt.toISOString(),
      closedAt: t.closedAt?.toISOString() ?? null,
      customerName: name,
      customerEmail: email,
      orderId: t.orderId,
      orderNumber,
    })),
    page,
    size,
    total?.n ?? 0,
  );
}

export function listTickets(
  status: SupportTicketStatus | undefined,
  page: number,
  size: number,
): Promise<PageDto<SupportTicketDto>> {
  return ticketPage(status ? eq(supportTickets.status, status) : undefined, page, size);
}

export async function closeTicket(id: number): Promise<SupportTicketDto> {
  const [closed] = await db
    .update(supportTickets)
    .set({ status: 'CLOSED', closedAt: new Date() })
    .where(eq(supportTickets.id, id))
    .returning({ id: supportTickets.id });
  if (!closed) throw ApiError.notFound();
  // Read the ticket back in the same shape as the list items, so the answer can be shown like one of them.
  return (await ticketPage(eq(supportTickets.id, id), 0, 1)).content[0]!;
}
