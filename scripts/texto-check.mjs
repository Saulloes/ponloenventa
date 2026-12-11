// LOTE DE SOLO TEXTO: analista + director + verificadores sobre samples/, sin estudio, sin Veo y sin render (cero imágenes, cero clips).
// Sirve para probar cambios en lo que se PUBLICA (cifras, afirmaciones, marca/modelo/especificación) sin gastar en imagen ni video.
//
//   node --env-file-if-exists=.env scripts/texto-check.mjs [--tag nombre] [--only a,b] [--concurrency 3]
//
// Por caso reporta los datos específicos (marca, modelo, material, talla…) que quedaron en los textos y si el vendedor los dijo.
// Resultado completo en out/eval/texto-<tag>/<caso>.json.
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, checkClaims, planTexts, unstatedTerms, checkUnstated } from '../src/agent.mjs';
import { direct } from '../src/pipeline.mjs';
import { llmCost } from '../src/costs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const only = opt('only', '').split(',').filter(Boolean);
const outDir = path.join(ROOT, 'out', 'eval', `texto-${opt('tag', 'prueba')}`);
const squash = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]+/g, '');

async function one(name) {
  const dir = path.join(ROOT, 'samples', name);
  const caso = JSON.parse(await readFile(path.join(dir, 'caso.json'), 'utf8'));
  if (!caso.foto && !(await readdir(dir)).includes('foto.jpg')) return { caso: name, omitido: 'sin foto' };
  const t0 = Date.now(), sellerText = caso.seller_text;
  const a = await analyze({ imagePath: path.join(dir, caso.foto || 'foto.jpg'), sellerText });
  const state = { analysis: a.data, sellerText, trace: [{ ...a.meta, cost_usd: llmCost(a.meta) }], bitacora: [] };
  const vetados = unstatedTerms(a.data, sellerText);
  const { p, problems, claims, omitidos } = await direct(state);
  // Revisión final, independiente, de lo que quedó publicado.
  const fin = await checkClaims({ planData: p.data, facts: a.data.seller_facts, sellerText });
  state.trace.push({ ...fin.meta, cost_usd: llmCost(fin.meta) });
  const datos = [...new Map(fin.data.claims.filter((c) => c.kind === 'dato').map((c) => [squash(c.phrase), { dato: c.phrase, respaldado: c.supported === true, literal: squash(sellerText).includes(squash(c.phrase)) }])).values()];
  const r = { caso: name, ms: Date.now() - t0, costo_usd: +state.trace.reduce((s, t) => s + (t.cost_usd || 0), 0).toFixed(4), llamadas: state.trace.length,
    vetados, vetados_publicados: checkUnstated(p.data, vetados), datos_publicados: datos, omitidos, cifras_sin_confirmar: problems, claims,
    textos: planTexts(p.data), decisiones: p.data.decisions, tips: a.data.tips, analysis: a.data, bitacora: state.bitacora };
  await writeFile(path.join(outDir, `${name}.json`), JSON.stringify(r, null, 2));
  return r;
}

await mkdir(outDir, { recursive: true });
const casos = (await readdir(path.join(ROOT, 'samples'), { withFileTypes: true })).filter((d) => d.isDirectory() && (!only.length || only.includes(d.name))).map((d) => d.name);
const results = [], queue = [...casos];
await Promise.all(Array.from({ length: +opt('concurrency', 3) }, async () => {
  for (let c; (c = queue.shift());) {
    try { results.push(await one(c)); } catch (e) { results.push({ caso: c, error: e.message.slice(0, 200) }); }
    console.error('·', c, 'listo');
  }
}));
results.sort((a, b) => a.caso.localeCompare(b.caso));
console.log('caso | vistos y NO dichos (vetados) | vetados publicados | datos publicados (dicho por el vendedor: sí/NO) | quitados | entregable (texto) | s | USD');
for (const r of results) {
  if (r.error || r.omitido) { console.log(`${r.caso} | ${r.error || r.omitido}`); continue; }
  console.log([r.caso, r.vetados.map((v) => v.value).join(', ') || '—', [...new Set(r.vetados_publicados.map((v) => v.phrase))].join(', ') || 'ninguno',
    r.datos_publicados.map((d) => `${d.dato} (${d.respaldado ? 'sí' : 'NO'}${d.respaldado && !d.literal ? ', no literal' : ''})`).join(', ') || '—',
    (r.claims.removed || []).join(', ') || '—', r.cifras_sin_confirmar.length === 0 && r.claims.ok ? 'sí' : 'NO', (r.ms / 1000).toFixed(0), r.costo_usd].join(' | '));
}
const okAll = results.filter((r) => !r.error && !r.omitido);
console.log(`\n${okAll.length} casos, ${okAll.reduce((s, r) => s + r.llamadas, 0)} llamadas de texto/visión, 0 imágenes, 0 clips. Costo: $${okAll.reduce((s, r) => s + r.costo_usd, 0).toFixed(3)}. Detalle: ${outDir}`);
