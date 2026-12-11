// Render determinista: foto real recortada + fondo de estudio + movimiento de cámara + texto.
// Todo con sharp + FFmpeg. Ningún píxel del artículo se genera con IA.
import sharp from 'sharp';
import ffmpegPath from 'ffmpeg-static';
import { spawn } from 'node:child_process';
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
  push_in: { z: [1.0, 1.1], dx: [0, 0] },
  pull_out: { z: [1.1, 1.0], dx: [0, 0] },
  pan_left: { z: [1.06, 1.06], dx: [45, -45] },
  pan_right: { z: [1.06, 1.06], dx: [-45, 45] },
  still: { z: [1.0, 1.03], dx: [0, 0] },
};

const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
const onColor = (hex) => (lum(hex) > 0.6 ? '#111111' : '#ffffff');
const svgWrap = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`;

function run(args) {
  return new Promise((res, rej) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg: ' + err.slice(-1500)))));
  });
}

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

// Capa del artículo (píxeles originales) + sombra suave, recortada a lo visible.
async function makeItemLayer({ cutoutPath, cut, itemW, zmax, zmin, focal, cx, cy, dxMax, shadow, out }) {
  const wmax = Math.round(itemW * zmax);
  const hmax = Math.round(wmax * cut.h / cut.w);
  const m = Math.round(wmax * 0.08);
  const item = await sharp(cutoutPath).resize(wmax, hmax, { fit: 'fill' }).png().toBuffer();
  const LW = wmax + 2 * m, LH = hmax + 2 * m;
  // Sombra: alfa del artículo, desenfocada, sobre lienzo negro transparente.
  const a1 = await sharp(item).extractChannel(3).toColourspace('b-w').raw().toBuffer();
  const canvas = Buffer.alloc(LW * LH);
  for (let y = 0; y < hmax; y++) a1.copy(canvas, (y + m) * LW + m, y * wmax, (y + 1) * wmax);
  const alpha = await sharp(canvas, { raw: { width: LW, height: LH, channels: 1 } }).blur(Math.max(4, wmax * 0.016)).linear(shadow, 0).toColourspace('b-w').raw().toBuffer();
  if (alpha.length !== LW * LH) throw new Error('sombra: canal inesperado');
  const shadowImg = await sharp({ create: { width: LW, height: LH, channels: 3, background: '#000000' } })
    .joinChannel(alpha, { raw: { width: LW, height: LH, channels: 1 } }).png().toBuffer();
  let fx = m + focal.x * wmax, fy = m + focal.y * hmax;
  const sMin = zmin / zmax, pad = 60 + dxMax;
  let left = Math.max(0, Math.floor(fx - (cx + pad) / sMin)), right = Math.min(LW, Math.ceil(fx + (W - cx + pad) / sMin));
  let top = Math.max(0, Math.floor(fy - (cy + pad) / sMin)), bottom = Math.min(LH, Math.ceil(fy + (H - cy + pad) / sMin));
  const full = await sharp({ create: { width: LW, height: LH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: shadowImg, left: 0, top: Math.round(wmax * 0.018) }, { input: item, left: m, top: m }]).png().toBuffer();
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

function textLayers(scene, plan, st) {
  const accent = plan.accent_color;
  const L = [];
  const title = T.clean(scene.title, 900), sub = T.clean(scene.subtitle, 500);
  if (scene.type === 'hero') {
    const f = T.fit(T.clean(plan.headline || scene.title, 900), { weight: 900, maxW: 940, maxLines: 2, max: 132, min: 60 });
    const y0 = 330;
    L.push(T.paths(f.lines, { size: f.size, weight: 900, x: W / 2, y: y0, fill: st.ink, lineHeight: 1.02 }));
    const yEnd = y0 + (f.lines.length - 1) * f.size * 1.02;
    if (sub) { const g = T.fit(sub, { weight: 500, maxW: 900, maxLines: 2, max: 46, min: 32 }); L.push(T.paths(g.lines, { size: g.size, weight: 500, x: W / 2, y: yEnd + 80, fill: st.sub, lineHeight: 1.2 })); }
    if (plan.price_label) L.push(pill({ text: plan.price_label, cy: 1500, accent, size: 84 }));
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
    for (const b of scene.bullets.slice(0, 4)) {
      const g = T.fit(T.clean(b, 600), { weight: 600, maxW: 800, maxLines: 1, max: 54, min: 34 });
      L.push(`<circle cx="134" cy="${y - 18}" r="22" fill="${accent}"/><path d="M123 ${y - 18} l8 9 l15 -17" stroke="${onColor(accent)}" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
        T.paths(g.lines, { size: g.size, weight: 600, x: 180, y, anchor: 'start', fill: st.ink }));
      y += 92;
    }
  } else if (scene.type === 'cta') {
    let y = 1250;
    if (plan.price_label) {
      const f = T.fit(T.clean(plan.price_label, 900), { weight: 900, maxW: 940, maxLines: 1, max: 150, min: 60 });
      L.push(T.paths(f.lines, { size: f.size, weight: 900, x: W / 2, y, fill: st.ink }));
      y += 150;
    }
    const same = (a, b) => a.replace(/\W/g, '').toLowerCase() === b.replace(/\W/g, '').toLowerCase();
    if (title && !same(title, plan.price_label || '')) { L.push(pill({ text: title, cy: y, accent, size: 62, weight: 800 })); y += 130; }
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
  return { itemW: fitW(960, 820), focal: { x: 0.5, y: 0.5 }, cx: W / 2, cy: 990 };
}

async function renderScene(scene, i, ctx, dur) {
  const { dir, plan, st } = ctx;
  const g = geometry(scene, ctx);
  const mo = MOTION[scene.motion] || MOTION.still;
  const [z0, z1] = mo.z, zmax = Math.max(z0, z1), zmin = Math.min(z0, z1);
  const layerPath = path.join(dir, `s${i}_item.png`);
  const lay = await makeItemLayer({ cutoutPath: ctx.cutoutPath, cut: ctx.cut, itemW: g.itemW, zmax, zmin, focal: g.focal, cx: g.cx, cy: g.cy, dxMax: Math.abs(mo.dx[0]), shadow: ctx.plate && scene.type === 'hero' ? 0.62 : st.shadow, out: layerPath });
  const texts = textLayers(scene, plan, st);
  // Sobre el lugar generado, un velo claro arriba para que el título se lea.
  if (ctx.plate && scene.type === 'hero') texts.unshift(`<defs><linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff8ef" stop-opacity="0.94"/><stop offset="0.78" stop-color="#fff8ef" stop-opacity="0.9"/><stop offset="1" stop-color="#fff8ef" stop-opacity="0"/></linearGradient></defs><rect x="0" y="0" width="${W}" height="700" fill="url(#v)"/>`);
  const textPaths = [];
  for (let k = 0; k < texts.length; k++) {
    const p = path.join(dir, `s${i}_t${k}.png`);
    await sharp(Buffer.from(svgWrap(texts[k]))).png({ compressionLevel: 2 }).toFile(p);
    textPaths.push(p);
  }
  const D = dur.toFixed(3);
  const P = `(t/${D})`;
  const S = `((${z0}+(${z1 - z0})*${P})/${zmax})`;
  const DX = `(${mo.dx[0]}+(${mo.dx[1] - mo.dx[0]})*${P})`;
  const still = (n) => `[${n}:v]loop=loop=-1:size=1:start=0,setpts=N/(${FPS}*TB),format=rgba`;
  const live = ctx.plate && scene.type === 'hero'; // el lugar generado se ve nítido y en movimiento en la primera escena
  const bgChain = live
    ? `[0:v]fps=${FPS},scale=1180:2098:force_original_aspect_ratio=increase,crop=1180:2098,crop=${W}:${H}:x=50:y=89,format=yuv420p[bg];`
    : `${still(0)},crop=${W}:${H}:x='50+${i % 2 ? -1 : 1}*30*${P}':y='89+20*${P}',format=yuv420p[bg];`;
  let fg = bgChain +
    `${still(1)},scale=w='2*trunc(${lay.lw}*${S}/2)':h='2*trunc(${lay.lh}*${S}/2)':eval=frame:flags=bicubic[it];` +
    `[bg][it]overlay=x='${g.cx}+${DX}-${lay.fx.toFixed(1)}*${S}':y='${g.cy}-${lay.fy.toFixed(1)}*${S}':eval=frame[v0];`;
  textPaths.forEach((_, k) => {
    const at = (0.12 + 0.16 * k).toFixed(2);
    fg += `${still(k + 2)},fade=t=in:st=${at}:d=0.3:alpha=1[t${k}];[v${k}][t${k}]overlay=x=0:y='26*pow(1-clip((t-${at})/0.35,0,1),3)':eval=frame[v${k + 1}];`;
  });
  fg += `[v${textPaths.length}]format=yuv420p[out]`;
  const out = path.join(dir, `s${i}.mp4`);
  await run([...(live ? ['-stream_loop', '-1', '-i', ctx.plate] : ['-i', ctx.bgPath]), '-i', layerPath, ...textPaths.flatMap((p) => ['-i', p]), '-filter_complex', fg, '-map', '[out]', '-t', D, '-r', String(FPS), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', out]);
  return out;
}

export async function render({ plan, analysis, cutoutInfo, workDir, outPath, plate }) {
  const t0 = Date.now();
  await mkdir(workDir, { recursive: true });
  const st = STYLES[plan.background_style] || STYLES.warm_studio;
  const bgPath = path.join(workDir, 'bg.png');
  if (plate) await makePlateBackground(plate, bgPath); // mismo ambiente, suave, para las escenas con texto
  else await makeBackground(plan.background_style in STYLES ? plan.background_style : 'warm_studio', plan.accent_color, bgPath);
  const meta = await sharp(cutoutInfo.path).metadata();
  const ctx = { dir: workDir, plan, st, bgPath, plate, cutoutPath: cutoutInfo.path, cut: cutoutInfo.bbox, src: cutoutInfo.source, nativeW: meta.width, regions: analysis.detail_regions };
  const scenes = plan.scenes;
  const durs = scenes.map((s, i) => s.duration + (i < scenes.length - 1 ? XF : 0));
  const files = await Promise.all(scenes.map((s, i) => renderScene(s, i, ctx, durs[i])));

  // Unión con fundidos cortos + pista de audio silenciosa (compatibilidad al subir).
  let fg = '', last = '[0:v]', offset = 0;
  for (let i = 1; i < files.length; i++) {
    offset += scenes[i - 1].duration;
    fg += `${last}[${i}:v]xfade=transition=fade:duration=${XF}:offset=${offset.toFixed(3)}[x${i}];`;
    last = `[x${i}]`;
  }
  const total = scenes.reduce((a, s) => a + s.duration, 0);
  const args = files.flatMap((f) => ['-i', f]);
  args.push('-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  if (fg) args.push('-filter_complex', fg.replace(/;$/, ''), '-map', last);
  else args.push('-map', '0:v');
  args.push('-map', `${files.length}:a`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-t', total.toFixed(3), outPath);
  await run(args);
  const poster = outPath.replace(/\.mp4$/, '.jpg');
  await run(['-ss', '1.2', '-i', outPath, '-frames:v', '1', '-q:v', '3', poster]);
  return { path: outPath, poster, duration: total, width: W, height: H, fps: FPS, ms: Date.now() - t0 };
}
