// Verificador de fidelidad: mide con números (no con opinión de un modelo) que el artículo
// del video sea el de la foto. Un juez visual ya nos falló una vez; la proporción no miente.
import path from 'node:path';
import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';
import { cutout } from './cutout.mjs';

const TOL = 0.08; // cambio máximo de proporción alto/ancho

// 1. ¿El recorte salió completo? (artículo cortado por el borde de la foto, o recorte vacío/gigante)
export function checkCutout(cut) {
  const { bbox: b, source: s, coverage } = cut;
  const edges = [];
  if (b.x <= 1) edges.push('izquierdo');
  if (b.y <= 1) edges.push('superior');
  if (b.x + b.w >= s.width - 1) edges.push('derecho');
  if (b.y + b.h >= s.height - 1) edges.push('inferior');
  const problems = [];
  if (edges.length) problems.push(`el artículo toca el borde ${edges.join(' y ')} de la foto: puede estar cortado`);
  if (coverage < 0.03) problems.push('el artículo ocupa muy poco de la foto');
  if (coverage > 0.85) problems.push('no se distingue el artículo del fondo');
  return { ok: problems.length === 0, coverage, ratio: +(b.h / b.w).toFixed(3), problems };
}

// 2. ¿El artículo conserva su forma en el video? Recorta el artículo en un cuadro y compara proporción.
export async function checkFrame({ videoPath, at, refRatio, workDir, name = 'fidelidad' }) {
  const t0 = Date.now();
  const frame = path.join(workDir, `${name}_cuadro.jpg`);
  await new Promise((res, rej) => { const p = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(at), '-i', videoPath, '-frames:v', '1', '-q:v', '2', frame]); p.on('close', (c) => (c ? rej(new Error('ffmpeg ' + c)) : res())); });
  const c = await cutout(frame, path.join(workDir, `${name}_recorte.png`));
  const ratio = await mainBlobRatio(c.path); // solo el artículo: los textos del video quedan fuera
  const change = ratio / refRatio - 1;
  return { ok: Math.abs(change) <= TOL, ref_ratio: +refRatio.toFixed(3), video_ratio: +ratio.toFixed(3), change_pct: +(change * 100).toFixed(1), tolerance_pct: TOL * 100, at, ms: Date.now() - t0 };
}

// Proporción alto/ancho de la mancha más grande del recorte (el artículo), ignorando textos o botones sueltos.
async function mainBlobRatio(pngPath) {
  const { data, info } = await sharp(pngPath).extractChannel(3).resize({ width: 240 }).raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, seen = new Uint8Array(W * H);
  let best = null;
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || data[i] < 128) continue;
    let n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
    const stack = [i]; seen[i] = 1;
    while (stack.length) {
      const p = stack.pop(), x = p % W, y = (p / W) | 0; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) if (q >= 0 && q < W * H && !seen[q] && data[q] >= 128) { seen[q] = 1; stack.push(q); }
    }
    if (!best || n > best.n) best = { n, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  if (!best) throw new Error('no encontré el artículo en el cuadro');
  return best.h / best.w;
}
