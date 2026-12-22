#!/usr/bin/env node
// Generates the social preview image (1200x630 JPEG) from the data, at build time:
//   static/og/og-<lang>.jpg   (always the same name; the page links it with ?v=<hash>, so social networks fetch a changed image)
//   static/og/og-<lang>.png   (the same image, for links shared before the switch to JPEG: their cached previews point there)
//   src/lib/data/og.json      (file name, alt text and description, read by +page.svelte for the <meta> tags)
//
// Shows the year's best-rated first watches (posters from TMDb) and a few stats. It never fails the build: if anything
// goes wrong it logs why and writes og.json without an image, and the page simply gets no og:image.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { analyse, describe, titleOf, TEXT } from './og-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const log = (...a) => console.log('[og]', ...a);
const config = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
const DATA = path.join(root, 'src/lib/data/films.json');
const OUT_JSON = path.join(root, 'src/lib/data/og.json');
const OUT_DIR = path.join(root, 'static/og');
const CACHE = path.join(root, '.cache/og');
const IMAGE_BASE = process.env.TMDB_IMAGE_BASE ?? 'https://image.tmdb.org/t/p/w342';
const W = 1200;
const H = 630;
const GOLD = '#eab62f';

/**
 * Where the page lives, for the absolute URLs in the <meta> tags. Production: config.siteUrl. Netlify branch deploys
 * and deploy previews: their own address, so that the preview's og:image can be opened (SITE_URL overrides both).
 */
function siteUrl() {
  const own =
    process.env.CONTEXT && process.env.CONTEXT !== 'production'
      ? process.env.DEPLOY_PRIME_URL
      : null;
  const url = process.env.SITE_URL ?? (own ? `${own}/` : config.siteUrl);
  return url.endsWith('/') ? url : `${url}/`;
}

// ---- posters --------------------------------------------------------------------------------------------------

/** A poster as a data: URI (cached on disk), or null when it can't be fetched. */
async function poster(file) {
  const cached = path.join(CACHE, file.replace(/[^\w.-]/g, '_'));
  try {
    if (!fs.existsSync(cached)) {
      const res = await fetch(IMAGE_BASE + file, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.mkdirSync(CACHE, { recursive: true });
      fs.writeFileSync(cached, Buffer.from(await res.arrayBuffer()));
    }
    const bytes = fs.readFileSync(cached);
    const type = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg';
    return `data:${type};base64,${bytes.toString('base64')}`;
  } catch (e) {
    log(`poster ${file} unavailable (${e.message}), using a placeholder`);
    return null;
  }
}

// ---- the card -------------------------------------------------------------------------------------------------

const h = (type, style, ...children) => ({
  type,
  props: {
    style: { display: 'flex', ...style },
    children: children.flat().filter((c) => c != null)
  }
});

/** A Lucide icon as an inline SVG (its path data is read from the installed package). */
const iconNodes = {};
function glyph(name, size) {
  iconNodes[name] ??= JSON.parse(
    fs
      .readFileSync(
        require.resolve(`@lucide/svelte/icons/${name}`).replace(/\.js$/, '.svelte'),
        'utf8'
      )
      .match(/__iconData = (\{.*?\});/s)[1]
  ).node;
  return {
    type: 'svg',
    props: {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: GOLD,
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      style: { marginRight: 12, marginTop: 5 },
      children: iconNodes[name].map(([tag, attrs]) => ({ type: tag, props: attrs }))
    }
  };
}

/** The films count is the headline (gold, bigger); the other numbers are white. Lining figures, so they sit on the baseline. */
const numberStyle = (size, headline, extra = {}) => ({
  fontFamily: 'Playfair Display',
  fontWeight: 700,
  fontSize: size,
  lineHeight: 1,
  fontFeatureSettings: '"lnum"',
  color: headline ? GOLD : '#ffffff',
  paddingTop: 4,
  ...extra
});

/**
 * The page's background, drawn by resvg as one image under the card (satori can't blend colour fields or make noise):
 * the base gradient and its crimson glow, the slow colour patches of the site (navy, crimson, plum, gold) where the
 * page shows them at rest, the room darkening at the bottom, a soft light behind the heading (the pointer's torch),
 * and the film grain of app.css.
 */
function backdrop(Resvg) {
  const glow = (id, cx, cy, r, colour, alpha, end = 0.7) =>
    `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}">` +
    `<stop offset="0" stop-color="${colour}" stop-opacity="${alpha}"/>` +
    `<stop offset="${end}" stop-color="${colour}" stop-opacity="0"/></radialGradient>`;
  const fields = [
    glow('red', 216, 76, 620, '#b22222', 0.38, 1),
    glow('navy', 980, 140, 560, '#3a4fa3', 0.2),
    glow('crimson', 160, 560, 460, '#b22222', 0.16),
    glow('plum', 900, 600, 560, '#6a2a8a', 0.2),
    glow('gold', 1120, 380, 360, '#eab62f', 0.14),
    glow('torch', 300, 200, 420, '#fff2d4', 0.07, 1)
  ];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="base" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="${H * 1.43}">
      <stop offset="0" stop-color="#0a0f24"/><stop offset="0.58" stop-color="#111a44"/>
      <stop offset="1" stop-color="#2b1030"/>
    </linearGradient>
    <linearGradient id="dark" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.3"/>
    </linearGradient>
    ${fields.join('\n    ')}
    <filter id="grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/>
    </filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#base)"/>
  ${fields.map((f) => `<rect width="${W}" height="${H}" fill="url(#${f.match(/id="(\w+)"/)[1]})"/>`).join('\n  ')}
  <rect width="${W}" height="${H}" fill="url(#dark)"/>
  <rect width="${W}" height="${H}" filter="url(#grain)" opacity="0.1"/>
</svg>`;
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: W } }).render().asPng();
  return `data:image/png;base64,${png.toString('base64')}`;
}

function card({ stats, hours, films, lang, background }) {
  const T = TEXT[lang];
  const n = (x) => x.toLocaleString(lang);
  const host = config.siteUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');

  // number (+ label), optionally preceded by an icon; every row has the same height so the icons line up
  const stat = (value, label, icon, size, headline = false) =>
    h(
      'div',
      { alignItems: 'center', height: 64 },
      icon ? glyph(icon, 30) : null,
      h('div', numberStyle(size, headline, { marginRight: 8 }), value),
      label
        ? h(
            'div',
            {
              fontFamily: 'Lato',
              fontWeight: 400,
              fontSize: 26,
              color: '#aab4e4',
              paddingTop: Math.round(size * 0.4) + (headline ? 8 : 0)
            },
            label
          )
        : null
    );
  // the three ways of watching, side by side: cinema, Blu-ray, streaming
  const media = h(
    'div',
    { alignItems: 'center', height: 64 },
    [
      ['popcorn', stats.cinema],
      ['disc-3', stats.physical],
      ['tv', stats.streaming]
    ].map(([icon, v]) =>
      h(
        'div',
        { alignItems: 'center', marginRight: 30 },
        glyph(icon, 30),
        h('div', numberStyle(40, false), n(v))
      )
    )
  );

  // a fan of up to five posters: the middle one in front, the outer ones tilted and lower
  const rotate = [-9, -4.5, 0, 4.5, 9];
  const lift = [46, 18, 0, 18, 46];
  const order = [0, 4, 1, 3, 2]; // paint order: outer posters first
  const count = films.length;
  // the best film goes in the middle, in front; the next ones alternate to its left and right
  films = films.reduce((row, f, i) => (i % 2 ? [f, ...row] : [...row, f]), []);
  const spread = 92;
  const fan = order
    .map((slot) => ({ slot, film: films[slot - ((5 - count) >> 1)] }))
    .filter((x) => x.film)
    .map(({ slot, film }) =>
      h(
        'div',
        {
          position: 'absolute',
          left: (slot - ((5 - count) >> 1)) * spread,
          top: lift[slot],
          width: 228,
          height: 342,
          borderRadius: 12,
          overflow: 'hidden',
          transform: `rotate(${rotate[slot]}deg)`,
          border: '3px solid rgba(255,255,255,0.22)',
          boxShadow: '0 20px 44px rgba(0,0,0,0.6)',
          background: '#1a2352'
        },
        film.image
          ? {
              type: 'img',
              props: {
                src: film.image,
                width: 228,
                height: 342,
                style: { width: 228, height: 342, objectFit: 'cover' }
              }
            }
          : h(
              'div',
              {
                width: 228,
                height: 342,
                alignItems: 'center',
                justifyContent: 'center',
                padding: 24,
                textAlign: 'center',
                background: 'linear-gradient(160deg, #7a1f27, #1a2352)',
                color: '#f3e7c3',
                fontFamily: 'Playfair Display',
                fontWeight: 700,
                fontSize: 30
              },
              film.title
            )
      )
    );
  const fanWidth = (count - 1) * spread + 228 + 40;

  const sprockets = (top) =>
    h(
      'div',
      {
        position: 'absolute',
        left: 14,
        top,
        width: W - 28,
        height: 18,
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 0
      },
      Array.from({ length: 36 }, () =>
        h('div', { width: 18, height: 12, borderRadius: 3, background: 'rgba(255,255,255,0.11)' })
      )
    );

  return h(
    'div',
    {
      position: 'relative',
      width: W,
      height: H,
      background: '#0a0f24'
    },
    {
      type: 'img',
      props: {
        src: background,
        width: W,
        height: H,
        style: { position: 'absolute', left: 0, top: 0, width: W, height: H }
      }
    },
    sprockets(20),
    sprockets(H - 38),
    h(
      'div',
      { position: 'absolute', left: 76, top: 64, flexDirection: 'column', width: 520 },
      h(
        'div',
        { fontFamily: 'Assistant', fontWeight: 800, fontSize: 30, letterSpacing: 7, color: GOLD },
        T.heading
      ),
      h(
        'div',
        {
          fontFamily: 'Playfair Display',
          fontWeight: 800,
          fontSize: 150,
          lineHeight: 1.05,
          color: '#ffffff',
          marginTop: 0
        },
        String(stats.year)
      ),
      h(
        'div',
        { flexDirection: 'column', marginTop: 14 },
        stat(n(stats.films), T.films, null, 56, true),
        stat(n(hours), T.hours, 'clock-3', 38),
        media
      )
    ),
    h(
      'div',
      {
        position: 'absolute',
        right: 70,
        bottom: 56,
        fontFamily: 'Lato',
        fontWeight: 400,
        fontSize: 24,
        color: '#7e89bb'
      },
      host
    ),
    films.length
      ? h('div', { position: 'absolute', right: 44, top: 112, width: fanWidth, height: 420 }, fan)
      : null
  );
}

// ---- main -----------------------------------------------------------------------------------------------------

async function main() {
  const films = JSON.parse(fs.readFileSync(DATA, 'utf8')).films;
  const picked = analyse(films, {});

  const fontFile = (pkg, file) =>
    fs.readFileSync(require.resolve(`@fontsource/${pkg}/files/${file}`));
  const fonts = [
    {
      name: 'Lato',
      data: fontFile('lato', 'lato-latin-400-normal.woff'),
      weight: 400,
      style: 'normal'
    },
    {
      name: 'Lato',
      data: fontFile('lato', 'lato-latin-700-normal.woff'),
      weight: 700,
      style: 'normal'
    },
    {
      name: 'Assistant',
      data: fontFile('assistant', 'assistant-latin-800-normal.woff'),
      weight: 800,
      style: 'normal'
    },
    {
      name: 'Playfair Display',
      data: fontFile('playfair-display', 'playfair-display-latin-700-normal.woff'),
      weight: 700,
      style: 'normal'
    },
    {
      name: 'Playfair Display',
      data: fontFile('playfair-display', 'playfair-display-latin-800-normal.woff'),
      weight: 800,
      style: 'normal'
    }
  ];

  const { default: satori } = await import('satori');
  const { Resvg } = await import('@resvg/resvg-js');
  const { default: jpeg } = await import('jpeg-js');
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const out = { width: W, height: H, siteUrl: siteUrl() };
  const background = backdrop(Resvg); // the same for both languages: drawn once
  for (const lang of Object.keys(TEXT)) {
    const { summary, description, hours } = describe(picked, lang);
    // posters in the card's language
    const images = await Promise.all(
      picked.best.map((f) => {
        const file = f.posters?.[lang] ?? f.posters?.en;
        return file ? poster(file) : null;
      })
    );
    const shown = picked.best.map((f, i) => ({ title: titleOf(f, lang), image: images[i] }));
    const svg = await satori(card({ stats: picked.stats, hours, films: shown, lang, background }), {
      width: W,
      height: H,
      fonts
    });
    const img = new Resvg(svg, { fitTo: { mode: 'width', value: W } }).render();
    // JPEG: the background's film grain is noise, which PNG can't compress (1.4 MB against about 150 KB)
    const jpg = jpeg.encode({ data: img.pixels, width: img.width, height: img.height }, 88).data;
    const hash = crypto.createHash('sha1').update(jpg).digest('hex').slice(0, 10);
    const name = `og-${lang}.jpg`;
    fs.writeFileSync(path.join(OUT_DIR, name), jpg);
    // the PNG was the image until December 2026: previews cached since then still ask for it, so it stays served
    fs.writeFileSync(path.join(OUT_DIR, `og-${lang}.png`), img.asPng());
    archive(name, hash);
    out[lang] = { file: `og/${name}?v=${hash}`, description, alt: `${TEXT[lang].alt}, ${summary}` };
    log(`${lang}: ${description}`);
    log(
      `${lang}: wrote static/og/${name} (${(jpg.length / 1024).toFixed(0)} KB, ${images.filter(Boolean).length}/${images.length} posters)`
    );
  }
  fs.writeFileSync(OUT_JSON, JSON.stringify(out));
}

// The image is always served at the same address (og-<lang>.jpg), so a link preview that was cached never breaks;
// ?v=<hash> in the URL still makes social networks fetch a new image when it changes. Every version is kept in .cache
// (not deployed), under its hash.
const ARCHIVE = path.join(root, '.cache/og-archive');
function archive(name, hash) {
  fs.mkdirSync(ARCHIVE, { recursive: true });
  fs.copyFileSync(
    path.join(OUT_DIR, name),
    path.join(ARCHIVE, name.replace(/\.\w+$/, `-${hash}$&`))
  );
}

try {
  await main();
} catch (e) {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.writeFileSync(OUT_JSON, JSON.stringify({}));
  log(`could not generate the preview images (${e.message}); the pages will have no og:image`);
}
