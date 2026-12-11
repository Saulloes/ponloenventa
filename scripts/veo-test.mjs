// Prueba de Veo sobre un caso ya renderizado (después de `scripts/demo.mjs`):
//   node --env-file=.env scripts/veo-test.mjs samples/velas [--seconds 4] [--tiers lite,fast] [--no-raw]
// - "nuestro": Veo anima NUESTRA composición (píxeles reales del artículo sobre fondo de estudio, sin texto).
// - "directo": control. Foto original + el texto del vendedor tal cual, como si lo pegara en Veo él mismo.
// Después un revisor (Gemini) compara cuadros del clip contra la referencia: ¿el artículo cambió?
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import sharp from 'sharp';
import ffmpegPath from 'ffmpeg-static';
import { animate } from '../src/veo.mjs';
import { askJSON } from '../src/llm.mjs';
import { cutout } from '../src/cutout.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const dir = path.resolve(args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--')) || 'samples/velas');
const caso = JSON.parse(await readFile(path.join(dir, 'caso.json'), 'utf8'));
const foto = path.join(dir, caso.foto || 'foto.jpg');
const work = path.resolve('out', caso.foto ? path.parse(caso.foto).name : path.basename(dir));
const out = path.join(work, 'veo');
await mkdir(out, { recursive: true });
const seconds = Number(opt('seconds', 4));
const tiers = opt('tiers', 'lite,fast').split(',');
const tag = opt('tag', '') ? '-' + opt('tag') : '';
const state = JSON.parse(await readFile(path.join(work, 'analysis.json'), 'utf8'));
const a = state.analysis;

// 1. Cuadro inicial: fondo de estudio + artículo recortado (píxeles reales) + sombra suave. Sin texto.
// El borde de la máscara se suaviza (los píxeles del artículo no cambian): un borde chueco
// hace que Veo "complete" el objeto a su manera.
const W = 1080, H = 1920;
const start = path.join(out, `start${tag}.png`);
const cutMeta = await sharp(state.cutout.path).metadata();
const ratio = cutMeta.height / cutMeta.width; // proporción real alto/ancho del artículo
{
  const bg = await sharp(path.join(work, 'render', 'bg.png')).resize(W, H, { fit: 'cover' }).png().toBuffer();
  const iw = 860;
  const raw = await sharp(state.cutout.path).resize({ width: iw }).png().toBuffer();
  const { height: ih } = await sharp(raw).metadata();
  const alpha0 = await sharp(raw).extractChannel(3).toBuffer();
  const alpha = await sharp(alpha0).blur(5).linear(1.6, -0.3 * 255).toBuffer(); // borde liso y firme
  const rgb = await sharp(raw).removeAlpha().png().toBuffer(); // sharp ordena removeAlpha después de joinChannel: va en dos pasos
  const item = await sharp(rgb).joinChannel(alpha).png().toBuffer();
  const P = 90; // margen para que la sombra difuminada no se corte
  const shadow = await sharp({ create: { width: iw + 2 * P, height: ih + 2 * P, channels: 3, background: '#3b2a1a' } })
    .joinChannel(await sharp(alpha).linear(0.42, 0).extend({ top: P, bottom: P, left: P, right: P, background: '#000000' }).toBuffer())
    .blur(30).png().toBuffer();
  const left = Math.round((W - iw) / 2), top = Math.round(H * 0.56 - ih / 2);
  await sharp(bg).composite([{ input: shadow, left: left - P, top: top - P + 40 }, { input: item, left, top }]).png().toFile(start);
}

if (args.includes('--frame-only')) { console.log('cuadro inicial:', start); process.exit(0); }
const shape = ratio < 0.95 ? 'wider than it is tall' : ratio > 1.05 ? 'taller than it is wide' : 'about as tall as it is wide';
const OURS = `Slow, smooth cinematic push-in toward a handmade candle in a glass jar, product video for a social media ad. ` +
  `The object is ${shape} (height to width ${ratio.toFixed(2)}): keep exactly these proportions, do not make it taller or reshape it. ` +
  `Warm soft studio light, a gentle light sweep moves across the glass, subtle floating dust in the light. Camera only: the object does not move. ` +
  `The candle, jar, colors, number and shape of the decorations, and the logo must stay exactly as in the first frame. Candles stay unlit. No text, no hands, no people.`;
const NEG = 'taller jar, reshaped container, changing the product, extra objects, melting, morphing, lit flame, text, letters, watermark, hands, people';

const jobs = [];
for (const t of tiers) jobs.push({ name: `nuestro-${t}${tag}`, tier: t, image: start, prompt: OURS, negative: NEG, ref: start });
if (!args.includes('--no-raw')) jobs.push({ name: `directo-${tiers[0]}${tag}`, tier: tiers[0], image: foto, prompt: caso.seller_text, ref: foto });

console.log(`Veo ${seconds}s: ${jobs.map((j) => j.name).join(', ')}…`);
const clips = await Promise.all(jobs.map(async (j) => {
  try { return { ...j, ...(await animate({ imagePath: j.image, prompt: j.prompt, negative: j.negative, tier: j.tier, seconds, outPath: path.join(out, j.name + '.mp4') })) }; }
  catch (e) { return { ...j, error: e.message.slice(0, 600) }; }
}));

// 2. Revisión de fidelidad: cuadros al inicio, a la mitad y al final contra la referencia.
const ff = (argv) => new Promise((res, rej) => { const p = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...argv]); p.on('close', (c) => (c ? rej(new Error('ffmpeg ' + c)) : res())); });
const JUDGE = {
  type: 'object',
  properties: {
    same_item: { type: 'boolean', description: 'true solo si en TODOS los cuadros el artículo es el mismo que en la referencia' },
    score: { type: 'integer', minimum: 1, maximum: 5, description: '5 = idéntico; 1 = otro artículo' },
    changes: { type: 'array', items: { type: 'string' }, description: 'Cada cambio concreto del artículo (forma, color, cantidad de piezas, logo, objetos nuevos o que desaparecen). Vacío si no hay.' },
    ad_quality: { type: 'integer', minimum: 1, maximum: 5, description: '¿Qué tan bien funciona como anuncio para detener el scroll? (luz, movimiento, limpieza)' },
    notes: { type: 'string' },
  },
  required: ['same_item', 'score', 'changes', 'ad_quality', 'notes'],
};
for (const c of clips) {
  if (c.error) continue;
  const frames = [];
  for (const [k, ts] of [0.4, seconds / 2, seconds - 0.2].entries()) {
    const f = path.join(out, `${c.name}_f${k}.jpg`);
    await ff(['-ss', String(ts), '-i', c.path, '-frames:v', '1', '-q:v', '3', f]);
    frames.push(f);
  }
  const j = await askJSON({
    label: 'veo-judge',
    schema: JUDGE,
    images: [c.ref, ...frames],
    system: 'Eres un revisor estricto de fidelidad para anuncios de productos. La PRIMERA imagen es la referencia real del artículo. Las demás son cuadros de un video generado. Compara SOLO el artículo (no el fondo ni la cámara). Cualquier cambio en forma o PROPORCIONES (más alto, más angosto, lados distintos), color, cantidad de piezas, texturas, logo o un objeto que aparece/desaparece cuenta como cambio.',
    prompt: `Artículo: ${a.item_name_guess}. Detalles reales: ${a.visible_details.join('; ')}. ¿El artículo se conserva en los cuadros 2 a ${frames.length + 1}?`,
  });
  c.judge = j.data; c.judge_tokens = j.meta.usage;
  // Revisión numérica: proporción de la silueta del artículo en el último cuadro vs la referencia.
  const refCut = await cutout(c.ref, path.join(out, `${c.name}_refcut.png`));
  const endCut = await cutout(frames.at(-1), path.join(out, `${c.name}_endcut.png`));
  const r0 = refCut.bbox.h / refCut.bbox.w, r1 = endCut.bbox.h / endCut.bbox.w;
  c.shape = { ref: +r0.toFixed(2), end: +r1.toFixed(2), change_pct: Math.round((r1 / r0 - 1) * 100) };
  c.shape.ok = Math.abs(c.shape.change_pct) <= 8;
  c.pass = c.judge.same_item && c.shape.ok;
  await sharp({ create: { width: 4 * 360, height: 640, channels: 3, background: '#000' } })
    .composite(await Promise.all([c.ref, ...frames].map(async (p, i) => ({ input: await sharp(p).resize(360, 640, { fit: 'contain', background: '#000' }).toBuffer(), left: i * 360, top: 0 }))))
    .jpeg({ quality: 80 }).toFile(path.join(out, `${c.name}_sheet.jpg`));
}

const summary = clips.map(({ name, model, seconds: s, ms, filtered, error, judge, shape, pass, prompt }) => ({ name, model, seconds: s, ms, filtered, error, pass, shape, judge, prompt }));
await writeFile(path.join(out, `veo-test${tag}.json`), JSON.stringify(summary, null, 2));
for (const c of summary) {
  console.log(`\n${c.name} (${c.model || ''}) ${c.ms ? (c.ms / 1000).toFixed(0) + 's' : ''}`);
  if (c.error) { console.log('  ERROR:', c.error); continue; }
  console.log(`  ${c.pass ? 'PASA' : 'NO PASA'} · juez ${c.judge.score}/5 ${c.judge.same_item ? 'mismo' : 'cambió'} · proporción ${c.shape.ref}→${c.shape.end} (${c.shape.change_pct}%) · anuncio ${c.judge.ad_quality}/5`);
  c.judge.changes.forEach((x) => console.log('  –', x));
  console.log('  ', c.judge.notes);
}
