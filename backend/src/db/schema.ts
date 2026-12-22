import { sql } from 'drizzle-orm';
import type { ChatLink } from '../ai/runtime/events.js';
import {
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/*
 * Database tables. Money is stored as numeric(12,2) (exact, never floating point) and handled in
 * whole cents in the code. Texts that exist in two languages have an English column and a German
 * "_de" column; null in the German column means "show the English text".
 *
 * After changing this file run `npm run db:generate` to create the next migration in ./drizzle.
 */

/** The user roles. ADMIN can use the admin area; USER is a customer. */
export const ROLES = ['USER', 'ADMIN'] as const;
/** The life of an order, in pipeline order. The admin can only move an order forward through this list. */
export const ORDER_STATUSES = ['PLACED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'] as const;
/** CARD = credit/debit card, SEPA = SEPA direct debit, COD = pay on delivery. */
export const PAYMENT_METHODS = ['CARD', 'SEPA', 'COD'] as const;
/** PENDING = not paid yet, PAID = paid, REFUNDED = money returned after a cancellation. */
export const PAYMENT_STATUSES = ['PENDING', 'PAID', 'REFUNDED'] as const;

export type Role = (typeof ROLES)[number];
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

const money = (name: string) => numeric(name, { precision: 12, scale: 2 });
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  'users',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    name: varchar('name', { length: 100 }).notNull(),
    /** Always stored in lower case. */
    email: varchar('email', { length: 150 }).notNull(),
    passwordHash: varchar('password_hash', { length: 100 }).notNull(),
    role: varchar('role', { length: 20, enum: ROLES }).notNull().default('USER'),
    createdAt: createdAt(),
  },
  // The unique index compares emails in lower case, so Anna@x.de and anna@x.de cannot both exist.
  (t) => [uniqueIndex('users_email_lower_key').on(sql`lower(${t.email})`)],
);

/** Product categories, e.g. Electronics or Books. The slug is the short name used in URLs. */
export const categories = pgTable('categories', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  name: varchar('name', { length: 100 }).notNull(),
  nameDe: varchar('name_de', { length: 100 }),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  imageUrl: varchar('image_url', { length: 1000 }),
  description: varchar('description', { length: 500 }),
  descriptionDe: varchar('description_de', { length: 500 }),
});

export const products = pgTable(
  'products',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    name: varchar('name', { length: 300 }).notNull(),
    nameDe: varchar('name_de', { length: 300 }),
    description: varchar('description', { length: 4000 }),
    descriptionDe: varchar('description_de', { length: 4000 }),
    brand: varchar('brand', { length: 100 }).notNull(),
    price: money('price').notNull(),
    /** The undiscounted list price (UVP); never below the price. */
    listPrice: money('list_price').notNull(),
    /** Saving against the list price in percent, computed from price and listPrice. */
    discountPercent: integer('discount_percent').notNull().default(0),
    stock: integer('stock').notNull(),
    /** The main picture. `images` holds all pictures, and this one is also first in that list. */
    imageUrl: varchar('image_url', { length: 1000 }).notNull(),
    images: text('images')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    features: text('features')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    featuresDe: text('features_de')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id),
    /** Average of the reviews, kept up to date by the review service. */
    rating: doublePrecision('rating').notNull().default(0),
    reviewCount: integer('review_count').notNull().default(0),
    /** Inactive products are hidden from the shop (the admin "delete" sets this to false). */
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    index('products_category_idx').on(t.categoryId),
    index('products_active_idx').on(t.active),
    // The database itself refuses to sell more than is in stock.
    check('products_stock_not_negative', sql`${t.stock} >= 0`),
    check('products_price_positive', sql`${t.price} > 0`),
  ],
);

/** A customer's review of a product. A customer has at most one review per product. */
export const reviews = pgTable(
  'reviews',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(),
    title: varchar('title', { length: 150 }),
    comment: varchar('comment', { length: 2000 }).notNull(),
    /* German version of the sample reviews. Reviews written by customers keep only their own text. */
    titleDe: varchar('title_de', { length: 150 }),
    commentDe: varchar('comment_de', { length: 2000 }),
    /** True when the customer has bought the product (in an order that was not cancelled). */
    verifiedPurchase: boolean('verified_purchase').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('reviews_product_user_key').on(t.productId, t.userId),
    check('reviews_rating_range', sql`${t.rating} between 1 and 5`),
  ],
);

/** A line in a customer's cart. Each (customer, product) pair appears at most once. */
export const cartItems = pgTable(
  'cart_items',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id),
    quantity: integer('quantity').notNull(),
  },
  (t) => [uniqueIndex('cart_items_user_product_key').on(t.userId, t.productId)],
);

export const wishlistItems = pgTable(
  'wishlist_items',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('wishlist_items_user_product_key').on(t.userId, t.productId)],
);

export const addresses = pgTable(
  'addresses',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fullName: varchar('full_name', { length: 100 }).notNull(),
    phone: varchar('phone', { length: 20 }).notNull(),
    line1: varchar('line1', { length: 200 }).notNull(),
    line2: varchar('line2', { length: 200 }),
    city: varchar('city', { length: 100 }).notNull(),
    /** The region or state (for example a German Bundesland). */
    state: varchar('state', { length: 100 }).notNull(),
    postalCode: varchar('postal_code', { length: 20 }).notNull(),
    country: varchar('country', { length: 100 }).notNull(),
    /** The address used by default at checkout. The address service keeps exactly one of these per customer. */
    isDefault: boolean('is_default').notNull().default(false),
  },
  (t) => [index('addresses_user_idx').on(t.userId)],
);

/** A placed order. The totals and the delivery address are copied in when the order is placed. */
export const orders = pgTable(
  'orders',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    /** The customer-facing order number, in the form 123-4567890-1234567. */
    orderNumber: varchar('order_number', { length: 30 }).notNull().unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    status: varchar('status', { length: 30, enum: ORDER_STATUSES }).notNull().default('PLACED'),
    paymentMethod: varchar('payment_method', { length: 20, enum: PAYMENT_METHODS }).notNull(),
    paymentStatus: varchar('payment_status', { length: 20, enum: PAYMENT_STATUSES }).notNull().default('PENDING'),
    subtotal: money('subtotal').notNull(),
    shippingFee: money('shipping_fee').notNull(),
    total: money('total').notNull(),
    /* Snapshot of the delivery address, so later address edits don't change order history. */
    shipFullName: varchar('ship_full_name', { length: 100 }).notNull(),
    shipPhone: varchar('ship_phone', { length: 20 }).notNull(),
    shipLine1: varchar('ship_line1', { length: 200 }).notNull(),
    shipLine2: varchar('ship_line2', { length: 200 }),
    shipCity: varchar('ship_city', { length: 100 }).notNull(),
    shipState: varchar('ship_state', { length: 100 }).notNull(),
    shipPostalCode: varchar('ship_postal_code', { length: 20 }).notNull(),
    shipCountry: varchar('ship_country', { length: 100 }).notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('orders_user_idx').on(t.userId), index('orders_created_at_idx').on(t.createdAt)],
);

/** One line of an order. Deleting an order deletes its lines. */
export const orderItems = pgTable(
  'order_items',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    /** Set to null when the product is deleted from the database; the snapshot columns below keep the line readable. */
    productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
    /* Snapshots so the order still reads correctly if the product changes later. */
    productName: varchar('product_name', { length: 300 }).notNull(),
    productNameDe: varchar('product_name_de', { length: 300 }),
    imageUrl: varchar('image_url', { length: 1000 }),
    unitPrice: money('unit_price').notNull(),
    quantity: integer('quantity').notNull(),
  },
  (t) => [index('order_items_order_idx').on(t.orderId), index('order_items_product_idx').on(t.productId)],
);

// ---------- AI assistant (src/ai) ----------

/** A Postgres tsvector column (the full-text search vector). Drizzle has no built-in type for it. */
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

/** Products (name, features, description), customer reviews, and the shop's policy documents (knowledge/). */
export const RAG_SOURCE_TYPES = ['PRODUCT', 'REVIEW', 'POLICY'] as const;
export type RagSourceType = (typeof RAG_SOURCE_TYPES)[number];

/**
 * The retrieval index: searchable text derived from the catalog, one row per source, language and
 * chunk. Prices, rating and stock are deliberately not stored here; searches join the live products
 * table, so filters and answers are never stale. Kept in sync by src/ai/rag/indexer.ts.
 */
export const ragChunks = pgTable(
  'rag_chunks',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    sourceType: varchar('source_type', { length: 20, enum: RAG_SOURCE_TYPES }).notNull(),
    /** The product id, the review id, or the policy document's name ("returns"). */
    sourceId: varchar('source_id', { length: 100 }).notNull(),
    /** Set for every chunk that belongs to a product, so searches can join and filter by it. */
    productId: integer('product_id').references(() => products.id, { onDelete: 'cascade' }),
    lang: varchar('lang', { length: 5, enum: ['en', 'de'] }).notNull(),
    chunkNo: integer('chunk_no').notNull().default(0),
    /** Most important words (product name, review headline, policy section heading): ranked highest. */
    title: text('title').notNull(),
    /** Brand, category and features of a product: ranked second. */
    keywords: text('keywords').notNull(),
    body: text('body').notNull(),
    /** sha256 of the text, so unchanged chunks are skipped when the index is rebuilt. */
    contentHash: varchar('content_hash', { length: 64 }).notNull(),
    /** Full-text vector with the stemming of the chunk's own language. */
    tsv: tsvector('tsv')
      .notNull()
      .generatedAlwaysAs(
        sql`setweight(to_tsvector(case when lang = 'de' then 'german'::regconfig else 'english'::regconfig end, title), 'A') || setweight(to_tsvector(case when lang = 'de' then 'german'::regconfig else 'english'::regconfig end, keywords), 'B') || setweight(to_tsvector(case when lang = 'de' then 'german'::regconfig else 'english'::regconfig end, body), 'C')`,
      ),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('rag_chunks_source_key').on(t.sourceType, t.sourceId, t.lang, t.chunkNo),
    index('rag_chunks_product_idx').on(t.productId),
    index('rag_chunks_tsv_idx').using('gin', t.tsv),
    // Substring search inside German compound words ("Kaffee" in "Filterkaffeemaschine").
    index('rag_chunks_title_trgm_idx').using('gin', t.title.op('gin_trgm_ops')),
  ],
);

/** One chat with the assistant. Signed-out visitors' chats have no user; the random id is the key. */
export const aiConversations = pgTable(
  'ai_conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ai_conversations_user_idx').on(t.userId)],
);

export const AI_ROLES = ['user', 'assistant'] as const;

export const aiMessages = pgTable(
  'ai_messages',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => aiConversations.id, { onDelete: 'cascade' }),
    role: varchar('role', { length: 10, enum: AI_ROLES }).notNull(),
    /** The agent that wrote an assistant message ("shopping-assistant", "router"). */
    agent: varchar('agent', { length: 50 }),
    content: text('content').notNull(),
    /** Products shown as cards with this message, in order. */
    productIds: integer('product_ids')
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    /** Confirmation cards (ai_actions) shown with this message, in order. */
    actionIds: uuid('action_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** Buttons to shop pages shown with this message ("Go to checkout"). */
    links: jsonb('links').$type<ChatLink[]>().notNull().default([]),
    /** Token counts and time taken, recorded for cost and speed checks. */
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    latencyMs: integer('latency_ms'),
    createdAt: createdAt(),
  },
  (t) => [index('ai_messages_conversation_idx').on(t.conversationId, t.id)],
);

/*
 * A change the assistant proposed and the customer has to confirm with a click (docs/AI_AGENTS_PLAN.md
 * section 6). The model never changes the cart or an order itself: confirming runs the normal
 * service (cart, wish list, order) with the customer's own identity.
 */
export const AI_ACTION_TYPES = [
  'CART_ADD',
  'CART_SET_QUANTITY',
  'CART_REMOVE',
  'MOVE_TO_WISHLIST',
  'CANCEL_ORDER',
] as const;
/** An unanswered PENDING action expires at expires_at; it is never confirmed after that. */
export const AI_ACTION_STATUSES = ['PENDING', 'CONFIRMED', 'DISMISSED', 'FAILED'] as const;
export type AiActionType = (typeof AI_ACTION_TYPES)[number];
export type AiActionStatus = (typeof AI_ACTION_STATUSES)[number];

export const aiActions = pgTable(
  'ai_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => aiConversations.id, { onDelete: 'cascade' }),
    type: varchar('type', { length: 30, enum: AI_ACTION_TYPES }).notNull(),
    productId: integer('product_id').references(() => products.id, { onDelete: 'cascade' }),
    /** CART_ADD: how many to add. CART_SET_QUANTITY: the new quantity. */
    quantity: integer('quantity'),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 20, enum: AI_ACTION_STATUSES }).notNull().default('PENDING'),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (t) => [index('ai_actions_user_idx').on(t.userId)],
);

/** A request for a human (a return, a complaint, a payment question), created by the order assistant. */
export const SUPPORT_TICKET_STATUSES = ['OPEN', 'CLOSED'] as const;
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];

/** A support request for the shop team. An order can be attached; it stays open until an admin closes it. */
export const supportTickets = pgTable(
  'support_tickets',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The related order, if any. The ticket survives if the order is deleted. */
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    conversationId: uuid('conversation_id').references(() => aiConversations.id, { onDelete: 'set null' }),
    subject: varchar('subject', { length: 150 }).notNull(),
    message: varchar('message', { length: 4000 }).notNull(),
    status: varchar('status', { length: 20, enum: SUPPORT_TICKET_STATUSES }).notNull().default('OPEN'),
    createdAt: createdAt(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [
    index('support_tickets_status_idx').on(t.status, t.createdAt),
    index('support_tickets_user_idx').on(t.userId),
  ],
);

/* Row types: what a select returns for each table. Use these instead of writing the types by hand. */
export type UserRow = typeof users.$inferSelect;
export type CategoryRow = typeof categories.$inferSelect;
export type ProductRow = typeof products.$inferSelect;
export type ReviewRow = typeof reviews.$inferSelect;
export type AddressRow = typeof addresses.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;
export type OrderItemRow = typeof orderItems.$inferSelect;
export type AiMessageRow = typeof aiMessages.$inferSelect;
export type AiActionRow = typeof aiActions.$inferSelect;
export type SupportTicketRow = typeof supportTickets.$inferSelect;
