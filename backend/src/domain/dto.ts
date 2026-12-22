import type { AddressRow, CategoryRow, OrderItemRow, OrderRow, ProductRow, ReviewRow, UserRow } from '../db/schema.js';
import { pick, pickOptional } from '../i18n/lang.js';
import type { Lang } from '../i18n/messages.js';
import { euros, toCents } from './money.js';

/*
 * The JSON shapes of the API, and the functions that build them from database rows.
 * Texts that exist in two languages come out in the language of the request.
 */

/** One page of a list, with the paging information the frontend needs for its pager. */
export interface PageDto<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export function pageOf<T>(content: T[], page: number, size: number, total: number): PageDto<T> {
  return { content, page, size, totalElements: total, totalPages: Math.ceil(total / size) };
}

/** A user as the API shows it. The password hash is never included. */
export interface UserDto {
  id: number;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

export const toUserDto = (u: UserRow): UserDto => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  createdAt: u.createdAt.toISOString(),
});

export interface CategoryDto {
  id: number;
  name: string;
  slug: string;
  imageUrl: string | null;
  description: string | null;
}

export const toCategoryDto = (c: CategoryRow, lang: Lang): CategoryDto => ({
  id: c.id,
  name: pick(lang, c.name, c.nameDe),
  slug: c.slug,
  imageUrl: c.imageUrl,
  description: pickOptional(lang, c.description, c.descriptionDe),
});

/** A product in lists and search results: enough to show a card, without the long description. */
export interface ProductSummaryDto {
  id: number;
  name: string;
  brand: string;
  price: number;
  listPrice: number;
  discountPercent: number;
  stock: number;
  imageUrl: string;
  rating: number;
  reviewCount: number;
  categorySlug: string;
  categoryName: string;
  active: boolean;
}

/** Turns a product row (and its category) into the list shape. Prices go out as euros. */
export const toSummary = (p: ProductRow, c: CategoryRow, lang: Lang): ProductSummaryDto => ({
  id: p.id,
  name: pick(lang, p.name, p.nameDe),
  brand: p.brand,
  price: euros(toCents(p.price)),
  listPrice: euros(toCents(p.listPrice)),
  discountPercent: p.discountPercent,
  stock: p.stock,
  imageUrl: p.imageUrl,
  rating: p.rating,
  reviewCount: p.reviewCount,
  categorySlug: c.slug,
  categoryName: pick(lang, c.name, c.nameDe),
  active: p.active,
});

/** A full product for the product page: everything in the summary, plus description, images and features. */
export interface ProductDto {
  id: number;
  name: string;
  description: string | null;
  brand: string;
  price: number;
  listPrice: number;
  discountPercent: number;
  stock: number;
  imageUrl: string;
  images: string[];
  features: string[];
  category: CategoryDto;
  rating: number;
  reviewCount: number;
  active: boolean;
  createdAt: string;
}

export function toProductDto(p: ProductRow, c: CategoryRow, lang: Lang): ProductDto {
  // Features are shown as one list, so a half-translated list would be worse than an English one.
  const germanFeatures = lang === 'de' && p.featuresDe.length === p.features.length;
  return {
    id: p.id,
    name: pick(lang, p.name, p.nameDe),
    description: pickOptional(lang, p.description, p.descriptionDe),
    brand: p.brand,
    price: euros(toCents(p.price)),
    listPrice: euros(toCents(p.listPrice)),
    discountPercent: p.discountPercent,
    stock: p.stock,
    imageUrl: p.imageUrl,
    images: [...p.images],
    features: [...(germanFeatures ? p.featuresDe : p.features)],
    category: toCategoryDto(c, lang),
    rating: p.rating,
    reviewCount: p.reviewCount,
    active: p.active,
    createdAt: p.createdAt.toISOString(),
  };
}

/** What the admin form edits: English and German side by side, as stored. */
export interface AdminProductDto {
  id: number;
  name: string;
  nameDe: string | null;
  description: string | null;
  descriptionDe: string | null;
  brand: string;
  price: number;
  listPrice: number;
  discountPercent: number;
  stock: number;
  imageUrl: string;
  images: string[];
  features: string[];
  featuresDe: string[];
  category: CategoryDto;
  rating: number;
  reviewCount: number;
  active: boolean;
  createdAt: string;
}

/** Turns a product row into the admin shape. Unlike the shop shape, nothing is picked by language. */
export const toAdminProductDto = (p: ProductRow, c: CategoryRow): AdminProductDto => ({
  id: p.id,
  name: p.name,
  nameDe: p.nameDe,
  description: p.description,
  descriptionDe: p.descriptionDe,
  brand: p.brand,
  price: euros(toCents(p.price)),
  listPrice: euros(toCents(p.listPrice)),
  discountPercent: p.discountPercent,
  stock: p.stock,
  imageUrl: p.imageUrl,
  images: [...p.images],
  features: [...p.features],
  featuresDe: [...p.featuresDe],
  // The admin form always shows the English category name.
  category: toCategoryDto(c, 'en'),
  rating: p.rating,
  reviewCount: p.reviewCount,
  active: p.active,
  createdAt: p.createdAt.toISOString(),
});

export interface ReviewDto {
  id: number;
  productId: number;
  userId: number;
  userName: string;
  rating: number;
  title: string | null;
  comment: string;
  verifiedPurchase: boolean;
  createdAt: string;
}

/** Turns a review row into its shape. The reviewer's name comes from the user table, passed in by the caller. */
export const toReviewDto = (r: ReviewRow, userName: string, lang: Lang): ReviewDto => ({
  id: r.id,
  productId: r.productId,
  userId: r.userId,
  userName,
  rating: r.rating,
  title: pickOptional(lang, r.title, r.titleDe),
  comment: pick(lang, r.comment, r.commentDe),
  verifiedPurchase: r.verifiedPurchase,
  createdAt: r.createdAt.toISOString(),
});

/** A saved delivery address. For an order, `id` is null because the address is a snapshot. */
export interface AddressDto {
  id: number | null;
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  defaultAddress: boolean;
}

/** Turns an address row into its shape. The database column is is_default; the API calls it defaultAddress. */
export const toAddressDto = (a: AddressRow): AddressDto => ({
  id: a.id,
  fullName: a.fullName,
  phone: a.phone,
  line1: a.line1,
  line2: a.line2,
  city: a.city,
  state: a.state,
  postalCode: a.postalCode,
  country: a.country,
  defaultAddress: a.isDefault,
});

/** One line of an order. `productId` is null when the product has since been deleted. */
export interface OrderItemDto {
  productId: number | null;
  productName: string;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderDto {
  id: number;
  orderNumber: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  subtotal: number;
  shippingFee: number;
  total: number;
  shippingAddress: AddressDto;
  items: OrderItemDto[];
  itemCount: number;
  createdAt: string;
  updatedAt: string;
  customerName: string;
  customerEmail: string;
}

/**
 * Builds the order shape. Totals are stored on the order at purchase time; line totals are
 * worked out here from the stored unit price and quantity.
 */
export function toOrderDto(
  o: OrderRow,
  items: OrderItemRow[],
  customer: { name: string; email: string },
  lang: Lang,
): OrderDto {
  const lines: OrderItemDto[] = items.map((i) => ({
    productId: i.productId,
    productName: pick(lang, i.productName, i.productNameDe),
    imageUrl: i.imageUrl,
    unitPrice: euros(toCents(i.unitPrice)),
    quantity: i.quantity,
    lineTotal: euros(toCents(i.unitPrice) * i.quantity),
  }));
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    subtotal: euros(toCents(o.subtotal)),
    shippingFee: euros(toCents(o.shippingFee)),
    total: euros(toCents(o.total)),
    // The delivery address is the snapshot saved with the order, not a live address-book entry.
    shippingAddress: {
      id: null,
      fullName: o.shipFullName,
      phone: o.shipPhone,
      line1: o.shipLine1,
      line2: o.shipLine2,
      city: o.shipCity,
      state: o.shipState,
      postalCode: o.shipPostalCode,
      country: o.shipCountry,
      defaultAddress: false,
    },
    items: lines,
    itemCount: lines.reduce((n, l) => n + l.quantity, 0),
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    customerName: customer.name,
    customerEmail: customer.email,
  };
}
