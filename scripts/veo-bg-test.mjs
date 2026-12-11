// Veo SOLO para el fondo: genera un escenario vacío (luz, superficie, ambiente) y encima
// se compone el artículo real recortado. El artículo nunca pasa por el modelo: fidelidad por construcción.
// Requiere haber corrido antes `scripts/demo.mjs` del mismo caso (usa out/<caso>/analysis.json y el recorte).
//   node --env-file=.env scripts/veo-bg-test.mjs samples/velas [--tier lite] [--seconds 4] [--reuse]
import { readFile, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import sharp from 'sharp';
import ffmpegPath from 'ffmpeg-static';
import { animate } from '../src/veo.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const dir = path.resolve(args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--')) || 'samples/velas');
const caso = JSON.parse(await readFile(path.join(dir, 'caso.json'), 'utf8'));
const work = path.resolve('out', caso.foto ? path.parse(caso.foto).name : path.basename(dir));
const out = path.join(work, 'veo-bg');
await mkdir(out, { recursive: true });
const tier = opt('tier', 'lite'), seconds = Number(opt('seconds', 4));
const state = JSON.parse(await readFile(path.join(work, 'analysis.json'), 'utf8'));
const ff = (argv) => new Promise((res, rej) => { const p = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...argv]); let e = ''; p.stderr.on('data', (d) => (e += d)); p.on('close', (c) => (c ? rej(new Error(e.slice(-800))) : res())); });

// 1. Fondo: escenario vacío. En producto real el estilo lo decide el plan creativo; aquí va fijo para la prueba.
const plate = path.join(out, `plate-${tier}.mp4`);
const planned = await readFile(path.join(work, 'result.json'), 'utf8').then((t) => JSON.parse(t).plan.scene, () => null);
if (planned) console.log('Escena decidida por el agente:', planned.setting);
const PROMPT = opt('prompt', planned?.veo_prompt ? planned.veo_prompt + ' Locked-off static camera. The center is completely empty: no objects, no products, no text, no people.' : 'Empty rustic light wooden table top seen from about 45 degrees above, filling the lower two thirds of the frame. Softly blurred cozy autumn background in the upper third with warm bokeh lights. Warm afternoon sunlight slowly drifting across the table, tiny dust particles floating in the light. Locked-off static camera, no camera movement. The center of the table is completely empty: no objects, no products, no candles, no text, no people, no hands.');
let veo = { ms: 0, reused: true };
const exists = await access(plate).then(() => true, () => false);
if (!(args.includes('--reuse') && exists)) veo = await animate({ prompt: PROMPT, tier, seconds, outPath: plate, negative: 'objects on the table, product, candle, jar, text, letters, watermark, people, hands, camera movement, zoom' });

// 2. Artículo real (borde suavizado; RGB intacto) + sombra de contacto.
const W = 1080, H = 1920, iw = 800;
const raw = await sharp(state.cutout.path).resize({ width: iw }).png().toBuffer();
const { height: ih } = await sharp(raw).metadata();
const alpha = await sharp(await sharp(raw).extractChannel(3).toBuffer()).blur(5).linear(1.6, -0.3 * 255).toBuffer();
const rgb = await sharp(raw).removeAlpha().png().toBuffer();
const P = 120, left = Math.round((W - iw) / 2), top = Math.round(H * 0.60 - ih / 2);
const soft = await sharp({ create: { width: iw + 2 * P, height: ih + 2 * P, channels: 3, background: '#1e140a' } })
  .joinChannel(await sharp(alpha).linear(0.5, 0).extend({ top: P, bottom: P, left: P, right: P, background: '#000000' }).toBuffer()).blur(36).png().toBuffer();
const contact = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${iw + 2 * P}" height="240"><defs><radialGradient id="g"><stop offset="0" stop-color="#140c05" stop-opacity="0.7"/><stop offset="1" stop-color="#140c05" stop-opacity="0"/></radialGradient></defs><ellipse cx="${(iw + 2 * P) / 2}" cy="120" rx="${iw * 0.46}" ry="95" fill="url(#g)"/></svg>`);
const layer = path.join(out, 'layer.png');
await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([
  { input: contact, left: left - P, top: top + ih - 150 },
  { input: soft, left: left - P, top: top - P + 30 },
  { input: await sharp(rgb).joinChannel(alpha).png().toBuffer(), left, top },
]).png().toFile(layer);

// 3. Composición + acercamiento suave de TODO el cuadro (el artículo y el fondo se mueven juntos).
const final = path.join(out, `final-${tier}.mp4`);
const t0 = Date.now();
await ff(['-i', plate, '-loop', '1', '-i', layer, '-filter_complex',
  `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}[bg];[bg][1:v]overlay=0:0:shortest=1[c];` +
  `[c]scale=w='2*trunc(${W}*(1+0.07*t/${seconds})/2)':h=-2:eval=frame,crop=${W}:${H}:(iw-${W})/2:(ih-${H})*0.62[v]`,
  '-map', '[v]', '-t', String(seconds), '-r', '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', final]);
const sheet = path.join(out, `sheet-${tier}.jpg`);
await ff(['-i', final, '-vf', `fps=3/${seconds},scale=360:-1,tile=3x1`, '-frames:v', '1', sheet]);
await ff(['-i', plate, '-vf', `fps=3/${seconds},scale=360:-1,tile=3x1`, '-frames:v', '1', path.join(out, `plate-${tier}.jpg`)]);
console.log(JSON.stringify({ tier, veo_ms: veo.ms, compose_ms: Date.now() - t0, final, sheet }, null, 1));
