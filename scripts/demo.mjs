// Caso de prueba reproducible: node scripts/demo.mjs [carpeta de muestra]
// La muestra tiene foto.jpg y caso.json { seller_text, answers }.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { start, finish } from '../src/pipeline.mjs';

const dir = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) || 'samples/raquetas');
const caso = JSON.parse(await readFile(path.join(dir, 'caso.json'), 'utf8'));
const workDir = path.resolve('out', path.basename(dir));
const log = (m) => console.log('·', m);

const reuse = process.argv.includes('--reuse');
const state = reuse ? JSON.parse(await readFile(path.join(workDir, 'analysis.json'), 'utf8')) : await start({ imagePath: path.join(dir, 'foto.jpg'), sellerText: caso.seller_text, workDir, log });
const a = state.analysis;
console.log(`\nVE: ${a.item_name_guess} (${a.items_count_visible}) — foto ${a.photo_quality.score}/5${a.photo_quality.retake_tip ? ' · tip: ' + a.photo_quality.retake_tip : ''}`);
console.log('HECHOS DEL VENDEDOR:', a.seller_facts);
const answers = {};
for (const q of a.questions) {
  // El caso trae respuestas por palabras clave: el agente decide qué preguntar en cada corrida.
  const hay = (q.id + ' ' + q.question).toLowerCase();
  answers[q.id] = (caso.answers || []).find((a) => a.match.some((k) => hay.includes(k)))?.answer;
  console.log(`PREGUNTA [${q.id}]: ${q.question}  →  ${answers[q.id] ?? '(sin respuesta)'}`);
}
// Respuestas del caso que no empataron por id se pasan como hechos sueltos.
const extra = caso.extra_facts || [];
state.analysis.seller_facts.push(...extra);

let planOverride;
if (process.argv.includes('--replay')) planOverride = JSON.parse(await readFile(path.join(workDir, 'result.json'), 'utf8')).plan;
const r = await finish(state, answers, { log, planOverride });
console.log('\nDECISIONES DEL AGENTE:');
r.plan.decisions.forEach((d) => console.log('  –', d));
console.log('\nESCENAS:');
r.plan.scenes.forEach((s, i) => console.log(`  ${i + 1}. ${s.type} ${s.duration}s ${s.motion} | ${s.title} | ${s.subtitle} ${s.bullets.join(' / ')}`));
console.log(`\nFACT-CHECK: ${r.fact_check.ok ? 'OK' : JSON.stringify(r.fact_check.problems)}`);
console.log('TIEMPOS:', r.trace.map((t) => `${t.label} ${(t.ms / 1000).toFixed(1)}s`).join(' · '));
console.log(`\nVIDEO: ${r.video.path} (${r.video.duration}s)`);
