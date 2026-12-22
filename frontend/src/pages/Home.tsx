import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Img } from '../components/Img';
import { ProductRow } from '../components/ProductRow';
import { useI18n } from '../i18n/i18n';
import { FREE_SHIPPING_FROM } from '../lib/config';
import { useProducts, useProductsByIds } from '../lib/catalog';
import { useCategories, useSession } from '../lib/queries';
import { recentlyViewedStore } from '../lib/recently-viewed';
import { useStore } from '../lib/store';
import styles from './Home.module.css';

interface Slide {
  title: string;
  text: string;
  cta: string;
  link: string;
  bg: string;
  /** Slug of the category whose picture is shown next to the text. */
  image: string;
}

/** The promotions, in order. The carousel moves to the next one every 6 seconds. */
const SLIDES: Slide[] = [
  {
    title: 'The Great Winter Sale',
    text: 'Up to 60% off on electronics, fashion and home essentials.',
    cta: 'Shop deals',
    link: '/search?sort=discount',
    bg: 'radial-gradient(120% 120% at 88% 12%, #7c6bff 0%, transparent 55%), radial-gradient(90% 90% at 8% 100%, #ff5f8f 0%, transparent 55%), #17132c',
    image: 'fashion',
  },
  {
    title: 'Upgrade your audio',
    text: 'Earbuds, headphones and speakers from top brands.',
    cta: 'Explore electronics',
    link: '/search?category=electronics',
    bg: 'radial-gradient(110% 110% at 90% 10%, #22c3ee 0%, transparent 50%), radial-gradient(80% 80% at 0% 100%, #6366f1 0%, transparent 55%), #0c1226',
    image: 'electronics',
  },
  {
    title: 'Bestselling books',
    text: 'Thrillers, fantasy and self-help, from {price}.', // {price} is filled in below
    cta: 'Browse books',
    link: '/search?category=books',
    bg: 'radial-gradient(100% 100% at 90% 0%, #34d399 0%, transparent 55%), radial-gradient(90% 90% at 0% 100%, #0ea5e9 0%, transparent 55%), #0a1d1b',
    image: 'books',
  },
  {
    title: 'Refresh your kitchen',
    text: 'Air fryers, cookware and more for every home chef.',
    cta: 'Shop home & kitchen',
    link: '/search?category=home-kitchen',
    bg: 'radial-gradient(100% 100% at 90% 10%, #fb923c 0%, transparent 55%), radial-gradient(90% 90% at 0% 100%, #e11d48 0%, transparent 55%), #26100f',
    image: 'home-kitchen',
  },
];

export default function Home() {
  const { t, price } = useI18n();
  const { isLoggedIn } = useSession();
  const categories = useCategories().data ?? [];
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const move = (step: number) => setSlide((s) => (s + step + SLIDES.length) % SLIDES.length);

  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => setSlide((s) => (s + 1) % SLIDES.length), 6000);
    return () => clearInterval(timer);
  }, [paused]);

  // The shelves. Each one is a separate, small product request.
  const deals = useProducts({ sort: 'discount', size: 12, inStock: true }).data?.content ?? [];
  const topRated = useProducts({ sort: 'rating', size: 12 }).data?.content ?? [];
  const newest = useProducts({ sort: 'newest', size: 12 }).data?.content ?? [];
  const electronics = useProducts({ category: 'electronics', size: 12 }).data?.content ?? [];
  const recentIds = useStore(recentlyViewedStore);
  const recent = useProductsByIds(recentIds).data ?? [];
  const imageOf = (slug: string) => categories.find((c) => c.slug === slug)?.imageUrl;
  const on = (i: number) => (i === slide ? styles.on : '');

  return (
    <>
      {/* React 19 moves this <title> into the page <head>. */}
      <title>RamyasShop – Online Shopping</title>
      <div className={`container ${styles.content}`}>
        {/* All slides stay rendered on top of each other and crossfade. The carousel then always has the
            height of its tallest slide, so the page below never jumps, and no picture reloads. */}
        <section
          className={styles.hero}
          aria-roledescription="carousel"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
        >
          {SLIDES.map((x, i) => (
            <div key={x.title} className={`${styles.bg} ${on(i)}`} style={{ background: x.bg }} />
          ))}
          {/* Text layer. Only the visible slide is read by screen readers and reachable by Tab (inert). */}
          <div className={styles.slides} aria-live={paused ? 'polite' : 'off'}>
            {SLIDES.map((x, i) => (
              <div
                key={x.title}
                className={`${styles.heroText} ${on(i)}`}
                inert={i !== slide}
                aria-hidden={i !== slide}
              >
                {/* Only the visible title is a real heading; the others are plain text. */}
                {i === slide ? <h1>{t(x.title)}</h1> : <div className={styles.title}>{t(x.title)}</div>}
                <p>{t(x.text, { price: price(7.99) })}</p>
                <Link className={`btn btn-lg ${styles.heroCta}`} to={x.link}>
                  {t(x.cta)} <span aria-hidden="true">→</span>
                </Link>
              </div>
            ))}
          </div>
          <div className={styles.heroArt} aria-hidden="true">
            <div className={styles.orb} />
            {SLIDES.map((x, i) => {
              const src = imageOf(x.image);
              return (
                src && (
                  <div key={x.title} className={`${styles.frame} ${on(i)}`}>
                    <Img src={src} alt="" loading="eager" />
                  </div>
                )
              );
            })}
          </div>
          <div className={styles.controls}>
            <div className={styles.dots}>
              {SLIDES.map((x, i) => (
                <button
                  key={x.title}
                  type="button"
                  className={i === slide ? styles.on : undefined}
                  aria-label={t(x.title)}
                  aria-current={i === slide}
                  onClick={() => setSlide(i)}
                />
              ))}
            </div>
            <div className={styles.arrows}>
              <button type="button" onClick={() => move(-1)} aria-label={t('Previous slide')}>
                ←
              </button>
              <button type="button" onClick={() => move(1)} aria-label={t('Next slide')}>
                →
              </button>
            </div>
          </div>
        </section>

        <ul className={styles.perks}>
          <li>
            <span aria-hidden="true">🚚</span>
            {t('FREE delivery on orders over {amount}', { amount: price(FREE_SHIPPING_FROM) })}
          </li>
          <li>
            <span aria-hidden="true">↩</span>
            {t('30 days Return')}
          </li>
          <li>
            <span aria-hidden="true">🔒</span>
            {t('Secure payments')}
          </li>
          <li>
            <span aria-hidden="true">✓</span>
            {t('Easy returns')}
          </li>
        </ul>

        <section className={styles.catSection}>
          <div className={styles.sectionHead}>
            <h2>{t('Shop by category')}</h2>
            <Link to="/search" className={styles.all}>
              {t('All products')} <span aria-hidden="true">→</span>
            </Link>
          </div>
          <div className={styles.cats}>
            {categories.map((c) => (
              <Link key={c.id} className={styles.cat} to={`/search?category=${c.slug}`}>
                <div className={styles.catImg}>
                  <Img src={c.imageUrl} alt="" />
                </div>
                <h3>{c.name}</h3>
                <span className={styles.shop}>{t('Shop now')}</span>
              </Link>
            ))}
          </div>
        </section>

        {!isLoggedIn && (
          <section className={styles.signinCard}>
            <div>
              <h2>{t('Sign in for the best experience')}</h2>
              <p>
                {t('Demo account:')} <b>demo@ramyasshop.de</b> / <b>demo123</b>
              </p>
            </div>
            <Link className="btn btn-lg" to="/login">
              {t('Sign in securely')} <span aria-hidden="true">→</span>
            </Link>
          </section>
        )}

        <ProductRow title="Today's Deals" products={deals} link="/search?sort=discount" />
        <ProductRow title="Top rated by customers" products={topRated} link="/search?sort=rating" />
        <ProductRow title="New arrivals" products={newest} link="/search?sort=newest" />
        <ProductRow title="Best sellers in Electronics" products={electronics} link="/search?category=electronics" />
        <ProductRow title="Your browsing history" products={recent} />
      </div>
    </>
  );
}
