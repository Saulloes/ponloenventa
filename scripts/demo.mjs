// Caso de prueba reproducible: node scripts/demo.mjs [carpeta de muestra]
// La muestra tiene caso.json { foto?, seller_text } y la foto (foto.jpg si caso.foto no dice otra).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { start, finish } from '../src/pipeline.mjs';

const dir = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) || 'samples/raquetas');
const caso = JSON.parse(await readFile(path.join(dir, 'caso.json'), 'utf8'));
const foto = caso.foto || 'foto.jpg';
const workDir = path.resolve('out', caso.foto ? path.parse(foto).name : path.basename(dir));
const log = (m) => console.log('·', m);

const reuse = process.argv.includes('--reuse');
const state = reuse ? JSON.parse(await readFile(path.join(workDir, 'analysis.json'), 'utf8')) : await start({ imagePath: path.join(dir, foto), sellerText: caso.seller_text, audioPath: caso.audio ? path.join(dir, caso.audio) : undefined, workDir, log });
state.imagePath ||= path.join(dir, foto);
const a = state.analysis;
console.log(`\nVE: ${a.item_name_guess} (${a.items_count_visible}) — foto ${a.photo_quality.score}/5${a.photo_quality.retake_tip ? ' · tip: ' + a.photo_quality.retake_tip : ''}`);
console.log('HECHOS DEL VENDEDOR:', a.seller_facts);
if (a.seller_wishes?.length) console.log('PIDIÓ:', a.seller_wishes);
(a.tips || []).forEach((t) => console.log(`SUGERENCIA: ${t.tip} — ${t.why}`));

let planOverride;
if (process.argv.includes('--replay')) planOverride = JSON.parse(await readFile(path.join(workDir, 'result.json'), 'utf8')).plan;
const r = await finish(state, { log, planOverride, reusePlate: process.argv.includes('--replay') });
console.log('\nDECISIONES DEL AGENTE:');
r.plan.decisions.forEach((d) => console.log('  –', d));
console.log('\nESCENAS:');
r.plan.scenes.forEach((s, i) => console.log(`  ${i + 1}. ${s.type} ${s.duration}s ${s.motion} | ${s.title} | ${s.subtitle} ${s.bullets.join(' / ')}`));
console.log('\nBITÁCORA DE AGENTES:');
r.bitacora.forEach((b) => console.log(`  [${b.rol.split(':')[0]}]${b.ok === false ? ' ⚠' : ''} ${b.hizo}`));
console.log(`\nFACT-CHECK: ${r.fact_check.ok ? 'OK' : JSON.stringify(r.fact_check.problems)}`);
console.log('TIEMPOS:', r.trace.map((t) => `${t.label} ${(t.ms / 1000).toFixed(1)}s`).join(' · '));
console.log(`TOTAL: ${(r.trace.reduce((a, t) => a + (t.ms || 0), 0) / 1000).toFixed(0)} s · COSTO ESTIMADO: US$${r.trace.reduce((a, t) => a + (t.cost_usd || 0), 0).toFixed(3)} (${r.trace.filter((t) => t.cost_usd).map((t) => `${t.label} $${t.cost_usd}`).join(', ')})`);
if (!r.video) { console.log('\nNO SE ENTREGA: los textos no pasaron la revisión; no se hizo video.'); process.exit(2); }
// Hoja de cuadros para revisar el video de un vistazo: out/<caso>/sheet.jpg
const { default: ffmpegPath } = await import('ffmpeg-static');
const { spawnSync } = await import('node:child_process');
spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', r.video.path, '-vf', `fps=8/${r.video.duration.toFixed(2)},scale=360:-2,tile=8x1`, '-frames:v', '1', '-q:v', '3', path.join(workDir, 'sheet.jpg')]);
console.log('HOJA DE CUADROS:', path.join(workDir, 'sheet.jpg'));
console.log(r.entregable ? `\nVIDEO: ${r.video.path} (${r.video.duration.toFixed(1)}s)` : `\nNO SE ENTREGA: el video no pasó la revisión (queda en ${r.video.path} solo para diagnóstico).`);
if (!r.entregable) process.exitCode = 2;
