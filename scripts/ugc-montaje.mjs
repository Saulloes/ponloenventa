// Rehace SOLO el montaje (sharp + FFmpeg) de un video con personaje ya hecho. No llama a ningún modelo: no gasta.
// Sirve para revisar cambios del render (marca del negocio, subtítulos, cierre) sobre clips reales ya pagados.
//   node scripts/ugc-montaje.mjs out/ugc/ej-vela out/ugc/negocio-vela --negocio "Velas Luna" --logo ruta/logo.png
// Lee de la carpeta origen: result.json (textos ya verificados), ugc.json (guion, faceTop), analysis.json (foto) y ugc/clip_1.mp4.
// Deja en la carpeta destino: video.mp4, video.jpg y hoja.jpg (8 cuadros).
import { readFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import { renderUgc } from '../src/ugc-render.mjs';
import { prepareNegocio, logoPathOf } from '../src/negocio.mjs';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : undefined; };
const [src, dst] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--')).map((p) => path.resolve(p));
if (!src || !dst) { console.error('Uso: node scripts/ugc-montaje.mjs <carpeta origen> <carpeta destino> [--negocio "Nombre"] [--logo ruta]'); process.exit(1); }
const json = async (f) => JSON.parse(await readFile(path.join(src, f), 'utf8'));
const [r, u, a] = [await json('result.json'), await json('ugc.json'), await json('analysis.json')];
await mkdir(dst, { recursive: true });
const negocio = await prepareNegocio({ nombre: opt('negocio'), logoPath: opt('logo') && path.resolve(opt('logo')) }, dst);
for (const n of negocio?.notas || []) console.log('NOTA:', n);
const p = r.plan, cta = p.scenes.find((s) => s.type === 'cta') || {};
const video = await renderUgc({
  clipPath: path.join(src, 'ugc', 'clip_1.mp4'), photoPath: a.imagePath || null, script: u.guion, title: p.headline, price: p.price_label || '',
  call: r.video?.held ? cta.title : 'Manda mensaje', sub: cta.subtitle || '', accent: p.accent_color, faceTop: u.faceTop,
  negocio: negocio ? { nombre: negocio.nombre, logoPath: logoPathOf(negocio, dst) } : null, workDir: path.join(dst, 'render'), outPath: path.join(dst, 'video.mp4'),
});
const hoja = path.join(dst, 'hoja.jpg');
spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', video.path, '-vf', `fps=8/${video.duration.toFixed(2)},scale=360:-2,tile=8x1`, '-frames:v', '1', '-q:v', '3', hoja]);
console.log('VIDEO:', video.path, '\nHOJA:', hoja, '\nHABLA:', JSON.stringify(video.speech), 'MARCA:', JSON.stringify(video.marca || null));
