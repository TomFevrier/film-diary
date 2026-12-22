#!/usr/bin/env node
// Draws the app icons (home screen, app launcher), not the favicons:
//   static/icons/icon-<size>.png       a rounded tile, for desktop installs and the manifest's "any" purpose
//   static/icons/maskable-<size>.png   the full square: Android cuts its own shape out of it, so the emblem stays
//                                      inside the safe zone (the middle 80% circle)
//   static/apple-touch-icon.png        the full square at 180 px: iOS rounds the corners itself
//
// The tile is the page's background in small: a gradient, blurred colour patches (solid shapes under a Gaussian blur,
// as the patches drifting behind the page), the darker bottom and a film grain (coarser than the page's, to show at
// this size), with the panels' gold edge on the rounded tile. The emblem has a soft shadow. Everything that belongs to
// this site is in APP below.
//
//   npm run icons     (by hand when the design changes: the PNGs are committed, the build doesn't draw them)

import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = 512; // drawing units; every output is scaled from this square

const APP = {
  // the clapperboard of retro-cinema-2022's loading screen (src/components/LoadingScreen.svelte), in its CSS pixels:
  // a 128 x 88 slate, a band of -45° stripes along its top, and the clapper above it with 45° stripes, open (the
  // -20° of its "clap" animation). Stripes of 9.2 px drawn as shapes (no pattern seams), dark first from where CSS
  // starts a repeating gradient: the bottom-left corner for 45°, the bottom-right for -45°. Fitted into the 100-unit box.
  emblem: `
  <defs>
    <clipPath id="clapClip"><rect y="-16" width="128" height="16"/></clipPath>
    <clipPath id="bandClip"><rect width="128" height="16"/></clipPath>
  </defs>
  <g transform="translate(10.77 40.66) scale(0.6403)">
    <rect width="128" height="88" fill="#303030"/>
    <g clip-path="url(#bandClip)">
      <rect width="128" height="16" fill="#ffffff"/>
      <path fill="#303030" d="M154.02 16.00 L141.01 16.00 L157.01 0.00 L170.02 0.00 Z M128.00 16.00 L114.99 16.00 L130.99 0.00 L144.00 0.00 Z M101.98 16.00 L88.97 16.00 L104.97 0.00 L117.98 0.00 Z M75.96 16.00 L62.95 16.00 L78.95 0.00 L91.96 0.00 Z M49.94 16.00 L36.92 16.00 L52.92 0.00 L65.94 0.00 Z M23.91 16.00 L10.90 16.00 L26.90 0.00 L39.91 0.00 Z M-2.11 16.00 L-15.12 16.00 L0.88 0.00 L13.89 0.00 Z M-28.13 16.00 L-41.14 16.00 L-25.14 0.00 L-12.13 0.00 Z M-54.15 16.00 L-67.16 16.00 L-51.16 0.00 L-38.15 0.00 Z M-80.17 16.00 L-93.18 16.00 L-77.18 0.00 L-64.17 0.00 Z M-106.19 16.00 L-119.20 16.00 L-103.20 0.00 L-90.19 0.00 Z"/>
    </g>
    <g transform="rotate(-20)" clip-path="url(#clapClip)">
      <rect y="-16" width="128" height="16" fill="#ffffff"/>
      <path fill="#303030" d="M-26.02 0.00 L-13.01 0.00 L-29.01 -16.00 L-42.02 -16.00 Z M0.00 0.00 L13.01 0.00 L-2.99 -16.00 L-16.00 -16.00 Z M26.02 0.00 L39.03 0.00 L23.03 -16.00 L10.02 -16.00 Z M52.04 0.00 L65.05 0.00 L49.05 -16.00 L36.04 -16.00 Z M78.06 0.00 L91.08 0.00 L75.08 -16.00 L62.06 -16.00 Z M104.09 0.00 L117.10 0.00 L101.10 -16.00 L88.09 -16.00 Z M130.11 0.00 L143.12 0.00 L127.12 -16.00 L114.11 -16.00 Z M156.13 0.00 L169.14 0.00 L153.14 -16.00 L140.13 -16.00 Z M182.15 0.00 L195.16 0.00 L179.16 -16.00 L166.15 -16.00 Z M208.17 0.00 L221.18 0.00 L205.18 -16.00 L192.17 -16.00 Z M234.19 0.00 L247.20 0.00 L231.20 -16.00 L218.19 -16.00 Z"/>
    </g>
  </g>`,
  // red, as the page's warm corner, kept light enough for the dark slate to stand out: crimson into raspberry and wine
  base: ['#8a2430', '#6e1f3a', '#3e1430'], // top left → bottom right
  patches: [
    // [cx, cy, rx, ry, colour, opacity]: ellipses in the 512 square, blurred together
    [70, 50, 223, 180, '#d8443a', 0.85],
    [500, 110, 186, 150, '#b8325a', 0.6],
    [470, 510, 198, 160, '#6a1f48', 0.7],
    [40, 520, 186, 150, '#8e2233', 0.75]
  ],
  edge: '#eab62f',
  grain: 0.09
};

/**
 * One icon as SVG. `shape`: 'tile' (rounded, with the gold edge) or 'square' (full bleed). `scale`: the emblem's
 * width, as a share of the icon.
 */
function icon({ shape, scale }) {
  const tile = shape === 'tile';
  const r = tile ? 112 : 0;
  const w = S * scale;
  const at = (S - w) / 2;
  const patches = APP.patches.map(
    ([cx, cy, rx, ry, colour, alpha]) =>
      `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${colour}" fill-opacity="${alpha}"/>`
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <defs>
    <clipPath id="shape"><rect width="${S}" height="${S}" rx="${r}"/></clipPath>
    <linearGradient id="base" x1="0" y1="0" x2="1" y2="1">
      ${APP.base.map((c, i, all) => `<stop offset="${i / (all.length - 1)}" stop-color="${c}"/>`).join('')}
    </linearGradient>
    <linearGradient id="dark" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.25"/>
    </linearGradient>
    <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${APP.edge}" stop-opacity="1"/>
      <stop offset="0.4" stop-color="${APP.edge}" stop-opacity="0"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0.12"/>
    </linearGradient>
    <!-- grey noise, about two units a grain: still a texture once scaled down to 192 px -->
    <filter id="grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.42" numOctaves="2" seed="7" stitchTiles="stitch"/>
      <feColorMatrix type="saturate" values="0"/>
      <feComponentTransfer>
        <feFuncR type="linear" slope="2.4" intercept="-0.7"/><feFuncG type="linear" slope="2.4" intercept="-0.7"/>
        <feFuncB type="linear" slope="2.4" intercept="-0.7"/>
      </feComponentTransfer>
    </filter>
    <!-- the patches melt into each other, as on the page (wider than the tile, so its edges stay coloured) -->
    <filter id="blur" filterUnits="userSpaceOnUse" x="${-S}" y="${-S}" width="${3 * S}" height="${3 * S}">
      <feGaussianBlur stdDeviation="${S * 0.11}"/>
    </filter>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="${S * 0.022}" stdDeviation="${S * 0.03}" flood-color="#000" flood-opacity="0.45"/>
    </filter>
  </defs>
  <g clip-path="url(#shape)">
    <rect width="${S}" height="${S}" fill="url(#base)"/>
    <g filter="url(#blur)">${patches.join('')}</g>
    <rect width="${S}" height="${S}" fill="url(#dark)"/>
    <rect width="${S}" height="${S}" filter="url(#grain)" opacity="${APP.grain}"/>
    <g filter="url(#shadow)" transform="translate(${at} ${at}) scale(${w / 100})">${APP.emblem}</g>
  </g>
  ${tile ? `<rect x="2.5" y="2.5" width="${S - 5}" height="${S - 5}" rx="${r - 2.5}" fill="none" stroke="url(#edge)" stroke-width="5"/>` : ''}
</svg>`;
}

function write(svg, size, file) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  const out = path.join(root, file);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, png);
  console.log('[icons]', file, `${(png.length / 1024).toFixed(0)} KB`);
}

// the tile fills its square (Chrome draws installed apps' icons as they are); the maskable emblem stays in the middle
// 80% circle Android keeps; iOS shows the square under a rounded mask, a little larger than Android's
for (const size of [192, 512]) {
  write(icon({ shape: 'tile', scale: 0.73 }), size, `static/icons/icon-${size}.png`);
  write(icon({ shape: 'square', scale: 0.62 }), size, `static/icons/maskable-${size}.png`);
}
write(icon({ shape: 'square', scale: 0.73 }), 180, 'static/apple-touch-icon.png');

// The manifests point at the icons with ?v=<hash of the file>: a new icon changes the manifest, which is what Chrome
// watches to update an installed app (it checks when the app is opened, about once a day)
const version = (file) =>
  crypto
    .createHash('sha1')
    .update(fs.readFileSync(path.join(root, 'static', file)))
    .digest('hex')
    .slice(0, 8);
for (const name of fs
  .readdirSync(path.join(root, 'static'))
  .filter((f) => f.endsWith('.webmanifest'))) {
  const file = path.join(root, 'static', name);
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const i of manifest.icons) {
    const src = i.src.split('?')[0];
    i.src = `${src}?v=${version(src)}`;
  }
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log('[icons]', `static/${name}: icon URLs versioned`);
}
