/**
 * A faithful port of java.util.Random (the 48-bit linear congruential generator). With the same seed
 * it returns exactly the same numbers as Java, so this shop gets the same fake catalog (brands,
 * prices, stock, reviews) as the Spring Boot version of the app, which seeds with `new Random(42)`.
 */
export class JavaRandom {
  /** Constants of Java's generator (the same values as in java.util.Random). */
  private static readonly MULTIPLIER = 0x5deece66dn;
  private static readonly ADDEND = 0xbn;
  private static readonly MASK = (1n << 48n) - 1n;

  private seed: bigint;

  constructor(seed: number) {
    this.seed = (BigInt(seed) ^ JavaRandom.MULTIPLIER) & JavaRandom.MASK;
  }

  /** The next `bits` random bits as a non-negative number (bits <= 31). */
  private next(bits: number): number {
    this.seed = (this.seed * JavaRandom.MULTIPLIER + JavaRandom.ADDEND) & JavaRandom.MASK;
    return Number(this.seed >> BigInt(48 - bits));
  }

  /** A number from 0 up to (not including) bound, as Random.nextInt(int bound). */
  nextInt(bound: number): number {
    if (!Number.isInteger(bound) || bound <= 0) throw new RangeError('bound must be positive');
    let r = this.next(31);
    const m = bound - 1;
    if ((bound & m) === 0) {
      // Power of two: take the high bits of the number (same as Java does).
      return Number((BigInt(bound) * BigInt(r)) >> 31n);
    }
    // Reject the few values at the top that would make some results more likely (Java's int overflow check).
    for (let u = r; ((u - (r = u % bound) + m) | 0) < 0; u = this.next(31));
    return r;
  }

  /** A number in [0, 1), as Random.nextDouble(). */
  nextDouble(): number {
    return (this.next(26) * 2 ** 27 + this.next(27)) * 2 ** -53;
  }

  /** Collections.shuffle(list, random) for a list such as ArrayList: shuffles in place. */
  shuffle<T>(list: T[]): T[] {
    for (let i = list.length; i > 1; i--) {
      const j = this.nextInt(i);
      [list[i - 1], list[j]] = [list[j]!, list[i - 1]!];
    }
    return list;
  }
}
