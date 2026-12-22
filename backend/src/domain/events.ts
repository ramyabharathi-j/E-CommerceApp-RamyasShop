import { EventEmitter } from 'node:events';

/*
 * In-process domain events. Services announce what changed; other modules (the AI search index)
 * react without the services knowing about them. Listeners run after the change is committed and
 * must not throw: a failure there must never break the request that caused the event.
 */

/** The event names and the arguments each one carries. Typing this makes a wrong event name a compile error. */
interface DomainEvents {
  /** A product was created, edited or deactivated. */
  productChanged: [productId: number];
  /** A review of this product was written, replaced or deleted. */
  reviewsChanged: [productId: number];
}

/** The shared event bus for this process (it does not reach other server instances). */
const emitter = new EventEmitter<DomainEvents>();

export function emitProductChanged(productId: number): void {
  emitter.emit('productChanged', productId);
}

export function onProductChanged(listener: (productId: number) => void): () => void {
  emitter.on('productChanged', listener);
  return () => emitter.off('productChanged', listener);
}

export function emitReviewsChanged(productId: number): void {
  emitter.emit('reviewsChanged', productId);
}

export function onReviewsChanged(listener: (productId: number) => void): () => void {
  emitter.on('reviewsChanged', listener);
  return () => emitter.off('reviewsChanged', listener);
}
