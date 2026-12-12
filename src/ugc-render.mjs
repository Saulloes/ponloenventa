// Composición de las plantillas con personaje (`ugc` con foto, `presentador` sin foto). Todo con sharp + FFmpeg.
//   - El clip del personaje (Veo, 720p con voz) va a pantalla completa, con SU audio.
//   - `ugc`: a los ~1.5 s entra arriba una tarjeta con la FOTO REAL del vendedor, entera y sin recortar el fondo
//     (esquinas redondeadas y borde blanco, tipo sticker). Ningún modelo toca esos píxeles: fiel por construcción.
//   - Subtítulos grandes abajo con el guion ya verificado (no con lo que «oyó» un modelo).
//   - Etiqueta fija y discreta «Personaje creado con IA».
//   - Cierre de ~2.5 s sobre el último cuadro desenfocado y oscurecido: foto real grande (ugc) o nombre del servicio
//     (presentador) + precio + llamada a la acción.
import sharp from 'sharp';
import ffmpegPath from 'ffmpeg-static';
import ffprobe from 'ffprobe-static';
import { mkdir, rename, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { runProc } from './cancel.mjs';
import * as T from './text.mjs';

const W = 1080, H = 1920, FPS = 24, XF = 0.3;
export const AI_LABEL = 'Personaje creado con IA';
// En el servidor FFmpeg ve todos los núcleos del anfitrión y abre un hilo por núcleo en cada filtro: con un montaje de muchos filtros el
// contenedor se queda sin hilos («Resource temporarily unavailable», visto en producción el 12-dic). Se acotan los hilos y, si aun así
// falla por recursos, se reintenta una vez con un solo hilo.
const HILOS = ['-filter_threads', '2', '-filter_complex_threads', '2'];
const run = async (args) => {
  const base = ['-hide_banner', '-loglevel', 'error', '-y'];
  try { return await runProc(ffmpegPath, [...base, ...HILOS, ...args], { name: 'ffmpeg' }); }
  catch (e) {
    if (e?.name === 'AbortError' || !/temporarily unavailable|reinitializing filters|Cannot allocate/i.test(String(e?.message || e))) throw e;
    return runProc(ffmpegPath, [...base, '-filter_threads', '1', '-filter_complex_threads', '1', '-threads', '1', ...args], { name: 'ffmpeg' });
  }
};
const svgWrap = (inner, w = W, h = H) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>`;
const png = (svg, out) => sharp(Buffer.from(svg)).png({ compressionLevel: 2 }).toFile(out);
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
const onColor = (hex) => (lum(hex) > 0.6 ? '#111111' : '#ffffff');
// El acento del director puede ser muy oscuro o muy pálido para una etiqueta sobre video: se lleva a un tono que se lea.
export function vivid(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return '#ffd60a';
  const l = lum(hex);
  return l < 0.5 || l > 0.9 ? '#ffd60a' : hex; // sobre video y sobre el cierre oscuro: un acento apagado no se lee
}

// ---------- Datos del clip ----------
export async function probe(file) {
  const r = await runProc(ffprobe.path, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file], { name: 'ffprobe', stdio: ['ignore', 'pipe', 'pipe'] });
  const j = JSON.parse(r.stdout || '{}');
  const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
  return { duration: +j.format?.duration || 0, audio: (j.streams || []).some((s) => s.codec_type === 'audio'), width: v.width, height: v.height };
}
// Ventana en la que el personaje habla, por detección de silencio (sin modelo). Si no se distingue (ruido de ambiente), casi todo el clip.
export const AUDIO_CLEAN_CHAIN = 'highpass=f=90:poles=2,lowpass=f=9000:poles=2,agate=threshold=0.012:ratio=2:range=0.35:attack=8:release=220:knee=4';
const AUDIO_CLEAN = process.env.PEV_UGC_AUDIO === 'limpio' ? AUDIO_CLEAN_CHAIN : '';
export async function speechWindow(file, duration) {
  const def = { from: 0.25, to: Math.max(1, duration - 0.5), detected: false };
  try {
    // Con ruido de ambiente el umbral de -32 dB no encuentra el silencio final y el último subtítulo se quedaba en pantalla
    // cuando el personaje ya solo sonreía: si no aparece, se busca otra vez con -24 dB.
    let from = 0.1, to = duration - 0.1, cola = false;
    for (const db of [-32, -24]) {
      const r = await runProc(ffmpegPath, ['-hide_banner', '-i', file, '-vn', '-af', `silencedetect=noise=${db}dB:d=0.25`, '-f', 'null', '-'], { name: 'ffmpeg' });
      const starts = [...r.stderr.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => +m[1]);
      const ends = [...r.stderr.matchAll(/silence_end: (-?[\d.]+)/g)].map((m) => +m[1]);
      if (db === -32 && starts.length && starts[0] <= 0.15 && ends[0]) from = ends[0];
      const last = starts.at(-1);
      if (last != null && (ends.length < starts.length || ends.at(-1) >= duration - 0.15) && last > from) { to = last; cola = true; }
      if (cola) break;
    }
    if (to - from < 2.5) return def;
    return { from: Math.max(0, from - 0.12), to: Math.min(duration, to + 0.2), detected: true };
  } catch (e) { if (e?.name === 'AbortError' || e?.code === 'CANCELADO') throw e; return def; }
}

// ---------- Subtítulos ----------
// Reparte el guion en grupos cortos (frases; las largas se parten antes de una palabra de enlace) y les da tiempos proporcionales a su largo
// dentro de la ventana en que se habla. → [{ text, from, to }]
export function subtitleGroups(script, { from = 0.25, to = 7.5 } = {}) {
  const words = String(script || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const MAX = 6, LINK = /^(y|e|o|u|pero|que|porque|con|para|por|en|de|del|a|al)$/i;
  // 1) Frases: se corta en la puntuación.
  let groups = [], cur = [];
  for (const w of words) { cur.push(w); if (/[.?!,;:…]$/.test(w)) { groups.push(cur); cur = []; } }
  if (cur.length) groups.push(cur);
  // 2) Una frase larga se parte ANTES de la palabra de enlace más cercana a la mitad («Cuesta 300 pesos / y tiene envíos…»).
  const split = (g) => {
    if (g.length <= MAX) return [g];
    let best = -1;
    for (let i = 2; i <= g.length - 2; i++) if (LINK.test(g[i]) && (best < 0 || Math.abs(i - g.length / 2) < Math.abs(best - g.length / 2))) best = i;
    if (best < 0) best = Math.ceil(g.length / 2);
    return [...split(g.slice(0, best)), ...split(g.slice(best))];
  };
  groups = groups.flatMap(split);
  // 3) Un grupo de una o dos palabras se une a un vecino si juntos caben (prefiere el anterior cuando no cierra frase).
  for (let i = 0; i < groups.length && groups.length > 1; i++) {
    if (groups[i].length >= 3) continue;
    const prev = groups[i - 1], next = groups[i + 1];
    const prevOk = prev && prev.length + groups[i].length <= MAX + 1 && !/[.?!…]$/.test(prev.at(-1));
    const nextOk = next && next.length + groups[i].length <= MAX + 1 && !/[.?!…]$/.test(groups[i].at(-1));
    if (prevOk) { prev.push(...groups[i]); groups.splice(i, 1); i--; }
    else if (nextOk) { next.unshift(...groups[i]); groups.splice(i, 1); i--; }
    else if (prev && prev.length + groups[i].length <= MAX + 1) { prev.push(...groups[i]); groups.splice(i, 1); i--; }
  }
  // Peso = letras + una pausa por cada cierre de frase.
  const weight = (g) => g.reduce((a, w) => a + w.replace(/[^\p{L}\p{N}]/gu, '').length + 1 + (/[.?!…]$/.test(w) ? 4 : /[,;:]$/.test(w) ? 2 : 0), 0);
  const total = groups.reduce((a, g) => a + weight(g), 0);
  let t = from;
  return groups.map((g, i) => {
    const d = (to - from) * weight(g) / total, a = t;
    t += d;
    return { text: g.join(' '), from: +a.toFixed(2), to: +(i === groups.length - 1 ? to : t).toFixed(2) };
  });
}

function subtitleSvg(text, cy = 1420) {
  const t = T.clean(text, 900);
  const f = T.fit(t, { weight: 900, maxW: 900, maxLines: 2, max: 84, min: 50 });
  const lh = 1.14, tw = Math.max(...f.lines.map((l) => T.width(l, f.size, 900)));
  const bw = tw + 84, bh = f.lines.length * f.size * lh + 52;
  const y0 = cy - bh / 2;
  return `<rect x="${(W - bw) / 2}" y="${y0}" width="${bw}" height="${bh}" rx="30" fill="#000" fill-opacity="0.66"/>` +
    T.paths(f.lines, { size: f.size, weight: 900, x: W / 2, y: y0 + 26 + f.size * 0.8, fill: '#ffffff', lineHeight: lh });
}

function pillSvg({ text, cx, cy, color, size = 72, maxW = 760, weight = 900, padX = 44, padY = 22 }) {
  const t = T.clean(text, weight);
  const f = T.fit(t, { weight, maxW, maxLines: 1, max: size, min: 36 });
  const tw = T.width(f.lines[0], f.size, weight), w = tw + padX * 2, h = f.size + padY * 2;
  return { w, h, svg: `<rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="${h / 2}" fill="${color}"/>` + T.paths(f.lines, { size: f.size, weight, x: cx, y: cy + f.size * 0.35, fill: onColor(color) }) };
}

// ---------- Tarjeta con la foto real ----------
// La foto ENTERA (solo se reduce), con esquinas redondeadas, borde blanco y sombra. Sin recorte de fondo y sin modelo.
// → { buf, w, h } PNG con transparencia.
export async function photoCard(imagePath, { maxW, maxH, border = 14, radius = 34, tilt = 0 }) {
  const src = await sharp(imagePath).rotate().resize(Math.round(maxW - 2 * border), Math.round(maxH - 2 * border), { fit: 'inside', withoutEnlargement: false }).png().toBuffer({ resolveWithObject: true });
  const iw = src.info.width, ih = src.info.height, cw = iw + 2 * border, ch = ih + 2 * border, m = 36;
  const mask = Buffer.from(svgWrap(`<rect width="${iw}" height="${ih}" rx="${radius - border / 2}" fill="#fff"/>`, iw, ih));
  const photo = await sharp(src.data).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const back = Buffer.from(svgWrap(`<defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter></defs>
    <rect x="${m}" y="${m + 10}" width="${cw}" height="${ch}" rx="${radius}" fill="#000" fill-opacity="0.5" filter="url(#s)"/>
    <rect x="${m}" y="${m}" width="${cw}" height="${ch}" rx="${radius}" fill="#ffffff"/>`, cw + 2 * m, ch + 2 * m));
  let card = sharp(back).composite([{ input: photo, left: m + border, top: m + border }]).png();
  if (tilt) card = sharp(await card.toBuffer()).rotate(tilt, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png();
  const out = await card.toBuffer({ resolveWithObject: true });
  return { buf: out.data, w: out.info.width, h: out.info.height, photo: { w: iw, h: ih } };
}

// ---------- Marca del negocio ----------
// El logo del vendedor TAL CUAL (solo reducido, entero, con su transparencia) sobre una tarjeta limpia de esquinas redondeadas.
// La tarjeta es blanca; si el logo es claro sobre transparente (no se vería), la tarjeta es oscura. → Buffer PNG de size×size.
export async function logoBadge(logoPath, size) {
  size = Math.round(size);
  const pad = Math.round(size * 0.12), inner = size - 2 * pad;
  const logo = await sharp(logoPath).resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).ensureAlpha().png().toBuffer();
  const px = await sharp(logo).resize(48, 48, { fit: 'fill' }).raw().toBuffer();
  let lumSum = 0, aSum = 0;
  for (let i = 0; i < px.length; i += 4) { const a = px[i + 3] / 255; lumSum += a * (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255; aSum += a; }
  const claro = aSum > 0 && aSum < 48 * 48 * 0.97 && lumSum / aSum > 0.82;
  const back = Buffer.from(svgWrap(`<rect width="${size}" height="${size}" rx="${Math.round(size * 0.24)}" fill="${claro ? '#151515' : '#ffffff'}"/>`, size, size));
  return sharp(back).composite([{ input: logo, left: pad, top: pad }]).png().toBuffer();
}
// Una línea que cabe en maxW: primero se reduce la letra; si ni así, se corta con puntos suspensivos.
function oneLine(text, { weight, maxW, max, min }) {
  let t = T.clean(text, weight);
  for (let size = max; size >= min; size -= 2) if (T.width(t, size, weight) <= maxW) return { text: t, size, w: T.width(t, size, weight) };
  const dots = T.clean('…', weight) || '...';
  while (t.length > 1 && T.width(t + dots, min, weight) > maxW) t = t.slice(0, -1).trimEnd();
  return { text: t + dots, size: min, w: T.width(t + dots, min, weight) };
}
// Marca chica y sobria para la esquina superior derecha (la izquierda es de «Personaje creado con IA»): logo + nombre en una pastilla
// translúcida. → { buf, w, h } o null si no hay nada que poner.
export async function brandMark({ nombre = '', logoPath = null } = {}, { maxW = 540, h = 70 } = {}) {
  const name = T.clean(nombre, 700);
  if (!name && !logoPath) return null;
  const b = logoPath ? 56 : 0, padL = logoPath ? 7 : 24, gap = logoPath && name ? 13 : 0, padR = name ? 24 : 7;
  const t = name ? oneLine(name, { weight: 700, maxW: maxW - padL - b - gap - padR, max: 33, min: 23 }) : null;
  const w = Math.ceil(padL + b + gap + (t?.w || 0) + padR);
  const svg = svgWrap(`<rect width="${w}" height="${h}" rx="${h / 2}" fill="#000" fill-opacity="0.46"/>` + (t ? T.paths([t.text], { size: t.size, weight: 700, x: padL + b + gap, y: h / 2 + t.size * 0.36, anchor: 'start', fill: '#ffffff' }) : ''), w, h);
  const layers = logoPath ? [{ input: await logoBadge(logoPath, b), left: padL, top: Math.round((h - b) / 2) }] : [];
  return { buf: await sharp(Buffer.from(svg)).composite(layers).png().toBuffer(), w, h };
}
// Marca para el cierre. `fila`: logo y nombre en un renglón (cierre con foto). Si no: logo arriba y nombre abajo (cierre sin foto).
// → { buf, w, h } (centrar en X) o null.
export async function brandBlock({ nombre = '', logoPath = null } = {}, { fila = true, maxW = 900, fill = '#ffffff' } = {}) {
  const name = T.clean(nombre, 800);
  if (!name && !logoPath) return null;
  if (fila) {
    const b = logoPath ? 112 : 0, gap = logoPath && name ? 26 : 0, h = logoPath ? b : 76;
    const t = name ? oneLine(name, { weight: 800, maxW: maxW - b - gap, max: 60, min: 30 }) : null;
    const w = Math.ceil(b + gap + (t?.w || 0));
    const svg = svgWrap(t ? T.paths([t.text], { size: t.size, weight: 800, x: b + gap, y: h / 2 + t.size * 0.36, anchor: 'start', fill }) : '', w, h);
    return { buf: await sharp(Buffer.from(svg)).composite(logoPath ? [{ input: await logoBadge(logoPath, b), left: 0, top: 0 }] : []).png().toBuffer(), w, h };
  }
  const b = logoPath ? 210 : 0, t = name ? oneLine(name, { weight: 800, maxW, max: 62, min: 32 }) : null;
  const w = Math.ceil(Math.max(b, t?.w || 0)), h = Math.ceil(b + (t ? (b ? 30 : 0) + t.size * 1.15 : 0));
  const svg = svgWrap(t ? T.paths([t.text], { size: t.size, weight: 800, x: w / 2, y: b + (b ? 30 : 0) + t.size * 0.86, fill }) : '', w, h);
  return { buf: await sharp(Buffer.from(svg)).composite(logoPath ? [{ input: await logoBadge(logoPath, b), left: Math.round((w - b) / 2), top: 0 }] : []).png().toBuffer(), w, h };
}

// Plantilla `producto` (respaldo): estampa la marca chica arriba a la derecha de un video YA terminado (una pasada de FFmpeg; el audio
// se copia). → true si quedó estampada. Si algo falla, el video se queda como estaba.
export async function stampBrand(videoPath, negocio, workDir) {
  try {
    const m = await brandMark(negocio).catch(() => (negocio?.nombre ? brandMark({ nombre: negocio.nombre }) : null));
    if (!m) return false;
    await mkdir(workDir, { recursive: true });
    const mark = path.join(workDir, 'marca.png'), tmp = videoPath.replace(/\.mp4$/, '.marca.mp4');
    await sharp(m.buf).toFile(mark);
    await run(['-i', videoPath, '-i', mark, '-filter_complex', `[0:v][1:v]overlay=W-w-36:${Math.round(98 - m.h / 2)},format=yuv420p[v]`, '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', tmp]);
    await rename(tmp, videoPath);
    return true;
  } catch (e) { if (e?.name === 'AbortError' || e?.code === 'CANCELADO') throw e; return false; }
}

// Textos que el comprador VE en el video de estas plantillas (para revisar cifras contra lo dibujado).
export function ugcTexts({ script, title, price, call, sub }) {
  return [script, title, price, call, sub, AI_LABEL].map((t) => T.clean(t || '', 800)).filter(Boolean);
}

// ---------- Variantes de montaje ----------
// Para que no todos los anuncios con personaje se vean iguales, el montaje tiene variantes que cambian a simple vista:
//   tarjeta    foto en tarjeta inclinada arriba al centro + pastilla de precio; subtítulos en caja oscura; marca chica en la esquina
//              todo el clip; cierre con la tarjeta, la marca y el título sobre el último cuadro desenfocado.
//   dividida   pantalla dividida: persona arriba y, abajo, una franja fija con la foto real, el título y el precio; subtítulos sin caja
//              (letra con contorno y una palabra en color); la marca SOLO en el cierre; cierre con la foto a todo lo ancho, degradado y botón.
//   momento    persona a pantalla completa, limpia; subtítulos ARRIBA con la palabra que se va diciendo en color; la marca como firma
//              breve al inicio (1.6 s) y en el cierre; la foto entra grande abajo cuando se nombra el producto y se va; el precio
//              entra grande cuando se dice; cierre sobre un fondo de color liso.
// Sin foto (presentador) son las mismas tres, sin tarjeta ni foto. La foto del vendedor nunca se redibuja: solo se reduce o encaja.
export const VARIANTS = ['tarjeta', 'dividida', 'momento'];
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// Elección determinista: la misma semilla da siempre la misma variante (FNV-1a).
export function pickVariant(seed) {
  let h = 2166136261;
  for (const ch of String(seed ?? '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return VARIANTS[(h >>> 0) % VARIANTS.length];
}
// Semilla del trabajo: nombre del negocio + contenido de la foto. Ninguno de los dos cambia con «Cambiar algo» (que sí reescribe el
// guion y puede retocar el título), así que el re-render conserva la variante. Sin nombre ni foto: el título; sin título: el guion.
export async function variantSeed({ negocio = null, photoPath = null, title = '', script = '' } = {}) {
  const nombre = norm(negocio?.nombre);
  let foto = '';
  if (photoPath) try { foto = createHash('sha1').update(await readFile(photoPath)).digest('hex').slice(0, 16); } catch { /* foto ilegible: sin esa parte */ }
  return nombre || foto ? `${nombre}|${foto}` : norm(title) || norm(script);
}

// Texto en hasta `maxLines` renglones: primero se reduce la letra; si ni así cabe, se corta con puntos suspensivos. → { size, lines } o null.
function fitDots(text, { weight, maxW, maxLines, max, min }) {
  const t = T.clean(text, weight);
  if (!t) return null;
  for (let size = max; size >= min; size -= 2) { const lines = T.wrap(t, size, weight, maxW, maxLines); if (lines) return { size, lines }; }
  const dots = T.clean('…', weight) || '...', words = t.split(' ');
  while (words.length > 1) {
    words.pop();
    const lines = T.wrap(words.join(' ').replace(/[.,;:]+$/, '') + dots, min, weight, maxW, maxLines);
    if (lines) return { size: min, lines };
  }
  const o = oneLine(t, { weight, maxW, max: min, min });
  return { size: o.size, lines: [o.text] };
}
// Letra blanca con contorno negro (sin caja); las palabras de `hi` (índices) van en `color`. Franja de W×h (no cuadro completo).
function outlineText(text, { hi = [], color, maxW = 960, max = 84, min = 50, maxLines = 2, base = '#ffffff' }) {
  const f = fitDots(text, { weight: 900, maxW, maxLines, max, min });
  const lh = 1.12, pad = 26, h = Math.ceil(f.lines.length * f.size * lh + 2 * pad);
  let back = '', front = '', wi = 0;
  f.lines.forEach((line, li) => {
    const y = pad + f.size * 0.84 + li * f.size * lh, x0 = (W - T.width(line, f.size, 900)) / 2, ws = line.split(' ');
    ws.forEach((w, k) => {
      const x = x0 + (k ? T.width(ws.slice(0, k).join(' ') + ' ', f.size, 900) : 0);
      back += T.paths([w], { size: f.size, weight: 900, x, y, anchor: 'start', fill: '#000000' });
      front += T.paths([w], { size: f.size, weight: 900, x, y, anchor: 'start', fill: hi.includes(wi) ? color : base });
      wi++;
    });
  });
  const sw = Math.round(f.size * 0.15);
  return { h, words: wi, svg: svgWrap(`<g stroke="#000000" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round" stroke-opacity="0.92">${back}</g>${front}`, W, h) };
}
const bare = (w) => w.replace(/[^\p{L}\p{N}]/gu, '');
// Palabra a destacar en un grupo de subtítulos: la cifra si la hay; si no, la palabra más larga.
function keyWord(words) {
  const n = words.findIndex((w) => /\d/.test(w));
  if (n >= 0) return n;
  let best = 0;
  words.forEach((w, i) => { if (bare(w).length > bare(words[best]).length) best = i; });
  return best;
}
// Cuándo se nombra el producto / se dice el precio, según los grupos de subtítulos (tiempos estimados). → segundos o null.
function mentionTime(groups, text) {
  const keys = norm(text).split(/[^a-z0-9]+/).filter((w) => w.length >= 4).map((w) => w.slice(0, 5));
  const g = groups.find((x) => norm(x.text).split(/[^a-z0-9]+/).some((w) => keys.some((k) => w.startsWith(k))));
  return g ? g.from : null;
}
function priceTime(groups, price) {
  const nums = (String(price).match(/\d[\d.,]*/g) || []).map((n) => n.replace(/[.,]/g, '')).filter(Boolean);
  const g = nums.length ? groups.find((x) => (x.text.match(/\d[\d.,]*/g) || []).some((n) => n.replace(/[.,]/g, '') === nums[0])) : null;
  return g ? g.from : null;
}

// ---------- Render ----------
//   clipPath   clip del personaje (con audio). photoPath: foto real del vendedor (plantilla ugc) o nada (presentador).
//   script     guion verificado (subtítulos). title/price/call/sub: textos ya verificados del plan para la tarjeta y el cierre.
//   faceTop    0..1: dónde empieza la cabeza del personaje (lo midió el revisor del casting); nada se dibuja encima de la cara.
//   negocio    { nombre?, logoPath? } opcional. Dónde sale la marca depende de la variante (esquina / solo cierre / firma al inicio);
//              en el cierre sale siempre. Si el logo no se puede abrir, el video sale sin logo (no falla).
//   held       el personaje ya sostiene el artículo (verificado): sin tarjeta ni franja; en vez de subtítulos corridos van `chips`
//              (datos cortos ya verificados) y el precio, uno a la vez, abajo. La foto real sale grande en el cierre.
//   variant    'tarjeta' | 'dividida' | 'momento' (pruebas; también PEV_UGC_VARIANT). Si no viene, se elige con `variantSeed`.
export async function renderUgc({ clipPath, photoPath, script, title = '', price = '', call = '', sub = '', chips = [], held = false, accent, faceTop = 0.3, negocio = null, variant = null, workDir, outPath, closeDur = 2.6 }) {
  const t0 = Date.now();
  await mkdir(workDir, { recursive: true });
  const V = VARIANTS.includes(variant) ? variant : VARIANTS.includes(process.env.PEV_UGC_VARIANT) ? process.env.PEV_UGC_VARIANT : pickVariant(await variantSeed({ negocio, photoPath, title, script }));
  const info = await probe(clipPath);
  const D = info.duration || 8;
  const color = vivid(accent);
  const win = await speechWindow(clipPath, D);
  const data = held ? [chips[0], price, ...chips.slice(1)].map((t) => T.clean(t || '', 800)).filter(Boolean) : [];
  const groups = data.length ? [] : subtitleGroups(script, win);
  const P = (name) => path.join(workDir, name);
  const blank = () => sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  const overlays = []; // { file, x, y, from, to?, anim, dy? }
  const conFoto = !!photoPath && !held;
  faceTop = Math.max(0.05, Math.min(0.6, +faceTop || 0.3));

  // Encuadre. `shift` > 0 baja el clip (hace falta aire sobre la cabeza: tarjeta o subtítulos arriba); < 0 lo sube (pantalla dividida:
  // la cara queda en la parte de arriba y la franja tapa lo que se descubre abajo). `chinY`: dónde acaba la cara, aprox. (cabeza ≈ 26 % del alto).
  const panelTop = conFoto ? 1240 : 1380;
  let shift = 0;
  if (!held) {
    if ((V === 'tarjeta' && conFoto) || V === 'momento') shift = 2 * Math.round(Math.max(0, Math.min(0.24, 0.33 - faceTop)) * H / 2);
    else if (V === 'dividida') shift = -2 * Math.round(Math.max(0, Math.min((faceTop + 0.29) * H - (panelTop - 300), H - panelTop, faceTop * H - 300)) / 2);
  }
  const headY = faceTop * H + shift, chinY = (faceTop + (V === 'dividida' ? 0.29 : 0.26)) * H + shift; // en pantalla dividida se deja más margen: los subtítulos van pegados a la barbilla

  // Etiqueta de honestidad: fija todo el clip.
  {
    const size = 30, t = T.clean(AI_LABEL, 600), tw = T.width(t, size, 600);
    await png(svgWrap(`<rect x="36" y="72" width="${tw + 36}" height="${size + 22}" rx="${(size + 22) / 2}" fill="#000" fill-opacity="0.42"/>` + T.paths([t], { size, weight: 600, x: 54, y: 72 + 11 + size * 0.8, anchor: 'start', fill: '#ffffff' })), P('u_ia.png'));
  }
  // Marca del negocio. Un logo ilegible se descarta (queda solo el nombre; sin nombre, nada).
  let marca = negocio && (negocio.nombre || negocio.logoPath) ? { nombre: negocio.nombre || '', logoPath: negocio.logoPath || null } : null;
  if (marca?.logoPath) try { await logoBadge(marca.logoPath, 56); } catch { marca = marca.nombre ? { ...marca, logoPath: null } : null; }
  if (marca && !T.clean(marca.nombre, 700) && !marca.logoPath) marca = null;
  let firma = false; // firma breve al inicio (variante momento)
  if (marca && V === 'tarjeta') { // esquina superior derecha, todo el clip (misma franja que la etiqueta de IA)
    const m = await brandMark(marca);
    await sharp(m.buf).toFile(P('u_marca.png'));
    overlays.push({ file: P('u_marca.png'), x: W - 36 - m.w, y: Math.round(98 - m.h / 2), from: 0 });
  } else if (marca && V === 'momento') { // firma: logo + nombre sobre una placa oscura, abajo, 1.6 s
    const bm = await brandBlock(marca, { fila: true, maxW: 760 });
    const w = bm.w + 76, h = bm.h + 48, cy = Math.round(Math.max(1420, Math.min(1600, chinY + 170)));
    const back = Buffer.from(svgWrap(`<rect width="${w}" height="${h}" rx="${Math.min(44, h / 2)}" fill="#000" fill-opacity="0.6"/>`, w, h));
    await sharp(back).composite([{ input: bm.buf, left: 38, top: 24 }]).png().toFile(P('u_firma.png'));
    overlays.push({ file: P('u_firma.png'), x: Math.round((W - w) / 2), y: Math.round(cy - h / 2), from: 0.2, to: 1.8, anim: 'chip' });
    firma = true;
  }

  // ----- Foto real, precio y subtítulos, según la variante -----
  let card = null, subAt = null, posterAt = Math.min(3.2, D * 0.4);
  if (V === 'tarjeta') {
    // Tarjeta con la foto real, sobre la cabeza del personaje (nunca encima de la cara).
    if (conFoto) {
      const need = 0.33; // la cabeza debe empezar al 33 % del alto o más abajo para que quepa la tarjeta
      const top = 150, limit = Math.round(Math.max(need, Math.min(0.42, faceTop)) * H) - 10;
      const maxH = Math.max(340, limit - top), maxW = 640;
      const c = await photoCard(photoPath, { maxW, maxH, tilt: -2.5 });
      await sharp(c.buf).toFile(P('u_foto.png'));
      const x = Math.round((W - c.w) / 2), y = Math.round(top - 36 + (maxH + 72 - c.h) / 2);
      card = { x, y, w: c.w, h: c.h };
      overlays.push({ file: P('u_foto.png'), x, y, from: 1.5, anim: 'drop' });
      if (price) {
        const p = pillSvg({ text: price, cx: W / 2 + Math.min(150, c.w * 0.22), cy: y + c.h - 62, color, size: 70, maxW: 620 });
        await png(svgWrap(`<g transform="rotate(-2.5 ${W / 2} ${y + c.h - 62})">${p.svg}</g>`), P('u_precio.png'));
        overlays.push({ file: P('u_precio.png'), x: 0, y: 0, from: 2.3, anim: 'rise' });
      }
    }
    // Subtítulos en caja oscura; si la cara llega muy abajo (personaje sentado, encuadre bajo), bajan para no tapar la boca.
    const cy = Math.round(Math.max(1420, Math.min(1540, chinY + 150)));
    subAt = cy;
    for (let i = 0; i < groups.length; i++) {
      await png(svgWrap(subtitleSvg(groups[i].text, cy)), P(`u_sub${i}.png`));
      overlays.push({ file: P(`u_sub${i}.png`), x: 0, y: 0, from: groups[i].from, to: groups[i].to });
    }
  } else if (V === 'dividida') {
    if (!held) {
      // Franja fija abajo (pantalla dividida): foto real entera a la izquierda (o nada, sin foto), título y precio a la derecha.
      const ph = H - panelTop;
      let inner = `<rect width="${W}" height="${ph}" fill="#101012"/><rect width="${W}" height="8" fill="${color}"/>`;
      const layers = [];
      let x0 = 70, colW = 940, yMid = Math.round(ph / 2) - 40;
      if (conFoto) {
        const c = await photoCard(photoPath, { maxW: 450, maxH: 570, border: 10, radius: 26 });
        const left = 14, top = Math.round(Math.max(10, (ph - c.h) / 2 - 14));
        layers.push({ input: c.buf, left, top });
        card = { x: left, y: panelTop + top, w: c.w, h: c.h };
        x0 = left + c.w + 2; colW = W - 44 - x0; yMid = Math.round(top + c.h / 2);
      }
      const pr = T.clean(price, 900);
      const tt = fitDots(title, { weight: 900, maxW: colW, maxLines: conFoto ? (pr ? 3 : 4) : 2, max: conFoto ? (pr ? 68 : 88) : 104, min: conFoto ? 40 : 52 });
      const pp = pr ? pillSvg({ text: pr, cx: 0, cy: 0, color, size: conFoto ? 84 : 92, maxW: colW - 64, padX: 32, padY: 20 }) : null;
      const th = tt ? tt.lines.length * tt.size * 1.08 : 0, gap = tt && pp ? 30 : 0, bar = conFoto && pp ? 0 : 44;
      let y = Math.round(yMid - (bar + th + gap + (pp ? pp.h : 0)) / 2);
      if (bar && tt) { inner += `<rect x="${x0}" y="${y}" width="120" height="12" rx="6" fill="${color}"/>`; y += bar; }
      if (tt) { inner += T.paths(tt.lines, { size: tt.size, weight: 900, x: x0, y: y + tt.size * 0.8, anchor: 'start', fill: '#ffffff', lineHeight: 1.08 }); y += th + gap; }
      await sharp(Buffer.from(svgWrap(inner, W, ph))).composite(layers).png({ compressionLevel: 2 }).toFile(P('u_franja.png'));
      overlays.push({ file: P('u_franja.png'), x: 0, y: panelTop, from: 0 });
      if (pp) { // el precio entra un poco después, en su lugar de la franja (sin precio no se reserva hueco: el título queda centrado)
        const p2 = pillSvg({ text: pr, cx: x0 + pp.w / 2, cy: panelTop + y + pp.h / 2, color, size: conFoto ? 84 : 92, maxW: colW - 64, padX: 32, padY: 20 });
        await png(svgWrap(p2.svg), P('u_precio.png'));
        overlays.push({ file: P('u_precio.png'), x: 0, y: 0, from: 0.9, anim: 'rise' });
      }
    }
    // Subtítulos sin caja, con una palabra en color, entre la cara y la franja.
    const cy = held ? 1420 : Math.round(Math.max(chinY + 110, panelTop - 128));
    subAt = Math.min(cy, panelTop - 110);
    for (let i = 0; i < groups.length; i++) {
      const ws = T.clean(groups[i].text, 900).split(' ');
      const o = outlineText(groups[i].text, { hi: [keyWord(ws)], color, max: 78 });
      await png(o.svg, P(`u_sub${i}.png`));
      overlays.push({ file: P(`u_sub${i}.png`), x: 0, y: Math.round(Math.min(subAt - o.h / 2, panelTop - o.h - 4)), from: groups[i].from, to: groups[i].to });
    }
  } else { // momento
    const lowTop = Math.round(Math.max(1160, chinY + 70));
    const tN = mentionTime(groups, title), tP = price ? priceTime(groups, price) ?? +(win.from + 0.6 * (win.to - win.from)).toFixed(2) : null;
    let pa = Math.max(tN ?? 1.5, firma ? 1.95 : 0.6), pb = Math.min(pa + 3.4, D - 0.3), qa = null;
    if (!conFoto) pb = 0;
    if (T.clean(price, 900) && !held) {
      qa = conFoto && tP < pa + 1.8 ? pb + 0.1 : Math.max(tP, firma ? 1.95 : 0.4);
      qa = Math.min(qa, D - 1.6);
      if (conFoto) { pb = Math.min(pb, qa - 0.1); pa = Math.min(pa, Math.max(firma ? 1.95 : 0.6, pb - 2.2)); }
    }
    if (conFoto && pb - pa >= 1) {
      // La foto real entra grande, abajo de la cara, cuando se nombra el producto; unos segundos después se va.
      const maxH = Math.max(520, 1850 - lowTop);
      const c = await photoCard(photoPath, { maxW: 860, maxH, border: 16, radius: 40, tilt: 2 });
      await sharp(c.buf).toFile(P('u_foto.png'));
      const x = Math.round((W - c.w) / 2), y = Math.round(lowTop - 36 + (maxH + 72 - c.h) / 2);
      card = { x, y, w: c.w, h: c.h, from: +pa.toFixed(2), to: +pb.toFixed(2) };
      overlays.push({ file: P('u_foto.png'), x, y, from: pa, to: pb, anim: 'chip', dy: 90 });
      posterAt = Math.min(D - 0.3, pa + 0.9);
    }
    if (qa != null) { // el precio entra grande cuando se dice (después de la foto), y se queda hasta el cierre
      const o = outlineText(price, { color, base: color, max: 190, min: 64, maxLines: 1, maxW: 960 });
      await png(o.svg, P('u_precio.png'));
      const cy = Math.round(Math.max(1450, Math.min(1580, chinY + 280)));
      overlays.push({ file: P('u_precio.png'), x: 0, y: Math.round(cy - o.h / 2), from: qa, to: D + XF, anim: 'chip', dy: 60 });
    }
    // Subtítulos arriba (sobre la cabeza), sin caja; la palabra que se va diciendo cambia de color.
    const cy = held ? 1420 : Math.round(Math.max(300, headY - 230));
    subAt = cy;
    for (let i = 0; i < groups.length; i++) {
      const ws = T.clean(groups[i].text, 900).split(' ').filter(Boolean);
      const wt = ws.map((w) => bare(w).length + 1 + (/[.?!…]$/.test(w) ? 3 : /[,;:]$/.test(w) ? 1.5 : 0)), sum = wt.reduce((a, b) => a + b, 0);
      let t = groups[i].from;
      for (let k = 0; k < ws.length; k++) {
        const a = t, b = k === ws.length - 1 ? groups[i].to : t + (groups[i].to - groups[i].from) * wt[k] / sum;
        t = b;
        const o = outlineText(groups[i].text, { hi: [k], color, max: 84 });
        await png(o.svg, P(`u_sub${i}_${k}.png`));
        overlays.push({ file: P(`u_sub${i}_${k}.png`), x: 0, y: Math.round(Math.max(140, cy - o.h / 2)), from: a, to: b });
      }
    }
  }
  // Datos cortos (artículo en manos del personaje): uno a la vez, con entrada y salida suaves, sobre un degradado discreto.
  if (data.length) {
    await png(svgWrap(`<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="1180" x2="0" y2="${H}"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/></linearGradient></defs><rect y="1180" width="${W}" height="${H - 1180}" fill="url(#g)"/>`), P('u_velo.png'));
    overlays.unshift({ file: P('u_velo.png'), x: 0, y: 0, from: 0 });
    const t1 = firma ? 1.9 : 0.9, t2 = Math.max(t1 + 2, D - 0.3), slot = (t2 - t1) / data.length;
    for (let i = 0; i < data.length; i++) {
      const isPrice = !!price && data[i] === T.clean(price, 800);
      const f = T.fit(data[i], { weight: isPrice ? 900 : 700, maxW: 900, maxLines: 2, max: isPrice ? 150 : 82, min: 48 });
      const lh = 1.12, hh = f.lines.length * f.size * lh, y0 = 1500 - hh / 2;
      const shadow = `<defs><filter id="sh" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur in="SourceAlpha" stdDeviation="6"/><feOffset dy="3"/><feComponentTransfer><feFuncA type="linear" slope="0.6"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
      await png(svgWrap(`${shadow}<g filter="url(#sh)"><rect x="${W / 2 - 44}" y="${y0 - 34}" width="88" height="8" rx="4" fill="${color}"/>${T.paths(f.lines, { size: f.size, weight: isPrice ? 900 : 700, x: W / 2, y: y0 + f.size * 0.82, fill: '#ffffff', lineHeight: lh })}</g>`), P(`u_dato${i}.png`));
      overlays.push({ file: P(`u_dato${i}.png`), x: 0, y: 0, from: t1 + i * slot, to: t1 + (i + 1) * slot - 0.15, anim: 'chip' });
    }
  }
  // La etiqueta de IA va al final: siempre encima de todo lo demás.
  overlays.push({ file: P('u_ia.png'), x: 0, y: 0, from: 0 });

  // ----- Cierre -----
  const closeLayers = []; // { file, at }
  const lastFrame = P('u_ultimo.jpg');
  await run(['-sseof', '-0.2', '-i', clipPath, '-frames:v', '1', '-update', '1', '-q:v', '2', lastFrame]);
  const blurBg = () => sharp(lastFrame).resize(W, H, { fit: 'cover' }).blur(26).modulate({ brightness: 0.42, saturation: 0.85 }).png({ compressionLevel: 2 }).toFile(P('u_cierre_bg.png'));
  const putBrand = async (bm, left, top) => {
    await blank().composite([{ input: bm.buf, left: Math.round(left), top: Math.round(top) }]).png({ compressionLevel: 2 }).toFile(P('u_c_marca.png'));
    closeLayers.push({ file: P('u_c_marca.png'), at: 0.12 });
  };
  // Título + precio + botón + línea chica, apilados desde `y`. → { a: título, b: lo demás, y: dónde acaba }.
  const closeText = ({ y, anchor = 'middle', x = W / 2, ink = '#ffffff', priceFill = color, btnColor = '#ffffff', maxW = 940, titleMax = 92, titleLines = 2, priceMax = 150 }) => {
    let a = '', b = '';
    const tt = fitDots(title, { weight: 900, maxW, maxLines: titleLines, max: titleMax, min: 50 });
    if (tt) { a = T.paths(tt.lines, { size: tt.size, weight: 900, x, y: y + tt.size * 0.82, anchor, fill: ink, lineHeight: 1.06 }); y += tt.lines.length * tt.size * 1.06 + 30; }
    const pr = T.clean(price, 900);
    if (pr) { const o = oneLine(pr, { weight: 900, maxW, max: priceMax, min: 56 }); b += T.paths([o.text], { size: o.size, weight: 900, x, y: y + o.size * 0.8, anchor, fill: priceFill }); y += o.size + 44; }
    const opts = { text: T.clean(call, 800) || 'Manda mensaje', color: btnColor, size: 62, maxW: maxW - 130, weight: 800, padX: 60, padY: 32 };
    const m = pillSvg({ ...opts, cx: 0, cy: 0 });
    b += pillSvg({ ...opts, cx: anchor === 'middle' ? x : x + m.w / 2, cy: y + m.h / 2 }).svg; y += m.h + 34;
    const sb = fitDots(sub, { weight: 600, maxW, maxLines: 2, max: 44, min: 34 });
    if (sb) { b += T.paths(sb.lines, { size: sb.size, weight: 600, x, y: y + sb.size * 0.9, anchor, fill: ink, lineHeight: 1.22 }); y += sb.lines.length * sb.size * 1.22 + 10; }
    return { a, b, y };
  };
  const putText = async (t) => {
    await png(svgWrap(t.a), P('u_c_titulo.png')); closeLayers.push({ file: P('u_c_titulo.png'), at: 0.2 });
    await png(svgWrap(t.b), P('u_c_texto.png')); closeLayers.push({ file: P('u_c_texto.png'), at: 0.45 });
  };
  if (V === 'tarjeta') {
    // Último cuadro desenfocado y oscurecido + tarjeta con la foto (o logo arriba, sin foto) + marca + título + precio + botón.
    await blurBg();
    let y;
    const bm = marca ? await brandBlock(marca, { fila: !!photoPath }) : null;
    if (photoPath) {
      const c = await photoCard(photoPath, { maxW: 900, maxH: bm ? 700 : 860, border: 18, radius: 44 });
      const cy = bm ? 520 : 600, top = Math.max(110, Math.round(cy - c.h / 2));
      await blank().composite([{ input: c.buf, left: Math.round((W - c.w) / 2), top }]).png({ compressionLevel: 2 }).toFile(P('u_c_foto.png'));
      closeLayers.push({ file: P('u_c_foto.png'), at: 0.05 });
      y = top + c.h + 70;
      if (bm) { await putBrand(bm, (W - bm.w) / 2, top + c.h + 24); y = top + c.h + 24 + bm.h + 74; }
    } else {
      // Sin foto: el bloque (nombre + precio + botón) se centra en la zona segura.
      const tl = T.fit(T.clean(title, 900) || ' ', { weight: 900, maxW: 940, maxLines: 3, max: 128, min: 54 });
      const hh = tl.lines.length * tl.size * 1.06 + 70 + (T.clean(price, 900) ? 200 : 0) + 190;
      y = Math.max(360, Math.round(900 - hh / 2));
      if (bm) { const top = Math.max(150, Math.round(900 - (hh + bm.h + 60) / 2) - 150); await putBrand(bm, (W - bm.w) / 2, top); y = top + bm.h + 60 + 150; }
    }
    let svg = '';
    const tt = T.clean(title, 900);
    if (tt) {
      const f = fitDots(tt, { weight: 900, maxW: 940, maxLines: photoPath ? 2 : 3, max: photoPath ? 92 : 128, min: 54 });
      if (!photoPath) svg += `<rect x="${W / 2 - 70}" y="${y - 150}" width="140" height="14" rx="7" fill="${color}"/>`;
      svg += T.paths(f.lines, { size: f.size, weight: 900, x: W / 2, y: y + f.size * 0.5, fill: '#ffffff', lineHeight: 1.06 });
      y += f.lines.length * f.size * 1.06 + (photoPath ? 30 : 70);
    }
    await png(svgWrap(svg), P('u_c_titulo.png')); closeLayers.push({ file: P('u_c_titulo.png'), at: 0.2 });
    svg = '';
    const pr = T.clean(price, 900);
    if (pr) {
      const f = oneLine(pr, { weight: 900, maxW: 940, max: photoPath ? 150 : 190, min: 60 });
      svg += T.paths([f.text], { size: f.size, weight: 900, x: W / 2, y: y + f.size * 0.78, fill: color });
      y += f.size + 46;
    }
    const cl = T.clean(call, 800) || 'Manda mensaje';
    const pill = pillSvg({ text: cl, cx: W / 2, cy: y + 62, color: '#ffffff', size: 62, maxW: 820, weight: 800, padX: 60, padY: 32 });
    svg += pill.svg; y += 62 + pill.h / 2 + 64;
    const sb = T.clean(sub, 600);
    if (sb && y < 1790) { const g = fitDots(sb, { weight: 600, maxW: 900, maxLines: 2, max: 46, min: 34 }); svg += T.paths(g.lines, { size: g.size, weight: 600, x: W / 2, y, fill: '#ffffff', lineHeight: 1.22 }); }
    await png(svgWrap(svg), P('u_c_texto.png')); closeLayers.push({ file: P('u_c_texto.png'), at: 0.45 });
  } else if (V === 'dividida') {
    if (photoPath) {
      // La foto real a todo lo ancho (entera: solo se reduce), sobre una copia desenfocada de sí misma; degradado abajo y textos.
      const bm = marca ? await brandBlock(marca, { fila: true, maxW: 900 }) : null;
      const bh = bm ? bm.h + 34 : 0, total = closeText({ y: 0 }).y + bh, y0 = Math.round(1790 - total);
      const ph = await sharp(photoPath).rotate().resize(W, Math.max(700, y0 + 60), { fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
      const top = Math.max(0, Math.round((y0 - 40 - ph.info.height) / 2)), g0 = y0 - 240;
      const back = await sharp(photoPath).rotate().resize(W, H, { fit: 'cover' }).blur(30).modulate({ brightness: 0.5, saturation: 0.9 }).png().toBuffer();
      const grad = Buffer.from(svgWrap(`<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="${g0}" x2="0" y2="${y0 + 60}"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.9"/></linearGradient></defs><rect y="${g0}" width="${W}" height="${y0 + 60 - g0}" fill="url(#g)"/><rect y="${y0 + 60}" width="${W}" height="${H - y0 - 60}" fill="#000" fill-opacity="0.9"/>`));
      await sharp(back).composite([{ input: ph.data, left: Math.round((W - ph.info.width) / 2), top }, { input: grad, left: 0, top: 0 }]).png({ compressionLevel: 2 }).toFile(P('u_cierre_bg.png'));
      if (bm) await putBrand(bm, (W - bm.w) / 2, y0);
      await putText(closeText({ y: y0 + bh }));
    } else {
      // Sin foto: todo alineado a la izquierda sobre el último cuadro desenfocado, con una barra de color.
      await blurBg();
      const x = 84, bm = marca ? await brandBlock(marca, { fila: true, maxW: 900 }) : null;
      const opts = { anchor: 'start', x, maxW: 900, titleMax: 128, titleLines: 3, priceMax: 120 };
      const bh = bm ? bm.h + 70 : 0, total = closeText({ y: 0, ...opts }).y + bh + 60, y0 = Math.max(240, Math.round(900 - total / 2));
      if (bm) await putBrand(bm, x, y0);
      const t = closeText({ y: y0 + bh + 60, ...opts });
      t.a = `<rect x="${x}" y="${y0 + bh}" width="150" height="14" rx="7" fill="${color}"/>` + t.a;
      await putText(t);
    }
  } else { // momento: fondo de color liso, foto en tarjeta inclinada, letra del color que contraste
    const ink = onColor(color), btn = ink === '#ffffff' ? '#ffffff' : '#111111';
    await sharp({ create: { width: W, height: H, channels: 3, background: color } }).png({ compressionLevel: 2 }).toFile(P('u_cierre_bg.png'));
    const opts = { ink, priceFill: ink, btnColor: btn, titleMax: photoPath ? 92 : 124, titleLines: photoPath ? 2 : 3, priceMax: photoPath ? 150 : 170 };
    if (photoPath) {
      const bm = marca ? await brandBlock(marca, { fila: true, maxW: 880, fill: ink }) : null;
      const bh = bm ? bm.h + 40 : 0, th = closeText({ y: 0, ...opts }).y;
      const c = await photoCard(photoPath, { maxW: 820, maxH: Math.max(420, 1560 - th - bh), border: 18, radius: 44, tilt: 3 });
      const total = c.h - 30 + bh + th, top = Math.max(60, Math.round((H - 100 - total) / 2));
      await blank().composite([{ input: c.buf, left: Math.round((W - c.w) / 2), top }]).png({ compressionLevel: 2 }).toFile(P('u_c_foto.png'));
      closeLayers.push({ file: P('u_c_foto.png'), at: 0.05 });
      if (bm) await putBrand(bm, (W - bm.w) / 2, top + c.h - 30);
      await putText(closeText({ y: top + c.h - 30 + bh, ...opts }));
    } else {
      const bm = marca ? await brandBlock(marca, { fila: false, maxW: 900, fill: ink }) : null;
      const bh = bm ? bm.h + 80 : 0, total = closeText({ y: 0, ...opts }).y + bh, y0 = Math.max(200, Math.round(900 - total / 2));
      if (bm) await putBrand(bm, (W - bm.w) / 2, y0);
      await putText(closeText({ y: y0 + bh, ...opts }));
    }
  }

  // Un solo FFmpeg: clip + capas → cierre → fundido; audio del clip (o silencio si el clip no trae).
  const inputs = ['-i', clipPath];
  let n = 1;
  const still = (k) => `[${k}:v]loop=loop=-1:size=1:start=0,setpts=N/(${FPS}*TB),format=rgba`;
  const base = `[0:v]fps=${FPS},scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},setsar=1,tpad=stop_mode=clone:stop_duration=${XF},format=yuv420p`;
  // Sin aire sobre la cabeza, el clip baja `shift` px: la tarjeta no tapa la cara. El hueco de arriba se llena estirando el borde
  // superior del propio clip (el mismo techo o pared, sin oscurecer): antes era una copia oscura y borrosa que se veía como franja.
  // En pantalla dividida el clip SUBE (shift < 0): lo que se descubre abajo lo tapa la franja.
  let fg = shift > 0 ? `${base},split[ma][mb];[mb]crop=${W}:24:0:0,scale=${W / 4}:${H / 4},boxblur=6:2,scale=${W}:${H},setsar=1[mbg];[mbg][ma]overlay=0:${shift}[m0];`
    : shift < 0 ? `${base},crop=${W}:${H + shift}:0:${-shift},pad=${W}:${H}:0:0:black[m0];` : `${base}[m0];`;
  overlays.forEach((o, k) => {
    inputs.push('-i', o.file);
    const a = o.from.toFixed(2);
    if (o.anim === 'chip') fg += `${still(n)},fade=t=in:st=${a}:d=0.3:alpha=1,fade=t=out:st=${(o.to - 0.3).toFixed(2)}:d=0.3:alpha=1[o${k}];[m${k}][o${k}]overlay=x=${o.x}:y='${o.y}+${o.dy || 18}*pow(1-clip((t-${a})/0.4,0,1),3)':eval=frame[m${k + 1}];`;
    else if (o.to != null) fg += // [from, to): con «between» dos subtítulos seguidos se encimaban un cuadro
      `${still(n)}[o${k}];[m${k}][o${k}]overlay=${o.x}:${o.y}:enable='gte(t,${a})*lt(t,${o.to.toFixed(2)})'[m${k + 1}];`;
    else if (o.anim) {
      const dy = o.anim === 'drop' ? -70 : 40;
      fg += `${still(n)},fade=t=in:st=${a}:d=0.25:alpha=1[o${k}];[m${k}][o${k}]overlay=x=${o.x}:y='${o.y}+(${dy})*pow(1-clip((t-${a})/0.45,0,1),3)':eval=frame[m${k + 1}];`;
    } else fg += `${still(n)}[o${k}];[m${k}][o${k}]overlay=${o.x}:${o.y}[m${k + 1}];`;
    n++;
  });
  fg += `[m${overlays.length}]trim=duration=${(D + XF).toFixed(3)},setpts=PTS-STARTPTS,fps=${FPS},settb=1/${FPS}[main];`;
  inputs.push('-i', P('u_cierre_bg.png'));
  const Z = `(1.04-0.04*(on/${(FPS * closeDur).toFixed(1)}))`;
  const sx = (X) => `'(${X}-${W / 2})/${Z}+${W / 2}'`, sy = (Y) => `'(${Y}-${H / 2})/${Z}+${H / 2}'`;
  fg += `[${n}:v]loop=loop=-1:size=1:start=0,setpts=N/(${FPS}*TB),format=yuv444p,perspective=x0=${sx(0)}:y0=${sy(0)}:x1=${sx('W')}:y1=${sy(0)}:x2=${sx(0)}:y2=${sy('H')}:x3=${sx('W')}:y3=${sy('H')}:interpolation=cubic:sense=source:eval=frame,format=yuv420p[c0];`;
  n++;
  closeLayers.forEach((l, k) => {
    inputs.push('-i', l.file);
    const at = (l.at + XF * 0.6).toFixed(2);
    fg += `${still(n)},fade=t=in:st=${at}:d=0.3:alpha=1[cl${k}];[c${k}][cl${k}]overlay=x=0:y='30*pow(1-clip((t-${at})/0.4,0,1),3)':eval=frame[c${k + 1}];`;
    n++;
  });
  const total = D + closeDur;
  fg += `[c${closeLayers.length}]trim=duration=${closeDur.toFixed(3)},setpts=PTS-STARTPTS,setsar=1,fps=${FPS},settb=1/${FPS}[close];[main][close]xfade=transition=fade:duration=${XF}:offset=${D.toFixed(3)},format=yuv420p,setsar=1[v];`;
  // Audio: el del clip, tal cual. Filtro OPCIONAL (PEV_UGC_AUDIO=limpio, apagado por defecto): pasa-altos 90 Hz + pasa-bajos 9 kHz + compuerta
  // suave (máx. −9 dB entre palabras). Medido el 11-dic en 17 clips guardados: no cambia el cuerpo de la voz (≤0.06 dB) pero le quita
  // 0.4–1.1 dB a las consonantes y, justo en los clips con más ruido de fondo, casi no lo baja (0.6–1.3 dB entre palabras); afftdn sí
  // dañaba la voz (−2 a −3 dB). No quita música que suena DEBAJO de la voz: eso se evita al generar el clip (SOLO_VOZ en src/presenter.mjs).
  if (info.audio) fg += `[0:a]aresample=44100,${AUDIO_CLEAN ? `${AUDIO_CLEAN},` : ''}apad,atrim=0:${total.toFixed(3)}[a]`;
  else { inputs.push('-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100'); fg += `[${n}:a]anull[a]`; }
  await run([...inputs, '-filter_complex', fg, '-map', '[v]', '-map', '[a]', '-t', total.toFixed(3), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', outPath]);
  const poster = outPath.replace(/\.mp4$/, '.jpg');
  await run(['-ss', posterAt.toFixed(2), '-i', outPath, '-frames:v', '1', '-q:v', '3', poster]);
  const dondeMarca = !marca ? null : V === 'tarjeta' ? 'esquina y cierre' : V === 'momento' ? 'firma al inicio y cierre' : 'cierre';
  return { path: outPath, poster, duration: total, width: W, height: H, fps: FPS, audio: info.audio, variant: V, subtitles: groups, subAt, data, held, speech: win, card, shift, ...(marca ? { marca: { nombre: !!marca.nombre, logo: !!marca.logoPath }, marcaEn: dondeMarca } : {}), scenes: [{ type: 'personaje', duration: D }, { type: 'cierre', duration: closeDur }], ms: Date.now() - t0 };
}
