// Texto → trazos SVG con opentype.js (sin depender de fuentes del sistema).
import opentype from 'opentype.js';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const dir = path.join(path.dirname(require.resolve('@fontsource/archivo/package.json')), 'files');
const cache = {};
export function font(weight = 800) {
  if (!cache[weight]) {
    const b = readFileSync(path.join(dir, `archivo-latin-${weight}-normal.woff`));
    cache[weight] = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  }
  return cache[weight];
}

// Quita emojis y caracteres que la fuente no tiene.
export function clean(s, weight = 800) {
  const f = font(weight);
  return [...String(s || '')].filter((ch) => ch === ' ' || f.charToGlyphIndex(ch) > 0).join('').replace(/\s+/g, ' ').trim();
}

// Composición manual (glifo + kerning): evita el motor bidi de opentype.js, que no soporta esta fuente.
function layout(s, size, weight) {
  const f = font(weight), k = size / f.unitsPerEm;
  const glyphs = [...s].map((ch) => f.charToGlyph(ch));
  let x = 0;
  const pos = glyphs.map((g, i) => {
    const at = x;
    x += (g.advanceWidth || 0) * k;
    if (glyphs[i + 1]) x += f.getKerningValue(g, glyphs[i + 1]) * k;
    return { g, x: at };
  });
  return { pos, width: x };
}
export const width = (s, size, weight) => layout(s, size, weight).width;

export function wrap(s, size, weight, maxW, maxLines = 3) {
  const words = s.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (width(t, size, weight) <= maxW || !cur) cur = t;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.length <= maxLines && lines.every((l) => width(l, size, weight) <= maxW) ? lines : null;
}

// Encuentra el tamaño más grande que cabe.
export function fit(s, { weight = 800, maxW, maxLines = 2, max = 120, min = 36 }) {
  for (let size = max; size >= min; size -= 2) {
    const lines = wrap(s, size, weight, maxW, maxLines);
    if (lines) return { size, lines };
  }
  return { size: min, lines: wrap(s, min, weight, maxW, 99) || [s] };
}

// Devuelve <path> SVG para líneas de texto. anchor: 'start' | 'middle'
export function paths(lines, { size, weight = 800, x, y, anchor = 'middle', fill = '#fff', lineHeight = 1.08 }) {
  return lines.map((l, i) => {
    const lay = layout(l, size, weight);
    const x0 = anchor === 'middle' ? x - lay.width / 2 : x;
    const d = lay.pos.map((p) => p.g.getPath(x0 + p.x, y + i * size * lineHeight, size).toPathData(2)).join('');
    return `<path d="${d}" fill="${fill}"/>`;
  }).join('');
}
