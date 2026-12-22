import { readFileSync } from 'node:fs';
import { count, eq } from 'drizzle-orm';
import { hashPassword } from '../auth/password.js';
import { config } from '../config.js';
import { db, type Tx } from '../db/client.js';
import { addresses, categories, products, reviews, users, type Role } from '../db/schema.js';
import { discountPercent, toDb } from '../domain/money.js';
import { logger } from '../logger.js';
import { BAD, BOOK_ICONS, CATALOG, GOOD, ICONS, OKAY, REVIEWER_NAMES, type Cat, type Item } from './catalog-data.js';
import { JavaRandom } from './java-random.js';

/*
 * Fills an empty database with the fake catalog, reviews and ready-to-use accounts. Runs once: it is
 * skipped when categories already exist. Turn it off with SEED_DATA=false.
 */

/** Sign-in emails of the demo accounts (the passwords come from config). */
export const ADMIN_EMAIL = 'admin@ramyasshop.de';
export const DEMO_EMAIL = 'demo@ramyasshop.de';

/** Time units in milliseconds, used to spread creation dates over the past months. */
const DAY = 86_400_000;
const HOUR = 3_600_000;
const MINUTE = 60_000;

/** German texts by their exact English text, from de.txt ("English => German" per line). */
function loadGerman(): Map<string, string> {
  const text = readFileSync(new URL('./de.txt', import.meta.url), 'utf8');
  const map = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    // Skip blank lines and comment lines starting with "#"; split each line at the first " => ".
    const sep = line.indexOf(' => ');
    if (!line.trim() || line.startsWith('#') || sep < 0) continue;
    map.set(line.slice(0, sep).trim(), line.slice(sep + 4).trim());
  }
  return map;
}

/** Shelf price in cents: rounded to a sensible step, then one cent less (25 becomes 24.99). */
function euroCents(value: number): number {
  // The step gets coarser as the price grows: 1 euro below 20, 5 below 100, 10 below 500, then 50.
  const whole =
    value < 20
      ? Math.round(value)
      : value < 100
        ? Math.round(value / 5) * 5
        : value < 500
          ? Math.round(value / 10) * 10
          : Math.round(value / 50) * 50;
  return Math.max(whole, 1) * 100 - 1;
}

/** Picture from the image endpoint: an emoji for the keyword; the seed varies colour and angle. */
function image(keyword: string, seed: number): string {
  let icon = ICONS.get(keyword) ?? '📦';
  // Books get a different coloured book emoji for each group of four pictures.
  if (keyword === 'book') icon = BOOK_ICONS[Math.floor(seed / 4) % BOOK_ICONS.length]!;
  return `/api/images/product.svg?icon=${encodeURIComponent(icon)}&seed=${seed}`;
}

/** "Anna Müller" -> "anna.mueller@example.com" */
function emailFor(name: string): string {
  const ascii = name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  return `${ascii.replace(/ /g, '.')}@example.com`;
}

class Seeder {
  private readonly german = loadGerman();
  /** English texts that had no German translation (reported in the log at the end). */
  private readonly untranslated = new Set<string>();
  /** Fixed seed: the same random choices, and so the same catalog, on every fresh database. */
  private readonly rnd = new JavaRandom(42);
  /** The moment the seeding started; product and review dates are counted back from it. */
  private readonly now = Date.now();

  constructor(private readonly tx: Tx) {}

  /** The German text for an English one. Falls back to English and remembers the gap. */
  private de(english: string): string {
    const text = this.german.get(english);
    if (text === undefined) {
      this.untranslated.add(english);
      return english;
    }
    return text;
  }

  /** Creates an account; the password is hashed like a real sign-up. Returns the new user id. */
  private async user(name: string, email: string, password: string, role: Role): Promise<number> {
    const [u] = await this.tx
      .insert(users)
      .values({ name, email, passwordHash: await hashPassword(password), role })
      .returning({ id: users.id });
    return u!.id;
  }

  private description(cat: Cat, it: Item, brand: string): string {
    if (cat.books) {
      return (
        `"${it.name}" by ${brand} is a page-turner readers can't stop recommending. ` +
        "Thoughtfully written and beautifully paced, it's the kind of book you finish in a weekend " +
        'and think about for months. A perfect pick for your own shelf or as a gift for a fellow reader.'
      );
    }
    return (
      `Meet the ${brand} ${it.name} - built for everyday reliability and designed to make life ` +
      `a little easier. ${it.features.join('. ')}. ` +
      `Backed by ${brand}'s quality promise and our hassle-free returns, it's a smart choice ` +
      "whether you're upgrading or buying your first one."
    );
  }

  private descriptionDe(cat: Cat, it: Item, brand: string): string {
    if (cat.books) {
      return (
        `„${this.de(it.name)}“ von ${brand} ist ein Buch, das man nicht aus der Hand legen mag ` +
        'und das Leserinnen und Leser immer wieder weiterempfehlen. Sorgfältig geschrieben und wunderbar ' +
        'erzählt, liest man es an einem Wochenende aus und denkt monatelang darüber nach. Eine perfekte ' +
        'Wahl für das eigene Regal oder als Geschenk für andere Leseratten.'
      );
    }
    const features = it.features.map((f) => this.de(f)).join('. ');
    return (
      `Lernen Sie ${brand} ${this.de(it.name)} kennen - entwickelt für zuverlässigen Einsatz im Alltag ` +
      `und dafür gemacht, das Leben ein bisschen leichter zu machen. ${features}. ` +
      `Mit dem Qualitätsversprechen von ${brand} und unserer unkomplizierten Rückgabe ist es eine ` +
      'kluge Wahl, egal ob Sie aufrüsten oder zum ersten Mal kaufen.'
    );
  }

  async run(): Promise<{ products: number; reviews: number }> {
    const { rnd, tx } = this;
    await this.user('Erika Mustermann', ADMIN_EMAIL, config.SEED_ADMIN_PASSWORD, 'ADMIN');
    const demo = await this.user('Max Mustermann', DEMO_EMAIL, config.SEED_DEMO_PASSWORD, 'USER');
    await tx.insert(addresses).values({
      userId: demo,
      fullName: 'Max Mustermann',
      phone: '+49 30 12345678',
      line1: 'Musterstraße 42',
      line2: 'Hinterhaus, 2. OG',
      city: 'Berlin',
      state: 'Berlin',
      postalCode: '10115',
      country: 'Deutschland',
      isDefault: true,
    });
    const reviewers: number[] = [];
    for (const name of REVIEWER_NAMES) {
      reviewers.push(await this.user(name, emailFor(name), config.SEED_REVIEWER_PASSWORD, 'USER'));
    }

    // `lock` is a running counter that gives every picture its own seed (the image seed).
    let lock = 1;
    let productCount = 0;
    let reviewCount = 0;
    for (const cat of CATALOG) {
      const [category] = await tx
        .insert(categories)
        .values({
          name: cat.name,
          nameDe: this.de(cat.name),
          slug: cat.slug,
          description: cat.description,
          descriptionDe: this.de(cat.description),
          imageUrl: image(cat.keyword, 1000 + lock++),
        })
        .returning({ id: categories.id });

      for (const it of cat.items) {
        // The order of the random calls below must stay exactly as in the Java seeder.
        const brand = cat.brands[rnd.nextInt(cat.brands.length)]!;
        const price = euroCents(it.min + rnd.nextInt(it.max - it.min + 1));
        // A quarter of the products have no discount; the others have a list price 10% to 70% higher.
        const drawn = rnd.nextInt(4) === 0 ? price : euroCents((price / 100) * (1.1 + rnd.nextDouble() * 0.6));
        const listPrice = Math.max(drawn, price);
        // About 6% of products are sold out, about 12% are almost gone, the rest have plenty.
        const roll = rnd.nextInt(100);
        const stock = roll < 6 ? 0 : roll < 18 ? 1 + rnd.nextInt(5) : 10 + rnd.nextInt(190);

        // Four pictures per product, starting at a multiple of 4 so the first one is the centred variant.
        const first = Math.floor((lock + 3) / 4) * 4;
        const images = [0, 1, 2, 3].map((i) => image(it.keyword, first + i));
        lock = first + 4;

        const features: string[] = [];
        const featuresDe: string[] = [];
        if (cat.books) {
          features.push(`Written by ${brand}`);
          featuresDe.push(`Von ${brand}`);
        }
        for (const f of it.features) {
          features.push(f);
          featuresDe.push(this.de(f));
        }
        if (cat.books) {
          const pages = 180 + rnd.nextInt(420);
          features.push(`Paperback, ${pages} pages`);
          featuresDe.push(`Taschenbuch, ${pages} Seiten`);
        }
        for (const f of cat.extraFeatures) {
          features.push(f);
          featuresDe.push(this.de(f));
        }
        // The product was "created" up to 120 days ago, so the "newest" sort has something to show.
        const days = rnd.nextInt(120);
        const minutes = rnd.nextInt(1440);

        const [product] = await tx
          .insert(products)
          .values({
            name: cat.books ? `${it.name} (Paperback)` : `${brand} ${it.name}`,
            nameDe: cat.books ? `${this.de(it.name)} (Taschenbuch)` : `${brand} ${this.de(it.name)}`,
            brand,
            categoryId: category!.id,
            price: toDb(price),
            listPrice: toDb(listPrice),
            discountPercent: discountPercent(price, listPrice),
            stock,
            imageUrl: images[0]!,
            images,
            features,
            featuresDe,
            description: this.description(cat, it, brand),
            descriptionDe: this.descriptionDe(cat, it, brand),
            createdAt: new Date(this.now - days * DAY - minutes * MINUTE),
          })
          .returning({ id: products.id });
        productCount++;
        reviewCount += await this.reviews(product!.id, reviewers);
      }
    }
    // Report English texts that had no German translation, so de.txt can be completed.
    if (this.untranslated.size) {
      logger.warn({ missing: [...this.untranslated] }, 'No German text in seed/de.txt');
    }
    return { products: productCount, reviews: reviewCount };
  }

  /**
   * Writes a random set of reviews for one product (none for about one product in ten), then stores
   * the resulting count and average rating on the product itself.
   */
  private async reviews(productId: number, reviewers: number[]): Promise<number> {
    const { rnd } = this;
    const n = rnd.nextInt(10) < 1 ? 0 : 1 + rnd.nextInt(8);
    // Every reviewer writes at most one review of this product, so the shuffled pool gives distinct people.
    const pool = rnd.shuffle([...reviewers]);
    // Some products are simply better liked: the "good" products rarely get 1 or 2 stars.
    const bias = rnd.nextInt(3);
    const weights = bias === 0 ? [5, 5, 5, 4, 4, 3, 2, 1] : [5, 5, 5, 5, 4, 4, 4, 3];
    let sum = 0;
    const rows = [];
    for (let i = 0; i < n; i++) {
      const rating = weights[rnd.nextInt(weights.length)]!;
      const texts = rating >= 4 ? GOOD : rating === 3 ? OKAY : BAD;
      const [title, comment, titleDe, commentDe] = texts[rnd.nextInt(texts.length)]!;
      const verifiedPurchase = rnd.nextInt(4) !== 0;
      const days = rnd.nextInt(90);
      const hours = rnd.nextInt(24);
      rows.push({
        productId,
        userId: pool[i]!,
        rating,
        title: title!,
        comment: comment!,
        titleDe: titleDe!,
        commentDe: commentDe!,
        verifiedPurchase,
        createdAt: new Date(this.now - days * DAY - hours * HOUR),
      });
      sum += rating;
    }
    if (rows.length) {
      await this.tx.insert(reviews).values(rows);
    }
    await this.tx
      .update(products)
      .set({ reviewCount: n, rating: n === 0 ? 0 : Math.round((sum * 10) / n) / 10 })
      .where(eq(products.id, productId));
    return n;
  }
}

/** Creates the demo data when the database has no categories yet. Safe to call on every start. */
export async function seedIfEmpty(): Promise<void> {
  const [existing] = await db.select({ n: count() }).from(categories);
  if ((existing?.n ?? 0) > 0) return;
  const started = Date.now();
  // All of the seed data is written in one transaction: either all of it is there or none of it.
  const result = await db.transaction((tx) => new Seeder(tx).run());
  logger.info(
    `Seeded ${CATALOG.length} categories, ${result.products} products and ${result.reviews} reviews ` +
      `in ${Date.now() - started} ms. Accounts: ${ADMIN_EMAIL}, ${DEMO_EMAIL}`,
  );
}
