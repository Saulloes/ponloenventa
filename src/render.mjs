// Render determinista: foto real recortada + fondo de estudio + movimiento de cámara + texto.
// Todo con sharp + FFmpeg. Ningún píxel del artículo se genera con IA.
import sharp from 'sharp';
import ffmpegPath from 'ffmpeg-static';
import { runProc } from './cancel.mjs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import * as T from './text.mjs';

const W = 1080, H = 1920, FPS = 30, XF = 0.25;

const STYLES = {
  warm_studio: { top: '#f6efe6', bottom: '#dfcfba', glow: '#fffaf2', ink: '#1c1917', sub: '#57534e', card: '#ffffff', shadow: 0.34 },
  cool_studio: { top: '#eef2f6', bottom: '#c9d3df', glow: '#ffffff', ink: '#0f172a', sub: '#475569', card: '#ffffff', shadow: 0.34 },
  soft_daylight: { top: '#fbfaf7', bottom: '#e4e0d7', glow: '#ffffff', ink: '#111111', sub: '#52525b', card: '#ffffff', shadow: 0.3 },
  dark_premium: { top: '#262b36', bottom: '#0b0d12', glow: '#3a4252', ink: '#ffffff', sub: '#cbd5e1', card: '#161a22', shadow: 0.6 },
};

const MOTION = {
  push_in: { z: [1.0, 1.06], dx: [0, 0] },
  pull_out: { z: [1.06, 1.0], dx: [0, 0] },
  pan_left: { z: [1.06, 1.06], dx: [45, -45] },
  pan_right: { z: [1.06, 1.06], dx: [-45, 45] },
  still: { z: [1.0, 1.03], dx: [0, 0] },
};

const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
const onColor = (hex) => (lum(hex) > 0.6 ? '#111111' : '#ffffff');
const svgWrap = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`;

// FFmpeg con errores de arranque manejados y que muere si el trabajo se cancela (src/cancel.mjs).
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

async function makeBackground(style, accent, out) {
  const s = STYLES[style];
  const bw = 1180, bh = 2098;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${bw}" height="${bh}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.top}"/><stop offset="1" stop-color="${s.bottom}"/></linearGradient>
      <radialGradient id="r" cx="0.5" cy="0.46" r="0.6"><stop offset="0" stop-color="${s.glow}" stop-opacity="0.95"/><stop offset="1" stop-color="${s.glow}" stop-opacity="0"/></radialGradient>
      <radialGradient id="a" cx="0.85" cy="0.05" r="0.6"><stop offset="0" stop-color="${accent}" stop-opacity="0.16"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#r)"/><rect width="100%" height="100%" fill="url(#a)"/></svg>`;
  await sharp(Buffer.from(svg)).png().toFile(out);
}

// Fondo para escenas con texto cuando hay un lugar generado: un cuadro del lugar, desenfocado y aclarado.
async function makePlateBackground(plate, out) {
  const frame = out.replace(/\.png$/, '_plate.jpg');
  await run(['-ss', '1', '-i', plate, '-frames:v', '1', '-q:v', '2', frame]);
  const bw = 1180, bh = 2098;
  const veil = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${bw}" height="${bh}"><rect width="100%" height="100%" fill="#fff8ef" fill-opacity="0.62"/></svg>`);
  await sharp(frame).resize(bw, bh, { fit: 'cover' }).blur(28).composite([{ input: veil }]).png().toFile(out);
}

const clamp8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

// Desenfoque de un canal suelto. sharp devuelve 3 canales si no se le pide 'b-w': se exige y se comprueba.
async function blur1(buf, w, h, sigma) {
  const o = await sharp(buf, { raw: { width: w, height: h, channels: 1 } }).blur(sigma).toColourspace('b-w').raw().toBuffer();
  if (o.length !== w * h) throw new Error('blur1: canal inesperado');
  return o;
}

// Mínimo separable (erosión) de un canal de 8 bits, radio r.
function erode(src, w, h, r) {
  const tmp = Buffer.alloc(w * h), out = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 255;
    for (let k = Math.max(0, x - r), e = Math.min(w - 1, x + r); k <= e; k++) { const v = src[y * w + k]; if (v < m) m = v; }
    tmp[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 255;
    for (let k = Math.max(0, y - r), e = Math.min(h - 1, y + r); k <= e; k++) { const v = tmp[k * w + x]; if (v < m) m = v; }
    out[y * w + x] = m;
  }
  return out;
}

// «Foto de estudio» sin redibujar nada: limpia el borde del recorte y ajusta niveles de forma global.
// Todo es determinista (sharp + aritmética); la forma y los píxeles interiores son los de la foto.
//  1. Borde: erosión ligera del alfa + suavizado, y los píxeles del borde (mezclados con el fondo
//     original) toman el color del interior inmediato, para que no quede halo.
//  2. Niveles: quita el velo gris de la foto casera (punto negro) con la misma recta en los 3 canales.
// Devuelve además dónde apoya el artículo (base), para la sombra y la línea de apoyo.
async function refineCutout(cutoutPath) {
  const { data, info } = await sharp(cutoutPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height, n = w * h;
  const a0 = Buffer.alloc(n);
  for (let i = 0; i < n; i++) a0[i] = data[i * 4 + 3];
  const r = Math.max(1, Math.round(Math.max(w, h) / 1100));
  const soft = await blur1(erode(a0, w, h, r), w, h, 0.5 + 0.5 * r);
  // Interior seguro: opaco y a más de r+1 px del borde. De ahí se extiende el color hacia afuera.
  const opaque = Buffer.alloc(n);
  for (let i = 0; i < n; i++) opaque[i] = a0[i] >= 250 ? 255 : 0;
  const core = erode(opaque, w, h, r + 1);
  const pre = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) if (core[i]) { pre[i * 3] = data[i * 4]; pre[i * 3 + 1] = data[i * 4 + 1]; pre[i * 3 + 2] = data[i * 4 + 2]; }
  const sg = 1.2 * (r + 1);
  const preB = await sharp(pre, { raw: { width: w, height: h, channels: 3 } }).blur(sg).raw().toBuffer();
  const coreB = await blur1(core, w, h, sg);
  const out = Buffer.alloc(n * 4);
  const hist = new Uint32Array(256); let cnt = 0;
  for (let i = 0; i < n; i++) {
    const al = Math.min(a0[i], soft[i]);
    let R = data[i * 4], G = data[i * 4 + 1], B = data[i * 4 + 2];
    if (al && !core[i] && coreB[i] > 12) { const k = 255 / coreB[i]; R = clamp8(preB[i * 3] * k); G = clamp8(preB[i * 3 + 1] * k); B = clamp8(preB[i * 3 + 2] * k); }
    out[i * 4] = R; out[i * 4 + 1] = G; out[i * 4 + 2] = B; out[i * 4 + 3] = al;
    if (al > 200) { hist[Math.round(0.299 * R + 0.587 * G + 0.114 * B)]++; cnt++; }
  }
  // Niveles suaves: punto negro al 60 % (máx. 18 niveles) y blanco con ganancia máx. 1.05. No cambia el tono.
  const pct = (q) => { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= cnt * q) return v; } return 255; };
  const lo = Math.min(18, 0.6 * pct(0.005)), hi = pct(0.995);
  const gain = Math.min(1.05, Math.max(1, (hi + 0.5 * (250 - hi)) / Math.max(1, hi - lo)));
  for (let i = 0; i < n * 4; i++) if ((i & 3) !== 3) out[i] = clamp8(Math.round((out[i] - lo) * gain));
  // Base de apoyo: la franja inferior del artículo (dónde toca el piso).
  let yb = h - 1;
  const rowCount = (y) => { let c = 0; for (let x = 0; x < w; x++) if (out[(y * w + x) * 4 + 3] > 128) c++; return c; };
  while (yb > 0 && rowCount(yb) < Math.max(3, w * 0.02)) yb--;
  let x0 = w, x1 = 0, X0 = w, X1 = 0;
  for (let y = 0; y <= yb; y++) for (let x = 0; x < w; x++) if (out[(y * w + x) * 4 + 3] > 128) {
    if (x < X0) X0 = x; if (x > X1) X1 = x;
    if (y >= yb - h * 0.05) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
  }
  const buf = await sharp(out, { raw: { width: w, height: h, channels: 4 } }).png({ compressionLevel: 2 }).toBuffer();
  return { buf, base: { y: (yb + 1) / h, x0: x0 / w, x1: (x1 + 1) / w, X0: X0 / w, X1: (X1 + 1) / w }, levels: { black: +lo.toFixed(1), gain: +gain.toFixed(3) } };
}

// Luz del fondo detrás del artículo: color local (muy desenfocado) al tamaño del artículo + su promedio.
async function ambient(bgImage, rect, w, h) {
  const base = sharp(bgImage).resize(1180, 2098, { fit: 'cover' }).extract({ left: 50, top: 89, width: W, height: H });
  const l = Math.max(0, Math.min(W - 8, Math.round(rect.x))), t = Math.max(0, Math.min(H - 8, Math.round(rect.y)));
  const rw = Math.max(8, Math.min(W - l, Math.round(rect.w))), rh = Math.max(8, Math.min(H - t, Math.round(rect.h)));
  const small = await sharp(await base.png().toBuffer()).extract({ left: l, top: t, width: rw, height: rh }).removeAlpha().resize(64, 64, { fit: 'fill' }).blur(3).toBuffer();
  const map = await sharp(small).resize(w, h, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer();
  if (map.length !== w * h * 3) throw new Error('ambient: canales inesperados');
  const { channels } = await sharp(small).stats();
  return { map, mean: channels.slice(0, 3).map((c) => c.mean) };
}

// Capa del artículo (píxeles de la foto) + sombra en el piso, recortada a lo visible.
// Armoniza con el fondo de forma global y suave (tinte hacia la luz del lugar, sin cambiar el tono
// reconocible) y añade un «light wrap» fino: el borde toma un poco de la luz que tiene detrás.
async function makeItemLayer({ item0, base, cut, itemW, zmax, zmin, focal, cx, cy, dxMax, shadow, bgImage, out }) {
  const wmax = Math.round(itemW * zmax);
  const hmax = Math.round(wmax * cut.h / cut.w);
  const m = Math.max(Math.round(wmax * 0.08), Math.ceil(dxMax) + 4), mb = Math.round(wmax * 0.16); // margen transparente ≥ paneo
  const LW = wmax + 2 * m, LH = hmax + m + mb;
  const px = await sharp(item0).resize(wmax, hmax, { fit: 'fill' }).raw().toBuffer();
  if (px.length !== wmax * hmax * 4) throw new Error('artículo: canales inesperados');
  const n = wmax * hmax;
  const amb = await ambient(bgImage, { x: cx - focal.x * itemW, y: cy - focal.y * itemW * cut.h / cut.w, w: itemW, h: itemW * cut.h / cut.w }, wmax, hmax);
  // Tinte global: 12 % hacia la temperatura del fondo, conservando la luminancia.
  const L = 0.299 * amb.mean[0] + 0.587 * amb.mean[1] + 0.114 * amb.mean[2] || 1;
  const K = 0.12, tint = amb.mean.map((c) => 1 + K * (c / L - 1));
  const tl = 0.299 * tint[0] + 0.587 * tint[1] + 0.114 * tint[2];
  const a1 = Buffer.alloc(n);
  for (let i = 0; i < n; i++) a1[i] = px[i * 4 + 3];
  // Light wrap: peso alto solo pegado al borde (alfa desenfocado bajo) y cae hacia adentro.
  const edge = await blur1(a1, wmax, hmax, Math.max(1.5, wmax * 0.004));
  for (let i = 0; i < n; i++) {
    if (!a1[i]) continue;
    const wr = 0.16 * Math.min(1, Math.max(0, (200 - edge[i]) / 80));
    for (let c = 0; c < 3; c++) {
      const v = px[i * 4 + c] * tint[c] / tl;
      px[i * 4 + c] = clamp8(Math.round(v + (amb.map[i * 3 + c] - v) * wr));
    }
  }
  const item = await sharp(px, { raw: { width: wmax, height: hmax, channels: 4 } }).png({ compressionLevel: 2 }).toBuffer();

  // Sombra en el PISO (no una copia del artículo): 1) penumbra, elipse aplastada bajo la base;
  // 2) contacto, la franja inferior del artículo apenas desplazada y poco desenfocada: lo más oscuro donde toca.
  const by = m + base.y * hmax, bx0 = m + base.x0 * wmax, bx1 = m + base.x1 * wmax;
  const full0 = m + base.X0 * wmax, full1 = m + base.X1 * wmax;
  const bcx = (bx0 + bx1) / 2, halfBase = (bx1 - bx0) / 2, halfFull = (full1 - full0) / 2;
  const rx = (0.55 * halfBase + 0.45 * halfFull) * 1.12, ry = Math.max(wmax * 0.04, rx * 0.16);
  const sc = amb.mean.map((c) => Math.round(c * 0.12)); // sombra del color del lugar, no negro puro
  const fill = `rgb(${sc.join(',')})`;
  const pen = `<svg xmlns="http://www.w3.org/2000/svg" width="${LW}" height="${LH}"><defs>
    <radialGradient id="p"><stop offset="0" stop-color="${fill}" stop-opacity="${Math.min(0.9, shadow * 1.1).toFixed(3)}"/><stop offset="0.6" stop-color="${fill}" stop-opacity="${(shadow * 0.7).toFixed(3)}"/><stop offset="1" stop-color="${fill}" stop-opacity="0"/></radialGradient>
    <radialGradient id="q"><stop offset="0" stop-color="${fill}" stop-opacity="${Math.min(0.9, shadow * 1.25).toFixed(3)}"/><stop offset="0.7" stop-color="${fill}" stop-opacity="${Math.min(0.9, shadow * 0.9).toFixed(3)}"/><stop offset="1" stop-color="${fill}" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="${bcx.toFixed(1)}" cy="${(by + ry * 0.2).toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="url(#p)"/>
    <ellipse cx="${bcx.toFixed(1)}" cy="${(by - wmax * 0.004).toFixed(1)}" rx="${(halfBase * 1.03).toFixed(1)}" ry="${(wmax * 0.014).toFixed(1)}" fill="url(#q)"/></svg>`;
  const band = Buffer.alloc(LW * LH), yTop = Math.floor((base.y - 0.07) * hmax), off = Math.round(wmax * 0.006);
  for (let y = Math.max(0, yTop); y < hmax; y++) {
    const k = Math.min(1, (y - yTop) / (0.04 * hmax)) * Math.min(0.9, shadow * 1.3);
    const row = (y + m + off) * LW + m;
    for (let x = 0; x < wmax; x++) band[row + x] = a1[y * wmax + x] * k;
  }
  const bandA = await blur1(band, LW, LH, Math.max(1.5, wmax * 0.005));
  const contact = await sharp({ create: { width: LW, height: LH, channels: 3, background: { r: sc[0], g: sc[1], b: sc[2] } } })
    .joinChannel(bandA, { raw: { width: LW, height: LH, channels: 1 } }).png({ compressionLevel: 2 }).toBuffer();
  let fx = m + focal.x * wmax, fy = m + focal.y * hmax;
  const sMin = zmin / zmax, pad = 60 + dxMax;
  let left = Math.max(0, Math.floor(fx - (cx + pad) / sMin)), right = Math.min(LW, Math.ceil(fx + (W - cx + pad) / sMin));
  let top = Math.max(0, Math.floor(fy - (cy + pad) / sMin)), bottom = Math.min(LH, Math.ceil(fy + (H - cy + pad) / sMin));
  const full = await sharp({ create: { width: LW, height: LH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from(pen), left: 0, top: 0 }, { input: contact, left: 0, top: 0 }, { input: item, left: m, top: m }]).png().toBuffer();
  await sharp(full).extract({ left, top, width: right - left, height: bottom - top }).png({ compressionLevel: 2 }).toFile(out);
  return { lw: right - left, lh: bottom - top, fx: fx - left, fy: fy - top };
}

// ---- capas de texto por tipo de escena ----
function pill({ text, cy, accent, size = 72, weight = 800, padX = 56, padY = 30 }) {
  const t = T.clean(text, weight);
  const f = T.fit(t, { weight, maxW: 880, maxLines: 1, max: size, min: 40 });
  const tw = T.width(f.lines[0], f.size, weight);
  const w = tw + padX * 2, h = f.size + padY * 2;
  return `<rect x="${(W - w) / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="${h / 2}" fill="${accent}"/>` +
    T.paths(f.lines, { size: f.size, weight, x: W / 2, y: cy + f.size * 0.35, fill: onColor(accent) });
}

// ---------- Qué textos dibuja DE VERDAD cada renderer ----------
// La selección de textos vive aquí, en un solo lugar: la usan las capas (textLayers, studioLayers) y la evaluación
// (scripts/eval.mjs → drawnTexts). Así «el precio está en el video» se comprueba contra lo que se dibuja, no contra lo planeado:
// el render de tres escenas (foto de estudio u original) NO dibuja las escenas `detail` ni más de 3 datos.
const sameText = (a, b) => String(a).replace(/\W/g, '').toLowerCase() === String(b).replace(/\W/g, '').toLowerCase();
// Render con recorte (render): una capa de texto por escena del plan.
export function sceneTexts(scene, plan) {
  const title = T.clean(scene.title, 900), sub = T.clean(scene.subtitle, 500);
  if (scene.type === 'hero') return { head: T.clean(plan.headline || scene.title, 900), sub, price: plan.price_label ? T.clean(plan.price_label, 800) : '' };
  if (scene.type === 'detail') return { title, sub };
  if (scene.type === 'facts') return { title, bullets: (scene.bullets || []).slice(0, 4).map((b) => T.clean(b, 600)) };
  if (scene.type === 'cta') return { price: plan.price_label ? T.clean(plan.price_label, 900) : '', call: title && !sameText(title, plan.price_label || '') ? title : '', sub };
  return {};
}
// Render de tres escenas (renderStudio y renderOriginal): portada, datos (si hay) y cierre. Lo demás del plan no se dibuja.
export function studioTexts(plan) {
  const hero = plan.scenes.find((x) => x.type === 'hero') || {}, facts = plan.scenes.find((x) => x.type === 'facts'), cta = plan.scenes.find((x) => x.type === 'cta') || {};
  const price = T.clean(plan.price_label, 900);
  const bullets = (facts?.bullets || []).map((b) => T.clean(b, 700)).filter(Boolean).slice(0, 3);
  const call = T.clean(cta.title, 800);
  return {
    hero: { head: T.clean(plan.headline || hero.title, 900), sub: T.clean(hero.subtitle, 600), price },
    facts: bullets.length ? { title: T.clean(facts?.title, 900) || 'Lo que tienes que saber', bullets } : null,
    cta: { price, call: call && !sameText(call, price) ? call : 'Mándame mensaje', sub: T.clean(cta.subtitle, 600) },
  };
}
// → lista de textos que ve el comprador en el video, según el camino que se usó: 'recorte' | 'estudio' | 'original'.
export function drawnTexts(plan, mode) {
  const flat = (o) => Object.values(o || {}).flat().filter((t) => typeof t === 'string' && t.trim());
  if (mode === 'recorte') return (plan.scenes || []).flatMap((s) => flat(sceneTexts(s, plan)));
  const t = studioTexts(plan);
  return [...flat(t.hero), ...flat(t.facts), ...flat(t.cta)];
}

function textLayers(scene, plan, st) {
  const accent = safeHex(plan.accent_color);
  const L = [];
  const tx = sceneTexts(scene, plan);
  const title = tx.title ?? tx.call ?? '', sub = tx.sub ?? '';
  if (scene.type === 'hero') {
    const f = T.fit(tx.head, { weight: 900, maxW: 940, maxLines: 2, max: 132, min: 60 });
    const y0 = 330;
    L.push(T.paths(f.lines, { size: f.size, weight: 900, x: W / 2, y: y0, fill: st.ink, lineHeight: 1.02 }));
    const yEnd = y0 + (f.lines.length - 1) * f.size * 1.02;
    if (sub) { const g = T.fit(sub, { weight: 500, maxW: 900, maxLines: 2, max: 46, min: 32 }); L.push(T.paths(g.lines, { size: g.size, weight: 500, x: W / 2, y: yEnd + 80, fill: st.sub, lineHeight: 1.2 })); }
    if (tx.price) L.push(pill({ text: tx.price, cy: 1500, accent, size: 84 }));
  } else if (scene.type === 'detail') {
    const f = T.fit(title, { weight: 800, maxW: 820, maxLines: 2, max: 62, min: 40 });
    const g = sub ? T.fit(sub, { weight: 500, maxW: 820, maxLines: 2, max: 40, min: 30 }) : { lines: [], size: 0 };
    const hT = f.lines.length * f.size * 1.08, hS = g.lines.length * g.size * 1.2;
    const ch = hT + hS + 90 + (hS ? 14 : 0), y = 1560 - ch;
    const inkCard = onColor(st.card);
    let svg = `<rect x="80" y="${y}" width="920" height="${ch}" rx="36" fill="${st.card}" fill-opacity="0.94"/><rect x="80" y="${y}" width="14" height="${ch}" rx="7" fill="${accent}"/>`;
    svg += T.paths(f.lines, { size: f.size, weight: 800, x: 130, y: y + 45 + f.size * 0.82, anchor: 'start', fill: inkCard });
    if (hS) svg += T.paths(g.lines, { size: g.size, weight: 500, x: 130, y: y + 45 + hT + 14 + g.size * 0.82, anchor: 'start', fill: inkCard === '#ffffff' ? '#cbd5e1' : '#52525b', lineHeight: 1.2 });
    L.push(svg);
  } else if (scene.type === 'facts') {
    const f = T.fit(title, { weight: 900, maxW: 880, maxLines: 2, max: 84, min: 48 });
    let y = 1090;
    L.push(T.paths(f.lines, { size: f.size, weight: 900, x: 110, y, anchor: 'start', fill: st.ink }));
    y += (f.lines.length - 1) * f.size * 1.08 + 110;
    for (const b of tx.bullets) {
      const g = T.fit(b, { weight: 600, maxW: 800, maxLines: 1, max: 54, min: 34 });
      L.push(`<circle cx="134" cy="${y - 18}" r="22" fill="${accent}"/><path d="M123 ${y - 18} l8 9 l15 -17" stroke="${onColor(accent)}" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
        T.paths(g.lines, { size: g.size, weight: 600, x: 180, y, anchor: 'start', fill: st.ink }));
      y += 92;
    }
  } else if (scene.type === 'cta') {
    let y = 1250;
    if (tx.price) {
      const f = T.fit(tx.price, { weight: 900, maxW: 940, maxLines: 1, max: 150, min: 60 });
      L.push(T.paths(f.lines, { size: f.size, weight: 900, x: W / 2, y, fill: st.ink }));
      y += 150;
    }
    if (tx.call) { L.push(pill({ text: tx.call, cy: y, accent, size: 62, weight: 800 })); y += 130; }
    if (sub) { const g = T.fit(sub, { weight: 500, maxW: 900, maxLines: 2, max: 46, min: 32 }); L.push(T.paths(g.lines, { size: g.size, weight: 500, x: W / 2, y, fill: st.sub, lineHeight: 1.2 })); }
  }
  return L;
}

function geometry(scene, ctx) {
  const { cut, src } = ctx;
  const aspect = cut.h / cut.w;
  if (scene.type === 'detail' && ctx.regions[scene.region_index]) {
    const b = ctx.regions[scene.region_index].box;
    const rx = Math.max(0, (b.x * src.width - cut.x) / cut.w), ry = Math.max(0, (b.y * src.height - cut.y) / cut.h);
    const rw = Math.min(1 - rx, (b.w * src.width) / cut.w), rh = Math.min(1 - ry, (b.h * src.height) / cut.h);
    let itemW = Math.min(800 / rw, 760 / (rh * aspect));
    itemW = Math.min(itemW, ctx.nativeW * 1.35 / 1.1); // no ampliar de más la foto real
    itemW = Math.max(itemW, 1200);
    return { itemW, focal: { x: rx + rw / 2, y: ry + rh / 2 }, cx: W / 2, cy: 820 };
  }
  const fitW = (maxW, maxH) => Math.min(maxW, maxH / aspect);
  if (scene.type === 'facts') return { itemW: fitW(800, 640), focal: { x: 0.5, y: 0.5 }, cx: W / 2, cy: 560 };
  if (scene.type === 'cta') return { itemW: fitW(860, 700), focal: { x: 0.5, y: 0.5 }, cx: W / 2, cy: 640 };
  // Hero: el artículo se apoya en una línea de piso (no flota al centro) y el acercamiento crece desde la base.
  // Tamaño contenido para que no invada el título ni se vea gigante sobre la mesa del lugar.
  const b = ctx.base;
  return { itemW: fitW(840, 690), focal: { x: (b.x0 + b.x1) / 2, y: b.y }, cx: W / 2, cy: 1385 };
}

async function renderScene(scene, i, ctx, dur) {
  const { dir, plan, st } = ctx;
  const g = geometry(scene, ctx);
  const mo = MOTION[scene.motion] || MOTION.still;
  const [z0, z1] = mo.z, zmax = Math.max(z0, z1), zmin = Math.min(z0, z1);
  const layerPath = path.join(dir, `s${i}_item.png`);
  const live = !!ctx.plate && scene.type === 'hero'; // el lugar generado se ve nítido y en movimiento en la primera escena
  const lay = await makeItemLayer({ item0: ctx.item0, base: ctx.base, cut: ctx.cut, itemW: g.itemW, zmax, zmin, focal: g.focal, cx: g.cx, cy: g.cy, dxMax: Math.abs(mo.dx[0]), shadow: live ? 0.6 : st.shadow, bgImage: live ? ctx.plateFrame : ctx.bgPath, out: layerPath });
  const texts = textLayers(scene, plan, st);
  // Sobre el lugar generado, un velo claro arriba para que el título se lea. Va DETRÁS del artículo: no lo empaña.
  let veilPath;
  if (live) {
    veilPath = path.join(dir, `s${i}_velo.png`);
    await sharp(Buffer.from(svgWrap(`<defs><linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff8ef" stop-opacity="0.94"/><stop offset="0.78" stop-color="#fff8ef" stop-opacity="0.9"/><stop offset="1" stop-color="#fff8ef" stop-opacity="0"/></linearGradient></defs><rect x="0" y="0" width="${W}" height="700" fill="url(#v)"/>`))).png({ compressionLevel: 2 }).toFile(veilPath);
  }
  const textPaths = [];
  for (let k = 0; k < texts.length; k++) {
    const p = path.join(dir, `s${i}_t${k}.png`);
    await sharp(Buffer.from(svgWrap(texts[k]))).png({ compressionLevel: 2 }).toFile(p);
    textPaths.push(p);
  }
  const D = dur.toFixed(3);
  const P = `(t/${D})`;
  // Movimiento del artículo con precisión subpíxel: la capa NO cambia de tamaño ni de posición en enteros
  // (scale + overlay por cuadro redondeaban a 2 px y el artículo temblaba). Un solo remuestreo afín
  // (perspective, bicúbico, 1/256 px) hace zoom alrededor del punto de apoyo y el paneo; el overlay queda fijo.
  const PN = `(on/${(FPS * dur).toFixed(3)})`;
  const SN = `((${z0}+(${z1 - z0})*${PN})/${zmax})`;
  const DXN = `(${mo.dx[0]}+(${mo.dx[1] - mo.dx[0]})*${PN})`;
  const ox = 2 * Math.round((g.cx - lay.fx) / 2), oy = 2 * Math.round((g.cy - lay.fy) / 2); // pares: el overlay sobre yuv420p solo acepta pares
  const ax = (g.cx - ox).toFixed(3), ay = (g.cy - oy).toFixed(3), fx = lay.fx.toFixed(3), fy = lay.fy.toFixed(3);
  const sx = (X) => `'(${X}-${ax}-${DXN})/${SN}+${fx}'`, sy = (Y) => `'(${Y}-${ay})/${SN}+${fy}'`;
  const still = (n) => `[${n}:v]loop=loop=-1:size=1:start=0,setpts=N/(${FPS}*TB),format=rgba`;
  const bgChain = live
    ? `[0:v]fps=${FPS},scale=1180:2098:force_original_aspect_ratio=increase,crop=1180:2098,crop=${W}:${H}:x=50:y=89[bg0];${still(textPaths.length + 2)}[velo];[bg0][velo]overlay=0:0,format=yuv420p[bg];`
    : `${still(0)},crop=${W}:${H}:x='50+${i % 2 ? -1 : 1}*30*${P}':y='89+20*${P}',format=yuv420p[bg];`;
  let fg = bgChain +
    `${still(1)},premultiply=inplace=1,format=gbrap,perspective=x0=${sx(0)}:y0=${sy(0)}:x1=${sx('W')}:y1=${sy(0)}:x2=${sx(0)}:y2=${sy('H')}:x3=${sx('W')}:y3=${sy('H')}:interpolation=cubic:sense=source:eval=frame[it];` +
    `[bg][it]overlay=x=${ox}:y=${oy}:alpha=premultiplied[v0];`;
  textPaths.forEach((_, k) => {
    const at = (0.12 + 0.16 * k).toFixed(2);
    fg += `${still(k + 2)},fade=t=in:st=${at}:d=0.3:alpha=1[t${k}];[v${k}][t${k}]overlay=x=0:y='26*pow(1-clip((t-${at})/0.35,0,1),3)':eval=frame[v${k + 1}];`;
  });
  fg += `[v${textPaths.length}]format=yuv420p[out]`;
  const out = path.join(dir, `s${i}.mp4`);
  await run([...(live ? ['-stream_loop', '-1', '-i', ctx.plate] : ['-i', ctx.bgPath]), '-i', layerPath, ...textPaths.flatMap((p) => ['-i', p]), ...(live ? ['-i', veilPath] : []), '-filter_complex', fg, '-map', '[out]', '-t', D, '-r', String(FPS), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', out]);
  return out;
}

// Unión con fundidos cortos + pista de audio silenciosa (compatibilidad al subir). Devuelve la duración total.
async function joinScenes(files, durations, outPath, fps) {
  let fg = '', last = '[0:v]', offset = 0;
  for (let i = 1; i < files.length; i++) {
    offset += durations[i - 1];
    fg += `${last}[${i}:v]xfade=transition=fade:duration=${XF}:offset=${offset.toFixed(3)}[x${i}];`;
    last = `[x${i}]`;
  }
  const total = durations.reduce((a, d) => a + d, 0);
  const args = files.flatMap((f) => ['-i', f]);
  args.push('-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  if (fg) args.push('-filter_complex', fg.replace(/;$/, ''), '-map', last);
  else args.push('-map', '0:v');
  args.push('-map', `${files.length}:a`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', String(fps), '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-t', total.toFixed(3), outPath);
  await run(args);
  return total;
}

export async function render({ plan, analysis, cutoutInfo, workDir, outPath, plate }) {
  const t0 = Date.now();
  await mkdir(workDir, { recursive: true });
  const st = STYLES[plan.background_style] || STYLES.warm_studio;
  const bgPath = path.join(workDir, 'bg.png');
  if (plate) await makePlateBackground(plate, bgPath); // mismo ambiente, suave, para las escenas con texto
  else await makeBackground(plan.background_style in STYLES ? plan.background_style : 'warm_studio', safeHex(plan.accent_color), bgPath);
  const meta = await sharp(cutoutInfo.path).metadata();
  const refined = await refineCutout(cutoutInfo.path); // borde limpio + niveles; mismos píxeles de la foto
  const ctx = { dir: workDir, plan, st, bgPath, plate, plateFrame: bgPath.replace(/\.png$/, '_plate.jpg'), item0: refined.buf, base: refined.base, cutoutPath: cutoutInfo.path, cut: cutoutInfo.bbox, src: cutoutInfo.source, nativeW: meta.width, regions: analysis.detail_regions };
  const scenes = plan.scenes;
  const durs = scenes.map((s, i) => s.duration + (i < scenes.length - 1 ? XF : 0));
  const files = await Promise.all(scenes.map((s, i) => renderScene(s, i, ctx, durs[i])));

  const total = await joinScenes(files, scenes.map((x) => x.duration), outPath, FPS);
  const poster = outPath.replace(/\.mp4$/, '.jpg');
  await run(['-ss', '1.2', '-i', outPath, '-frames:v', '1', '-q:v', '3', poster]);
  return { path: outPath, poster, duration: total, width: W, height: H, fps: FPS, ms: Date.now() - t0 };
}

// =====================================================================================================
// CAMINO PRINCIPAL: foto de estudio verificada. El artículo ya está integrado al lugar (luz y sombra reales
// de la imagen), así que aquí no se pega nada: solo se mueve la cámara y se ponen los rótulos.
//   1. hero   clip de Veo que anima la imagen de estudio (o la imagen fija con acercamiento si el clip no pasó)
//   2. datos  hasta 3 datos, grandes, sobre la imagen desenfocada y oscurecida
//   3. cierre precio grande + botón de llamada a la acción, con el artículo visible arriba
// Texto dentro de la zona segura de Reels/estados (sin nada importante en los 200 px de arriba ni los 270 de abajo).
// =====================================================================================================
const SF = 24; // Veo entrega 24 cuadros/s: se conserva para que el movimiento de cámara no dé saltos
const DEFS = `<defs><filter id="sh" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><feGaussianBlur in="SourceAlpha" stdDeviation="7"/><feOffset dy="4"/><feComponentTransfer><feFuncA type="linear" slope="0.5"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
const shadowed = (inner) => `${DEFS}<g filter="url(#sh)">${inner}</g>`;
const vgrad = (id, y0, y1, a0, a1) => `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${y0}" x2="0" y2="${y1}"><stop offset="0" stop-color="#000" stop-opacity="${a0}"/><stop offset="1" stop-color="#000" stop-opacity="${a1}"/></linearGradient></defs>`;
// El color lo propone un modelo y acaba dentro de un SVG: solo pasa si es un hex de 6 dígitos.
const safeHex = (hex) => (/^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#f59e0b');
// Un acento demasiado oscuro no se ve sobre fondo oscuro: se aclara lo justo.
function brightAccent(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return '#f59e0b';
  let l = lum(hex), n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
  for (let k = 0; l < 0.42 && k < 12; k++) { c = c.map((v) => Math.round(v + (255 - v) * 0.15)); l = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; }
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

function studioLayers(kind, plan, accent, box) {
  const L = []; // { svg, at } — at=null: fijo desde el primer cuadro
  const tx = studioTexts(plan), price = tx.hero.price;
  if (kind === 'hero') {
    L.push({ at: null, svg: vgrad('a', 0, 780, 0.66, 0) + vgrad('b', 1300, H, 0, 0.5) + `<rect width="${W}" height="780" fill="url(#a)"/><rect y="1300" width="${W}" height="${H - 1300}" fill="url(#b)"/>` });
    const f = T.fit(tx.hero.head, { weight: 900, maxW: 960, maxLines: 2, max: 124, min: 64 });
    const y0 = 250 + f.size * 0.74;
    let svg = T.paths(f.lines, { size: f.size, weight: 900, x: W / 2, y: y0, fill: '#ffffff', lineHeight: 1.04 });
    const sub = tx.hero.sub;
    if (sub) { const g = T.fit(sub, { weight: 600, maxW: 900, maxLines: 2, max: 50, min: 36 }); svg += T.paths(g.lines, { size: g.size, weight: 600, x: W / 2, y: y0 + (f.lines.length - 1) * f.size * 1.04 + 84, fill: '#ffffff', lineHeight: 1.2 }); }
    L.push({ at: 0.15, svg: shadowed(svg) });
    if (price) L.push({ at: 1.1, svg: shadowed(pill({ text: price, cy: Math.max(1480, Math.min(1630, Math.round((box.y + box.h) * H + 110))), accent, size: 96, weight: 900, padX: 64, padY: 34 })) });
  } else if (kind === 'facts') {
    const bullets = tx.facts?.bullets || [];
    const f = T.fit(tx.facts?.title || 'Lo que tienes que saber', { weight: 900, maxW: 880, maxLines: 2, max: 88, min: 52 });
    const rows = bullets.map((b) => T.fit(b, { weight: 700, maxW: 750, maxLines: 2, max: 62, min: 42 }));
    const hT = f.lines.length * f.size * 1.08, rowH = (r) => r.lines.length * r.size * 1.16 + 64;
    const total = 46 + hT + 40 + rows.reduce((a, r) => a + rowH(r), 0);
    let y = Math.max(300, (H - total) / 2 - 30);
    L.push({ at: 0.1, svg: `<rect x="100" y="${y}" width="120" height="12" rx="6" fill="${accent}"/>` + T.paths(f.lines, { size: f.size, weight: 900, x: 100, y: y + 46 + f.size * 0.78, anchor: 'start', fill: '#ffffff' }) });
    y += 46 + hT + 40;
    rows.forEach((r, k) => {
      const cy = y + rowH(r) / 2, ty = cy - (r.lines.length - 1) * r.size * 1.16 / 2 + r.size * 0.36;
      L.push({ at: 0.35 + 0.22 * k, svg: `<rect x="100" y="${y}" width="880" height="2" fill="#ffffff" fill-opacity="0.22"/><circle cx="134" cy="${cy}" r="34" fill="${accent}"/><path d="M118 ${cy + 1} l11 12 l22 -25" stroke="${onColor(accent)}" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
        T.paths(r.lines, { size: r.size, weight: 700, x: 200, y: ty, anchor: 'start', fill: '#ffffff', lineHeight: 1.16 }) });
      y += rowH(r);
    });
  } else {
    L.push({ at: null, svg: vgrad('c', 800, 1200, 0, 0.86) + `<rect y="800" width="${W}" height="400" fill="url(#c)"/><rect y="1200" width="${W}" height="${H - 1200}" fill="#000" fill-opacity="0.86"/>` });
    const call = tx.cta.call;
    let y = 1330;
    if (price) {
      const f = T.fit(price, { weight: 900, maxW: 940, maxLines: 1, max: 220, min: 80 });
      L.push({ at: 0.12, svg: T.paths(f.lines, { size: f.size, weight: 900, x: W / 2, y, fill: '#ffffff' }) });
      y += 130;
    } else y -= 80;
    L.push({ at: 0.4, svg: pill({ text: call, cy: y, accent, size: 68, weight: 800, padX: 70, padY: 36 }) });
    const sub = tx.cta.sub;
    if (sub) { const g = T.fit(sub, { weight: 600, maxW: 900, maxLines: 2, max: 48, min: 36 }); L.push({ at: 0.65, svg: T.paths(g.lines, { size: g.size, weight: 600, x: W / 2, y: y + 136, fill: '#ffffff', lineHeight: 1.22 }) }); }
  }
  return L;
}

// bg: { clip } (video) o { still, z: [z0, z1], cx, cy } (imagen W×H con acercamiento subpíxel alrededor de cx, cy).
async function studioScene({ name, dir, bg, layers, dur }) {
  const files = [];
  for (let k = 0; k < layers.length; k++) {
    const p = path.join(dir, `${name}_t${k}.png`);
    await sharp(Buffer.from(svgWrap(layers[k].svg))).png({ compressionLevel: 2 }).toFile(p);
    files.push(p);
  }
  const D = dur.toFixed(3);
  const still = (n) => `[${n}:v]loop=loop=-1:size=1:start=0,setpts=N/(${SF}*TB),format=rgba`;
  let fg;
  if (bg.clip) fg = `[0:v]fps=${SF},scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},tpad=stop_mode=clone:stop_duration=2,format=yuv420p[v0];`;
  else {
    const [z0, z1] = bg.z, Z = `(${z0}+(${z1 - z0})*(on/${(SF * dur).toFixed(3)}))`;
    const sx = (X) => `'(${X}-${bg.cx.toFixed(2)})/${Z}+${bg.cx.toFixed(2)}'`, sy = (Y) => `'(${Y}-${bg.cy.toFixed(2)})/${Z}+${bg.cy.toFixed(2)}'`;
    fg = `[0:v]loop=loop=-1:size=1:start=0,setpts=N/(${SF}*TB),format=yuv444p,perspective=x0=${sx(0)}:y0=${sy(0)}:x1=${sx('W')}:y1=${sy(0)}:x2=${sx(0)}:y2=${sy('H')}:x3=${sx('W')}:y3=${sy('H')}:interpolation=cubic:sense=source:eval=frame,format=yuv420p[v0];`;
  }
  layers.forEach((l, k) => {
    if (l.at == null) fg += `${still(k + 1)}[t${k}];[v${k}][t${k}]overlay=0:0[v${k + 1}];`;
    else fg += `${still(k + 1)},fade=t=in:st=${l.at.toFixed(2)}:d=0.3:alpha=1[t${k}];[v${k}][t${k}]overlay=x=0:y='30*pow(1-clip((t-${l.at.toFixed(2)})/0.4,0,1),3)':eval=frame[v${k + 1}];`;
  });
  fg += `[v${layers.length}]format=yuv420p[out]`;
  const out = path.join(dir, `${name}.mp4`);
  await run(['-i', bg.clip || bg.still, ...files.flatMap((p) => ['-i', p]), '-filter_complex', fg, '-map', '[out]', '-t', D, '-r', String(SF), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', out]);
  return out;
}

// studioPath: imagen de estudio verificada (cualquier tamaño 9:16). heroClip: clip de Veo verificado, o nada.
// itemBox: caja del artículo en la imagen de estudio (0..1), la que midió el verificador.
export async function renderStudio({ plan, studioPath, heroClip, itemBox, workDir, outPath }) {
  const t0 = Date.now();
  await mkdir(workDir, { recursive: true });
  const box = itemBox || { x: 0.2, y: 0.3, w: 0.6, h: 0.4 };
  const bx = box.x + box.w / 2, by = box.y + box.h / 2;
  const base = path.join(workDir, 'estudio_base.png'), soft = path.join(workDir, 'estudio_suave.png'), close = path.join(workDir, 'estudio_cierre.png');
  await sharp(studioPath).resize(W, H, { fit: 'cover' }).png({ compressionLevel: 2 }).toFile(base);
  // Datos: misma imagen, desenfocada y oscurecida (el ambiente sigue, el texto manda).
  await sharp(base).blur(22).modulate({ brightness: 0.5, saturation: 0.9 }).png({ compressionLevel: 2 }).toFile(soft);
  // Cierre: se acerca y se sube el artículo al tercio superior para dejar la mitad de abajo al precio.
  const Z = Math.max(1, Math.min(0.64 / Math.max(0.2, 1 - by), 0.92 / box.w, 1.3));
  const zw = Math.round(W * Z), zh = Math.round(H * Z);
  const top = Math.max(0, Math.min(zh - H, Math.round(H * (by * Z - 0.36)))), left = Math.max(0, Math.min(zw - W, Math.round(bx * zw - W / 2)));
  await sharp(studioPath).resize(zw, zh, { fit: 'cover' }).extract({ left, top, width: W, height: H }).png({ compressionLevel: 2 }).toFile(close);
  return threeScenes({ plan, base, soft, close, box, heroClip, heroCenter: { x: bx * W, y: by * H }, closeCenter: { x: bx * zw - left, y: by * zh - top }, workDir, outPath, t0 });
}

// TERCER CAMINO: la foto ORIGINAL a cuadro completo, sin recortar ni redibujar nada. Se usa cuando la foto de estudio no pasó
// y el recorte automático tampoco sirve (trae objetos vecinos, mutila el artículo o lo deja diminuto). La foto entera se coloca
// sobre un relleno hecho con ella misma, muy desenfocada, para completar el 9:16; los rótulos van encima. Fiel por construcción.
async function fullFrame(imagePath, out, { maxH, cy }) {
  const src = await sharp(imagePath).rotate().toBuffer();
  const fg = await sharp(src).resize(W, maxH, { fit: 'inside' }).png({ compressionLevel: 2 }).toBuffer({ resolveWithObject: true });
  const left = Math.round((W - fg.info.width) / 2), top = Math.max(0, Math.min(H - fg.info.height, Math.round(cy - fg.info.height / 2)));
  const bg = await sharp(src).resize(W, H, { fit: 'cover' }).blur(40).modulate({ brightness: 0.72, saturation: 0.9 }).toBuffer();
  await sharp(bg).composite([{ input: fg.data, left, top }]).png({ compressionLevel: 2 }).toFile(out);
  return { x: left / W, y: top / H, w: fg.info.width / W, h: fg.info.height / H };
}
export async function renderOriginal({ plan, imagePath, workDir, outPath }) {
  const t0 = Date.now();
  await mkdir(workDir, { recursive: true });
  const base = path.join(workDir, 'original_base.png'), soft = path.join(workDir, 'original_suave.png'), close = path.join(workDir, 'original_cierre.png');
  // Primera escena: la foto entera, tan grande como quepa sin cortarla. Cierre: la foto entera en la mitad de arriba; el precio abajo.
  const box = await fullFrame(imagePath, base, { maxH: 1500, cy: 1000 });
  const cbox = await fullFrame(imagePath, close, { maxH: 820, cy: 590 });
  await sharp(base).blur(22).modulate({ brightness: 0.5, saturation: 0.9 }).png({ compressionLevel: 2 }).toFile(soft);
  const c = (b) => ({ x: (b.x + b.w / 2) * W, y: (b.y + b.h / 2) * H });
  const r = await threeScenes({ plan, base, soft, close, box, heroClip: null, heroCenter: c(box), closeCenter: c(cbox), heroZoom: [1.0, 1.05], workDir, outPath, t0 });
  return { ...r, hero: 'foto original a cuadro completo', photo_box: box };
}

async function threeScenes({ plan, base, soft, close, box, heroClip, heroCenter, closeCenter, heroZoom = [1.0, 1.09], workDir, outPath, t0 }) {
  const accent = brightAccent(plan.accent_color);
  const hasFacts = !!studioTexts(plan).facts;
  const parts = [
    { name: 'e0_hero', dur: 4, bg: heroClip ? { clip: heroClip } : { still: base, z: heroZoom, cx: heroCenter.x, cy: heroCenter.y }, layers: studioLayers('hero', plan, accent, box) },
    ...(hasFacts ? [{ name: 'e1_datos', dur: 2.8, bg: { still: soft, z: [1.08, 1.02], cx: W / 2, cy: H / 2 }, layers: studioLayers('facts', plan, accent) }] : []),
    { name: 'e2_cierre', dur: hasFacts ? 3.2 : 4, bg: { still: close, z: [1.0, 1.05], cx: closeCenter.x, cy: closeCenter.y }, layers: studioLayers('cta', plan, accent) },
  ];
  const files = await Promise.all(parts.map((p, i) => studioScene({ ...p, dir: workDir, dur: p.dur + (i < parts.length - 1 ? XF : 0) })));
  const total = await joinScenes(files, parts.map((p) => p.dur), outPath, SF);
  const poster = outPath.replace(/\.mp4$/, '.jpg');
  await run(['-ss', '2.5', '-i', outPath, '-frames:v', '1', '-q:v', '3', poster]);
  return { path: outPath, poster, duration: total, width: W, height: H, fps: SF, scenes: parts.map((p) => ({ type: p.name.split('_')[1], duration: p.dur })), hero: heroClip ? 'clip' : 'imagen fija con movimiento de cámara', ms: Date.now() - t0 };
}
