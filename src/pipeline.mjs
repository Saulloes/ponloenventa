// Flujo completo: foto + lo que dijo el vendedor → (preguntas) → plan → MP4 + texto.
import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { analyze, plan as makePlan, checkFacts } from './agent.mjs';
import { cutout } from './cutout.mjs';
import { render } from './render.mjs';

// Paso 1: ver la foto, entender, decidir si hay que preguntar algo.
export async function start({ imagePath, sellerText, workDir, log = () => {} }) {
  await mkdir(workDir, { recursive: true });
  log('Viendo tu foto…');
  const [a, cut] = await Promise.all([
    analyze({ imagePath, sellerText }),
    cutout(imagePath, path.join(workDir, 'cutout.png'), { maxSide: 3200 }),
  ]);
  const state = { imagePath, sellerText, workDir, analysis: a.data, cutout: cut, trace: [a.meta, { label: 'cutout', ms: cut.ms, method: cut.method, cost_usd: 0 }] };
  await writeFile(path.join(workDir, 'analysis.json'), JSON.stringify(state, null, 2));
  return state;
}

// Paso 2: con las respuestas (si hubo preguntas), dirigir y renderizar.
export async function finish(state, answers = {}, { log = () => {}, planOverride } = {}) {
  const facts = [...state.analysis.seller_facts];
  for (const q of state.analysis.questions) if (answers[q.id]) facts.push(`${q.question} → ${answers[q.id]}`);
  log('Decidiendo cómo presentarlo…');
  let p = planOverride ? { data: planOverride, meta: { label: 'plan (reusado)', ms: 0 } } : await makePlan({ analysis: state.analysis, facts });
  let problems = checkFacts(p.data, facts);
  state.trace.push(p.meta);
  if (problems.length && !planOverride) {
    log('  cifras no confirmadas: ' + problems.map((x) => x.number).join(', '));
    // Un reintento: el plan usó cifras que el vendedor no dio.
    log('Revisando que no haya datos inventados…');
    p = await makePlan({ analysis: state.analysis, facts: [...facts, `(NOTA INTERNA: no uses estas cifras, no fueron confirmadas: ${problems.map((x) => x.number).join(', ')})`] });
    problems = checkFacts(p.data, facts);
    state.trace.push(p.meta);
  }
  log('Armando tu video…');
  const video = await render({ plan: p.data, analysis: state.analysis, cutoutInfo: state.cutout, workDir: path.join(state.workDir, 'render'), outPath: path.join(state.workDir, 'video.mp4') });
  state.trace.push({ label: 'render', ms: video.ms, method: 'sharp + ffmpeg', cost_usd: 0 });
  const result = { facts, plan: p.data, fact_check: { ok: problems.length === 0, problems }, video, trace: state.trace };
  await writeFile(path.join(state.workDir, 'result.json'), JSON.stringify(result, null, 2));
  await writeFile(path.join(state.workDir, 'publicacion.txt'), `${p.data.listing.marketplace_title}\n\n${p.data.listing.marketplace_description}\n\n— WhatsApp —\n${p.data.listing.whatsapp_message}\n`);
  return result;
}
