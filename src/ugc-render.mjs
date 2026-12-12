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
import { mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { runProc } from './cancel.mjs';
import * as T from './text.mjs';

const W = 1080, H = 1920, FPS = 24, XF = 0.3;
export const AI_LABEL = 'Personaje creado con IA';
const run = (args) => runProc(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { name: 'ffmpeg' });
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

function subtitleSvg(text) {
  const t = T.clean(text, 900);
  const f = T.fit(t, { weight: 900, maxW: 900, maxLines: 2, max: 84, min: 50 });
  const lh = 1.14, tw = Math.max(...f.lines.map((l) => T.width(l, f.size, 900)));
  const bw = tw + 84, bh = f.lines.length * f.size * lh + 52, cy = 1420;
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
export async function brandBlock({ nombre = '', logoPath = null } = {}, { fila = true, maxW = 900 } = {}) {
  const name = T.clean(nombre, 800);
  if (!name && !logoPath) return null;
  if (fila) {
    const b = logoPath ? 112 : 0, gap = logoPath && name ? 26 : 0, h = logoPath ? b : 76;
    const t = name ? oneLine(name, { weight: 800, maxW: maxW - b - gap, max: 60, min: 30 }) : null;
    const w = Math.ceil(b + gap + (t?.w || 0));
    const svg = svgWrap(t ? T.paths([t.text], { size: t.size, weight: 800, x: b + gap, y: h / 2 + t.size * 0.36, anchor: 'start', fill: '#ffffff' }) : '', w, h);
    return { buf: await sharp(Buffer.from(svg)).composite(logoPath ? [{ input: await logoBadge(logoPath, b), left: 0, top: 0 }] : []).png().toBuffer(), w, h };
  }
  const b = logoPath ? 210 : 0, t = name ? oneLine(name, { weight: 800, maxW, max: 62, min: 32 }) : null;
  const w = Math.ceil(Math.max(b, t?.w || 0)), h = Math.ceil(b + (t ? (b ? 30 : 0) + t.size * 1.15 : 0));
  const svg = svgWrap(t ? T.paths([t.text], { size: t.size, weight: 800, x: w / 2, y: b + (b ? 30 : 0) + t.size * 0.86, fill: '#ffffff' }) : '', w, h);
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

// ---------- Render ----------
//   clipPath   clip del personaje (con audio). photoPath: foto real del vendedor (plantilla ugc) o nada (presentador).
//   script     guion verificado (subtítulos). title/price/call/sub: textos ya verificados del plan para la tarjeta y el cierre.
//   faceTop    0..1: dónde empieza la cabeza del personaje (lo midió el revisor del casting); la tarjeta no la tapa.
//   negocio    { nombre?, logoPath? } opcional: marca chica arriba a la derecha durante el clip y, en el cierre, logo + nombre sobre el título.
//              Si el logo no se puede abrir, el video sale sin logo (no falla).
//   held       el personaje ya sostiene el artículo (verificado): sin tarjeta arriba; en vez de subtítulos corridos van `chips`
//              (datos cortos ya verificados) y el precio, uno a la vez, abajo. La foto real sale grande en el cierre.
export async function renderUgc({ clipPath, photoPath, script, title = '', price = '', call = '', sub = '', chips = [], held = false, accent, faceTop = 0.3, negocio = null, workDir, outPath, closeDur = 2.6 }) {
  const t0 = Date.now();
  await mkdir(workDir, { recursive: true });
  const info = await probe(clipPath);
  const D = info.duration || 8;
  const color = vivid(accent);
  const win = await speechWindow(clipPath, D);
  const data = held ? [chips[0], price, ...chips.slice(1)].map((t) => T.clean(t || '', 800)).filter(Boolean) : [];
  const groups = data.length ? [] : subtitleGroups(script, win);
  const P = (name) => path.join(workDir, name);
  const overlays = []; // { file, x, y, from, to?, anim }

  // Etiqueta de honestidad: fija todo el clip.
  {
    const size = 30, t = T.clean(AI_LABEL, 600), tw = T.width(t, size, 600);
    await png(svgWrap(`<rect x="36" y="72" width="${tw + 36}" height="${size + 22}" rx="${(size + 22) / 2}" fill="#000" fill-opacity="0.42"/>` + T.paths([t], { size, weight: 600, x: 54, y: 72 + 11 + size * 0.8, anchor: 'start', fill: '#ffffff' })), P('u_ia.png'));
    overlays.push({ file: P('u_ia.png'), x: 0, y: 0, from: 0 });
  }
  // Marca del negocio: fija todo el clip, arriba a la derecha (misma franja que la etiqueta de IA; la tarjeta de la foto empieza más abajo).
  let marca = negocio && (negocio.nombre || negocio.logoPath) ? { nombre: negocio.nombre || '', logoPath: negocio.logoPath || null } : null;
  if (marca) {
    let m = null;
    try { m = await brandMark(marca); } catch { marca = { ...marca, logoPath: null }; m = marca.nombre ? await brandMark(marca) : null; } // logo ilegible: solo el nombre
    if (m) { await sharp(m.buf).toFile(P('u_marca.png')); overlays.push({ file: P('u_marca.png'), x: W - 36 - m.w, y: Math.round(98 - m.h / 2), from: 0 }); }
    else marca = null;
  }
  // Tarjeta con la foto real, sobre la cabeza del personaje (nunca encima de la cara).
  let card = null, shift = 0;
  if (photoPath && !held) {
    const need = 0.33; // la cabeza debe empezar al 33 % del alto o más abajo para que quepa la tarjeta
    shift = 2 * Math.round(Math.max(0, Math.min(0.24, need - faceTop)) * H / 2);
    const top = 150, limit = Math.round(Math.max(need, Math.min(0.42, faceTop)) * H) - 10;
    const maxH = Math.max(340, limit - top), maxW = 640;
    const c = await photoCard(photoPath, { maxW, maxH, tilt: -2.5 });
    await sharp(c.buf).toFile(P('u_foto.png'));
    const x = Math.round((W - c.w) / 2), y = Math.round(top - 36 + (maxH + 72 - c.h) / 2);
    card = { x, y, w: c.w, h: c.h };
    overlays.push({ file: P('u_foto.png'), x, y, from: 1.5, anim: 'drop' });
    if (price) {
      const p = pillSvg({ text: price, cx: W / 2 + Math.min(150, c.w * 0.22), cy: y + c.h - 40, color, size: 70, maxW: 620 });
      await png(svgWrap(`<g transform="rotate(-2.5 ${W / 2} ${y + c.h - 40})">${p.svg}</g>`), P('u_precio.png'));
      overlays.push({ file: P('u_precio.png'), x: 0, y: 0, from: 2.3, anim: 'rise' });
    }
  }
  // Datos cortos (artículo en manos del personaje): uno a la vez, con entrada y salida suaves, sobre un degradado discreto.
  if (data.length) {
    await png(svgWrap(`<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="1180" x2="0" y2="${H}"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/></linearGradient></defs><rect y="1180" width="${W}" height="${H - 1180}" fill="url(#g)"/>`), P('u_velo.png'));
    overlays.push({ file: P('u_velo.png'), x: 0, y: 0, from: 0 });
    const t1 = 0.9, t2 = Math.max(t1 + 2, D - 0.3), slot = (t2 - t1) / data.length;
    for (let i = 0; i < data.length; i++) {
      const isPrice = !!price && data[i] === T.clean(price, 800);
      const f = T.fit(data[i], { weight: isPrice ? 900 : 700, maxW: 900, maxLines: 2, max: isPrice ? 150 : 82, min: 48 });
      const lh = 1.12, hh = f.lines.length * f.size * lh, y0 = 1500 - hh / 2;
      const shadow = `<defs><filter id="sh" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur in="SourceAlpha" stdDeviation="6"/><feOffset dy="3"/><feComponentTransfer><feFuncA type="linear" slope="0.6"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
      await png(svgWrap(`${shadow}<g filter="url(#sh)"><rect x="${W / 2 - 44}" y="${y0 - 34}" width="88" height="8" rx="4" fill="${color}"/>${T.paths(f.lines, { size: f.size, weight: isPrice ? 900 : 700, x: W / 2, y: y0 + f.size * 0.82, fill: '#ffffff', lineHeight: lh })}</g>`), P(`u_dato${i}.png`));
      overlays.push({ file: P(`u_dato${i}.png`), x: 0, y: 0, from: t1 + i * slot, to: t1 + (i + 1) * slot - 0.15, anim: 'chip' });
    }
  }
  // Subtítulos.
  for (let i = 0; i < groups.length; i++) {
    await png(svgWrap(subtitleSvg(groups[i].text)), P(`u_sub${i}.png`));
    overlays.push({ file: P(`u_sub${i}.png`), x: 0, y: 0, from: groups[i].from, to: groups[i].to });
  }

  // Cierre: último cuadro desenfocado y oscurecido + capas.
  const lastFrame = P('u_ultimo.jpg');
  await run(['-sseof', '-0.2', '-i', clipPath, '-frames:v', '1', '-update', '1', '-q:v', '2', lastFrame]);
  await sharp(lastFrame).resize(W, H, { fit: 'cover' }).blur(26).modulate({ brightness: 0.42, saturation: 0.85 }).png({ compressionLevel: 2 }).toFile(P('u_cierre_bg.png'));
  const closeLayers = []; // { file, at }
  {
    let y;
    const bm = marca ? await brandBlock(marca, { fila: !!photoPath }) : null;
    const putBrand = async (top) => {
      await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: bm.buf, left: Math.round((W - bm.w) / 2), top: Math.round(top) }]).png({ compressionLevel: 2 }).toFile(P('u_c_marca.png'));
      closeLayers.push({ file: P('u_c_marca.png'), at: 0.12 });
    };
    if (photoPath) {
      const c = await photoCard(photoPath, { maxW: 900, maxH: bm ? 700 : 860, border: 18, radius: 44 });
      const cy = bm ? 520 : 600, top = Math.max(110, Math.round(cy - c.h / 2));
      await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: c.buf, left: Math.round((W - c.w) / 2), top }]).png({ compressionLevel: 2 }).toFile(P('u_c_foto.png'));
      closeLayers.push({ file: P('u_c_foto.png'), at: 0.05 });
      y = top + c.h + 70;
      if (bm) { await putBrand(top + c.h + 24); y = top + c.h + 24 + bm.h + 74; }
    } else {
      // Sin foto: el bloque (nombre + precio + botón) se centra en la zona segura.
      const tl = T.fit(T.clean(title, 900) || ' ', { weight: 900, maxW: 940, maxLines: 3, max: 128, min: 54 });
      const hh = tl.lines.length * tl.size * 1.06 + 70 + (T.clean(price, 900) ? 200 : 0) + 190;
      y = Math.max(360, Math.round(900 - hh / 2));
      if (bm) { const top = Math.max(150, Math.round(900 - (hh + bm.h + 60) / 2) - 150); await putBrand(top); y = top + bm.h + 60 + 150; }
    }
    let svg = '';
    const tt = T.clean(title, 900);
    if (tt) {
      const f = T.fit(tt, { weight: 900, maxW: 940, maxLines: photoPath ? 2 : 3, max: photoPath ? 92 : 128, min: 54 });
      if (!photoPath) svg += `<rect x="${W / 2 - 70}" y="${y - 150}" width="140" height="14" rx="7" fill="${color}"/>`;
      svg += T.paths(f.lines, { size: f.size, weight: 900, x: W / 2, y: y + f.size * 0.5, fill: '#ffffff', lineHeight: 1.06 });
      y += f.lines.length * f.size * 1.06 + (photoPath ? 30 : 70);
    }
    await png(svgWrap(svg), P('u_c_titulo.png')); closeLayers.push({ file: P('u_c_titulo.png'), at: 0.2 });
    svg = '';
    const pr = T.clean(price, 900);
    if (pr) {
      const f = T.fit(pr, { weight: 900, maxW: 940, maxLines: 1, max: photoPath ? 150 : 190, min: 70 });
      svg += T.paths(f.lines, { size: f.size, weight: 900, x: W / 2, y: y + f.size * 0.78, fill: color });
      y += f.size + 46;
    }
    const cl = T.clean(call, 800) || 'Manda mensaje';
    const pill = pillSvg({ text: cl, cx: W / 2, cy: y + 62, color: '#ffffff', size: 62, maxW: 820, weight: 800, padX: 60, padY: 32 });
    svg += pill.svg; y += 62 + pill.h / 2 + 64;
    const sb = T.clean(sub, 600);
    if (sb && y < 1790) { const g = T.fit(sb, { weight: 600, maxW: 900, maxLines: 2, max: 46, min: 34 }); svg += T.paths(g.lines, { size: g.size, weight: 600, x: W / 2, y, fill: '#ffffff', lineHeight: 1.22 }); }
    await png(svgWrap(svg), P('u_c_texto.png')); closeLayers.push({ file: P('u_c_texto.png'), at: 0.45 });
  }

  // Un solo FFmpeg: clip + capas → cierre → fundido; audio del clip (o silencio si el clip no trae).
  const inputs = ['-i', clipPath];
  let n = 1;
  const still = (k) => `[${k}:v]loop=loop=-1:size=1:start=0,setpts=N/(${FPS}*TB),format=rgba`;
  const base = `[0:v]fps=${FPS},scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},setsar=1,tpad=stop_mode=clone:stop_duration=${XF},format=yuv420p`;
  // Sin aire sobre la cabeza, el clip baja `shift` px: la tarjeta no tapa la cara. El hueco de arriba se llena estirando el borde
  // superior del propio clip (el mismo techo o pared, sin oscurecer): antes era una copia oscura y borrosa que se veía como franja.
  let fg = shift ? `${base},split[ma][mb];[mb]crop=${W}:24:0:0,scale=${W / 4}:${H / 4},boxblur=6:2,scale=${W}:${H}[mbg];[mbg][ma]overlay=0:${shift}[m0];` : `${base}[m0];`;
  overlays.forEach((o, k) => {
    inputs.push('-i', o.file);
    const a = o.from.toFixed(2);
    if (o.anim === 'chip') fg += `${still(n)},fade=t=in:st=${a}:d=0.3:alpha=1,fade=t=out:st=${(o.to - 0.3).toFixed(2)}:d=0.3:alpha=1[o${k}];[m${k}][o${k}]overlay=x=0:y='18*pow(1-clip((t-${a})/0.4,0,1),3)':eval=frame[m${k + 1}];`;
    else if (o.to != null) fg += `${still(n)}[o${k}];[m${k}][o${k}]overlay=${o.x}:${o.y}:enable='between(t,${a},${o.to.toFixed(2)})'[m${k + 1}];`;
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
  fg += `[c${closeLayers.length}]trim=duration=${closeDur.toFixed(3)},setpts=PTS-STARTPTS,setsar=1,fps=${FPS},settb=1/${FPS}[close];[main][close]xfade=transition=fade:duration=${XF}:offset=${D.toFixed(3)},format=yuv420p[v];`;
  if (info.audio) fg += `[0:a]aresample=44100,apad,atrim=0:${total.toFixed(3)}[a]`;
  else { inputs.push('-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100'); fg += `[${n}:a]anull[a]`; }
  await run([...inputs, '-filter_complex', fg, '-map', '[v]', '-map', '[a]', '-t', total.toFixed(3), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', outPath]);
  const poster = outPath.replace(/\.mp4$/, '.jpg');
  await run(['-ss', Math.min(3.2, D * 0.4).toFixed(2), '-i', outPath, '-frames:v', '1', '-q:v', '3', poster]);
  return { path: outPath, poster, duration: total, width: W, height: H, fps: FPS, audio: info.audio, subtitles: groups, data, held, speech: win, card, shift, ...(marca ? { marca: { nombre: !!marca.nombre, logo: !!marca.logoPath } } : {}), scenes: [{ type: 'personaje', duration: D }, { type: 'cierre', duration: closeDur }], ms: Date.now() - t0 };
}
