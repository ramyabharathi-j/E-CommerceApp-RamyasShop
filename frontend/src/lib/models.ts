/** The JSON shapes of the RamyasShop API (see backend/src/domain/dto.ts). Money is in euros. */
export type Role = 'USER' | 'ADMIN';
export type OrderStatus = 'PLACED' | 'SHIPPED' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
export type PaymentMethod = 'CARD' | 'SEPA' | 'COD';

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}
export interface AuthResponse {
  token: string;
  user: User;
}

export interface Category {
  id: number;
  name: string;
  slug: string; // the URL-friendly name used in filters
  imageUrl: string;
  description: string;
}

export interface ProductSummary {
  id: number;
  name: string;
  brand: string;
  price: number;
  listPrice: number; // the original price; higher than `price` when there is a discount
  discountPercent: number;
  stock: number;
  imageUrl: string;
  rating: number;
  reviewCount: number;
  categorySlug: string;
  categoryName: string;
  active: boolean; // false = hidden from the shop
}

export interface Product {
  id: number;
  name: string;
  description: string;
  brand: string;
  price: number;
  listPrice: number;
  discountPercent: number;
  stock: number;
  imageUrl: string;
  images: string[];
  features: string[];
  category: Category;
  rating: number;
  reviewCount: number;
  active: boolean;
  createdAt: string;
}

/** What the admin form edits: the texts in both languages, as stored. */
export interface AdminProduct {
  id: number;
  name: string;
  nameDe: string | null; // German name; null when not translated yet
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
  category: Category;
  rating: number;
  reviewCount: number;
  active: boolean;
  createdAt: string;
}

/** The body the admin form sends to save a product. `listPrice` is null when the list-price box is left empty. */
export interface ProductRequest {
  name: string;
  nameDe: string;
  description: string;
  descriptionDe: string;
  brand: string;
  price: number;
  listPrice: number | null;
  stock: number;
  imageUrl: string;
  images: string[];
  features: string[];
  featuresDe: string[];
  categoryId: number;
  active: boolean;
}

/** One page of a longer list, with the numbers needed for the pagination control. Pages are numbered from 0. */
export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface Review {
  id: number;
  productId: number;
  userId: number;
  userName: string;
  rating: number; // 1 to 5 stars
  title: string | null;
  comment: string;
  verifiedPurchase: boolean;
  createdAt: string;
}
/** The summary above the review list. `distribution` maps each star level ("1" to "5") to its number of reviews. */
export interface ReviewSummary {
  average: number;
  total: number;
  distribution: Record<string, number>;
}

/** One line of the cart. `lineTotal` is price times quantity. */
export interface CartItem {
  productId: number;
  name: string;
  brand: string;
  imageUrl: string;
  price: number;
  listPrice: number;
  quantity: number;
  stock: number;
  lineTotal: number;
}
/** The whole cart with its totals. The server calculates the shipping fee and the total. */
export interface Cart {
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  shippingFee: number;
  total: number;
  freeShippingThreshold: number;
}

/** A delivery address. `id` is null for an address that has not been saved yet. */
export interface Address {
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

/** One product line inside an order. `productId` is null when the product was deleted later. */
export interface OrderItem {
  productId: number | null;
  productName: string;
  imageUrl: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}
/** A placed order, with its address and items. Admin views also show who ordered it. */
export interface Order {
  id: number;
  orderNumber: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: string; // see PAYMENT_STATUS_LABEL in config.ts
  subtotal: number;
  shippingFee: number;
  total: number;
  shippingAddress: Address;
  items: OrderItem[];
  itemCount: number;
  createdAt: string;
  updatedAt: string;
  customerName: string;
  customerEmail: string;
}

export interface AdminStats {
  totalProducts: number;
  totalUsers: number;
  totalOrders: number;
  revenue: number;
  ordersByStatus: Record<string, number>;
  recentOrders: Order[];
  lowStock: ProductSummary[];
}

export interface SearchParams {
  q?: string;
  category?: string;
  brand?: string[];
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  inStock?: boolean;
  sort?: string;
  page?: number;
  size?: number;
}

/** A request for a person, opened by the shopping assistant (returns, faults, complaints). */
export interface SupportTicket {
  id: number;
  status: 'OPEN' | 'CLOSED';
  subject: string;
  message: string;
  createdAt: string;
  closedAt: string | null;
  customerName: string;
  customerEmail: string;
  orderId: number | null;
  orderNumber: string | null;
}
