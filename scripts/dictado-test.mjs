// Prueba del dictado: audios en español de México con ruido y frases cortadas → texto.
//   node --env-file=.env scripts/dictado-test.mjs [audio1 audio2 …] [--compare gemini-transcribe-1]
// Sin audios genera unos de prueba con voces del sistema (macOS `say`) + ruido de fondo.
// Para la prueba real: graba notas de voz en el celular y pásalas como argumentos.
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import { transcribe } from '../src/transcribe.mjs';

const args = process.argv.slice(2);
const ci = args.indexOf('--compare');
const compare = ci >= 0 ? args[ci + 1] : null;
const files = args.filter((a, i) => !a.startsWith('--') && (ci < 0 || i !== ci + 1));
const out = path.resolve('out/dictado');
await mkdir(out, { recursive: true });

const CASOS = [
  { id: 'velas-ruido', voz: 'Paulina', ruido: 0.05, dicho: 'Vendo velas de soya, este... a ciento cincuenta pesos cada una. Entrego en Zapopan, por... por Plaza del Sol.' },
  { id: 'licuadora-calle', voz: 'Grandma (Spanish (Mexico))', ruido: 0.12, corte: 0.35, dicho: 'Hola, quiero vender mi licuadora, es Oster, tiene como dos años pero jala bien, nomás el vaso tiene un rayoncito. La doy en cuatrocientos, o lo menos trescientos cincuenta.' },
  { id: 'bici-rapido', voz: 'Rocko (Spanish (Mexico))', ruido: 0.08, rate: 230, dicho: 'Bici de montaña rodada veintiséis, la usé poquito, le cambié las llantas en marzo. Dos mil ochocientos, no hago envíos, se entrega en Tlaquepaque.' },
];
const dichos = {};
if (!files.length) {
  for (const c of CASOS) {
    const aiff = path.join(out, c.id + '.aiff');
    const m4a = path.join(out, c.id + '.m4a');
    execFileSync('say', ['-v', c.voz, '-r', String(c.rate || 175), '-o', aiff, c.dicho]);
    // Ruido rosa de fondo, calidad de nota de voz (mono, 16 kHz, 24 kbps) y, si aplica, inicio cortado.
    const pre = c.corte ? ['-ss', String(c.corte)] : [];
    execFileSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...pre, '-i', aiff, '-f', 'lavfi', '-i', `anoisesrc=color=pink:amplitude=${c.ruido}`,
      '-filter_complex', '[0:a][1:a]amix=inputs=2:duration=first:normalize=0[a]', '-map', '[a]', '-ac', '1', '-ar', '16000', '-b:a', '24k', m4a]);
    files.push(m4a);
    dichos[m4a] = c.dicho;
  }
}
function secs(f) {
  const r = spawnSync(ffmpegPath, ['-hide_banner', '-i', f], { encoding: 'utf8' });
  const m = String(r.stderr).match(/Duration: (\d+):(\d+):([\d.]+)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}
// Precio público de Gemini 4 Hydrogen en Vertex (global, consultado 10-dic-2026): USD por millón de tokens.
const PRICE = { in: 1.5, out: 7.5 };
const rows = [];
for (const f of files) {
  const dur = secs(f);
  const models = compare ? [null, compare] : [null];
  for (const model of models) {
    try {
      const t = await transcribe(f, model ? { model, loc: 'us' } : {});
      const u = t.usage || {};
      const tout = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
      const cost = ((u.promptTokenCount || 0) * PRICE.in + tout * PRICE.out) / 1e6;
      rows.push({ audio: path.basename(f), seconds: Number(dur.toFixed(1)), model: t.model, ms: t.ms, tokens_in: u.promptTokenCount, tokens_out: tout, cost_usd: model ? null : Number(cost.toFixed(5)), dicho: dichos[f], transcrito: t.text });
    } catch (e) {
      rows.push({ audio: path.basename(f), model: model || 'default', error: e.message.slice(0, 300) });
    }
  }
}
await writeFile(path.join(out, 'dictado-test.json'), JSON.stringify(rows, null, 2));
for (const r of rows) {
  const head = r.error ? `ERROR ${r.error}` : `${(r.ms / 1000).toFixed(1)} s · ${r.tokens_in}+${r.tokens_out} tokens` + (r.cost_usd != null ? ` · US$${r.cost_usd}` : '');
  console.log(`\n${r.audio} (${r.seconds ?? '?'} s) · ${r.model} · ${head}`);
  if (r.dicho) console.log('  dicho:     ', r.dicho);
  if (r.transcrito) console.log('  transcrito:', r.transcrito);
}
