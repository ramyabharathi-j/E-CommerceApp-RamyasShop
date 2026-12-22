import { Router } from 'express';
import { z } from 'zod';
import { parseParams } from '../http/validate.js';

/**
 * Placeholder "studio shots" for the fake catalog: an emoji on a soft gradient. The same (icon, seed)
 * always gives the same picture, and nothing depends on a third-party image host.
 */
export const imagesRouter = Router();

/** Query parameters: the emoji to draw and a seed number that picks the colour and the pose. */
const query = z.object({
  icon: z.string().default('📦'),
  seed: z.coerce.number().int().min(-2_147_483_648).max(2_147_483_647).default(0),
});

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Modulo that never goes negative (JavaScript's % keeps the sign of the left side). */
const floorMod = (x: number, m: number) => ((x % m) + m) % m;

/**
 * Builds the SVG markup for one picture. `variant` (seed mod 4) changes the pose: none, tilted,
 * enlarged, or smaller and tilted. The hue comes from the product group (seed div 4).
 */
export function productSvg(icon: string, seed: number): string {
  // Anything longer than 8 characters is not a short emoji, so the box icon is used instead.
  const glyph = escapeXml([...icon].length > 8 ? '📦' : icon);
  const hue = floorMod(Math.trunc(seed / 4) * 67, 360); // a product's 4 shots (seeds 4n..4n+3) share a colour
  const variant = floorMod(seed, 4);
  const transform =
    variant === 1
      ? 'rotate(-12 300 300) translate(0 10)'
      : variant === 2
        ? 'translate(-60 -40) scale(1.2)'
        : variant === 3
          ? 'rotate(10 300 300) scale(0.85) translate(50 40)'
          : '';
  const fontSize = variant === 2 ? 300 : 260;
  const hue2 = (hue + 40) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${hue},70%,97%)"/>
      <stop offset="1" stop-color="hsl(${hue2},60%,88%)"/>
    </linearGradient>
    <radialGradient id="spot" cx="0.5" cy="0.45" r="0.5">
      <stop offset="0" stop-color="#fff" stop-opacity="0.95"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="14" stdDeviation="14" flood-color="hsl(${hue},40%,30%)" flood-opacity="0.28"/>
    </filter>
  </defs>
  <rect width="600" height="600" fill="url(#bg)"/>
  <circle cx="300" cy="280" r="250" fill="url(#spot)"/>
  <ellipse cx="300" cy="500" rx="170" ry="22" fill="hsl(${hue},30%,40%)" opacity="0.14"/>
  <g transform="${transform}" filter="url(#shadow)">
    <text x="300" y="300" text-anchor="middle" dominant-baseline="central" font-size="${fontSize}"
          font-family="'Segoe UI Emoji','Apple Color Emoji','Noto Color Emoji',sans-serif">${glyph}</text>
  </g>
</svg>
`;
}

/** Sends the picture as SVG. The URL includes the seed, so the browser may cache it for a year. */
imagesRouter.get('/product.svg', (req, res) => {
  const { icon, seed } = parseParams(query, req.query);
  res.type('image/svg+xml').set('Cache-Control', 'public, max-age=31536000, immutable').send(productSvg(icon, seed));
});
