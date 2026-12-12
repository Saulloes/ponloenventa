// LOTE DE SOLO TEXTO DE LA PUBLICACIÓN: analista (sin foto) o análisis guardado + director + verificadores. Sin imagen, sin Veo, sin render.
// Sirve para comparar el pie de publicación antes y después de un cambio en el encargo al modelo.
//
//   node --env-file-if-exists=.env scripts/publicacion-lote.mjs --tag despues [--only vela,cafe]
//
// Casos: 2 con foto (reusan el análisis ya guardado en out/ugc/neg-*: no se vuelve a mirar la foto) y 4 sin foto.
// El análisis de cada caso se guarda en out/eval/publicacion/_analisis/ y se reusa: las corridas se comparan con la MISMA entrada.
// Por caso revisa, sin modelo: cifras (checkFacts), compromisos y canales no dichos, voz en singular, estructura y largo;
// y con modelo: una revisión final independiente de afirmaciones sobre el texto ya publicado.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkClaims, checkFacts, factsWithChanges, secondPrices } from '../src/agent.mjs';
import { direct } from '../src/pipeline.mjs';
import { startService, commitments } from '../src/presenter.mjs';
import { stateWithChange } from '../src/job.mjs';
import { dichoConNegocio, nombresDe } from '../src/negocio.mjs';
import { llmCost } from '../src/costs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const tag = opt('tag', 'prueba'), only = opt('only', '').split(',').filter(Boolean);
const base = path.join(ROOT, 'out', 'eval', 'publicacion'), outDir = path.join(base, tag), anaDir = path.join(base, '_analisis');
const exists = (p) => access(p).then(() => true, () => false);
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export const CASOS = [
  { id: 'vela', nota: 'vela sin precio, con negocio (foto: análisis guardado)', guardado: 'out/ugc/neg-vela' },
  { id: 'cafe', nota: 'café con precio (foto: análisis guardado)', guardado: 'out/ugc/neg-cafe' },
  { id: 'ingles', nota: 'clases de inglés, sin foto', negocio: 'Miss Karla', texto: 'Doy clases de inglés para niños de primaria, en línea, por las tardes. Cada clase dura una hora y cuesta 180 pesos. La primera clase de prueba es gratis.' },
  { id: 'estetica', nota: 'estética con zona y precio, sin foto', negocio: 'Estudio Violeta', texto: 'Tengo una estética en Zapopan. Hago corte, tinte y peinado para eventos. El corte de dama cuesta 250 pesos. Atiendo con cita de martes a sábado.' },
  { id: 'pan', nota: 'encargo de una línea', texto: 'vendo pan' },
  { id: 'largo', nota: 'encargo largo con horario y entrega, sin foto', negocio: 'Cocina Doña Mari', texto: 'Hola, tengo una cocina económica en la colonia Americana, en Guadalajara, y quiero anunciar la comida corrida. Cada día hay tres guisados distintos, con sopa, arroz, frijoles, tortillas hechas a mano y agua fresca. La comida completa cuesta 95 pesos. Abrimos de lunes a viernes de 1 a 5 de la tarde. Entregamos a domicilio sin costo en la colonia Americana, y en pedidos de más de 5 comidas para oficinas hay que avisar un día antes. Los pedidos son por WhatsApp. Quiero que el anuncio se sienta casero, como comer en casa de la abuela, y es para Facebook.' },
  { id: 'cambio', nota: '«Cambiar algo» sobre el caso café: precio nuevo', guardado: 'out/ugc/neg-cafe', cambio: 'ahora cuesta 240 pesos y dile que también hay descafeinado' },
];

async function estado(c) {
  const f = path.join(anaDir, `${c.id}.json`);
  if (c.cambio) { // «Cambiar algo»: mismo camino que el producto (stateWithChange acumula el cambio sobre el análisis guardado)
    const w = path.join(anaDir, `${c.id}-work`);
    await mkdir(w, { recursive: true });
    await writeFile(path.join(w, 'analysis.json'), await readFile(path.join(ROOT, c.guardado, 'analysis.json')));
    await writeFile(path.join(w, 'cambios.json'), '[]');
    return stateWithChange(w, c.cambio);
  }
  if (c.guardado) { const s = JSON.parse(await readFile(path.join(ROOT, c.guardado, 'analysis.json'), 'utf8')); return { ...s, bitacora: [], trace: [], onNote: undefined }; }
  if (await exists(f)) { const s = JSON.parse(await readFile(f, 'utf8')); return { ...s, bitacora: [], trace: [] }; }
  const s = await startService({ sellerText: c.texto, workDir: path.join(anaDir, `${c.id}-work`), negocio: c.negocio ? { nombre: c.negocio, logo: null, notas: [] } : null });
  await writeFile(f, JSON.stringify(s, null, 2));
  return s;
}

const EMOJI = /\p{Extended_Pictographic}/gu;
const SINGULAR = /(?<![a-zñ])(escribeme|mandame|contactame|llamame|preguntame|avisame|pideme|buscame|vendo|hago|ofrezco|tengo|doy|atiendo|entrego|preparo|horneo|tuesto|cocino)(?![a-zñ])/g;
const CANAL = /(?<![a-zñ])(whatsapp|wats|whats|telefono|llam[a-z]+|instagram|facebook|messenger|link|sitio|pagina web|sucursal|visit[a-z]+)(?![a-zñ])/g;
// Revisión sin modelo del pie de publicación. → { estructura: {...}, problemas: [..] }
export function revisar(desc, { dicho, facts }) {
  const t = String(desc || ''), f = fold(t), said = fold([dicho, ...facts].join('\n'));
  const parr = t.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean), lineas = t.split('\n').map((x) => x.trim()).filter(Boolean);
  const tags = (lineas.at(-1) || '').match(/#[\p{L}\p{N}_]+/gu) || [], soloTags = /^(#\S+\s*)+$/.test(lineas.at(-1) || '');
  const emojis = (t.match(EMOJI) || []).length;
  const dichos = commitments(said);
  const comp = commitments(f).filter((c) => !dichos.some((x) => x.tipo === c.tipo && x.frase.slice(0, 4) === c.frase.slice(0, 4))).map((c) => `${c.tipo}: ${c.frase}`);
  const canal = [...new Set([...f.matchAll(CANAL)].map((m) => m[1]))].filter((w) => !said.includes(w.slice(0, 5)));
  const singular = [...new Set([...f.matchAll(SINGULAR)].map((m) => m[1]))];
  const estructura = { largo: t.length, parrafos: parr.length, gancho: lineas[0] || '', gancho_ok: !!lineas[0] && lineas[0].length <= 110 && parr[0]?.split('\n').length === 1, hashtags: soloTags ? tags.length : 0, emojis,
    llamada: lineas.some((l) => !l.startsWith('#') && /(?<![a-zñ])(escrib|mensaje|pide|pidel|agenda|aparta|pregunta|reserva|cotiza|haz tu pedido|ordena)/.test(fold(l))) };
  const problemas = [];
  if (comp.length) problemas.push(`compromiso no dicho (${comp.join(', ')})`);
  if (canal.length) problemas.push(`canal no dicho (${canal.join(', ')})`);
  if (singular.length) problemas.push(`voz en singular (${singular.join(', ')})`);
  if (!estructura.gancho_ok) problemas.push('sin gancho en la primera línea');
  if (parr.length < 3) problemas.push(`sin saltos de línea (${parr.length} párrafo/s)`);
  if (estructura.hashtags < 3 || estructura.hashtags > 5) problemas.push(`hashtags: ${estructura.hashtags}`);
  if (emojis > 2) problemas.push(`${emojis} emojis`);
  if (!estructura.llamada) problemas.push('sin llamada a la acción');
  if (t.length > 600) problemas.push(`largo ${t.length} > 600`);
  if (t.length < 350) problemas.push(`largo ${t.length} < 350`);
  return { estructura, problemas };
}

async function one(c) {
  const t0 = Date.now();
  const state = await estado(c);
  const dicho = dichoConNegocio(state.sellerText, state.negocio);
  const { p, problems, claims, facts } = await direct(state);
  const { bannedPrices } = factsWithChanges(state.analysis.seller_facts, state.changes || [], state.negocio);
  // Revisión final independiente de lo que quedó publicado (misma regla, otra llamada).
  const fin = await checkClaims({ planData: { headline: '', price_label: '', scenes: [], listing: p.data.listing }, facts, sellerText: dicho });
  state.trace.push({ ...fin.meta, cost_usd: llmCost(fin.meta) });
  const l = p.data.listing, desc = l.marketplace_description;
  const cifras = checkFacts({ headline: '', price_label: '', scenes: [], listing: l }, facts, { banned: secondPrices(state.sellerText), bannedPrices, sellerText: state.sellerText, names: nombresDe(state.negocio) });
  const rev = revisar(desc, { dicho, facts });
  const sinRespaldo = fin.data.unsupported.map((x) => `${x.kind}: «${x.phrase}»`);
  const hechos_ok = !problems.length && claims.ok && !cifras.length && !sinRespaldo.length && !rev.problemas.some((x) => /^(compromiso|canal)/.test(x));
  const r = { caso: c.id, nota: c.nota, encargo: state.sellerText, negocio: state.negocio?.nombre || '', hechos: facts, titulo: l.marketplace_title, descripcion: desc, whatsapp: l.whatsapp_message,
    hechos_ok, cifras_sin_confirmar: [...problems, ...cifras].map((x) => x.number), quitado_por_el_revisor: claims.removed || [], primer_rechazo: (claims.first || []).map((x) => x.phrase), sin_respaldo_en_revision_final: sinRespaldo,
    ...rev, pasa: hechos_ok && !rev.problemas.length, ms: Date.now() - t0, llamadas: state.trace.length, costo_usd: +state.trace.reduce((s, t) => s + (t.cost_usd || 0), 0).toFixed(4) };
  await writeFile(path.join(outDir, `${c.id}.json`), JSON.stringify(r, null, 2));
  await writeFile(path.join(outDir, `${c.id}.txt`), `${l.marketplace_title}\n\n${desc}\n`);
  return r;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await mkdir(outDir, { recursive: true }); await mkdir(anaDir, { recursive: true });
  const results = [];
  for (const c of CASOS.filter((x) => !only.length || only.includes(x.id))) { // uno por uno: Mac de 8 GB y cuota del proveedor
    try { results.push(await one(c)); } catch (e) { results.push({ caso: c.id, error: String(e.message).slice(0, 300) }); }
    console.error('·', c.id, 'listo');
  }
  console.log('caso | hechos | largo | párrafos | hashtags | emojis | pasa | problemas | quitado por el revisor | s | USD');
  for (const r of results) {
    if (r.error) { console.log(`${r.caso} | ERROR ${r.error}`); continue; }
    console.log([r.caso, r.hechos_ok ? 'ok' : `NO (${[...r.cifras_sin_confirmar, ...r.sin_respaldo_en_revision_final].join(', ')})`, r.estructura.largo, r.estructura.parrafos, r.estructura.hashtags, r.estructura.emojis, r.pasa ? 'sí' : 'NO',
      r.problemas.join('; ') || '—', r.quitado_por_el_revisor.join(', ') || '—', (r.ms / 1000).toFixed(0), r.costo_usd].join(' | '));
  }
  const ok = results.filter((r) => !r.error);
  console.log(`\n${ok.filter((r) => r.pasa).length}/${results.length} pasan todo; ${ok.filter((r) => r.hechos_ok).length}/${results.length} sin cifras ni compromisos no dichos. ${ok.reduce((s, r) => s + r.llamadas, 0)} llamadas de texto, 0 imágenes, 0 clips. Costo: US$${ok.reduce((s, r) => s + r.costo_usd, 0).toFixed(3)}. Detalle: ${outDir}`);
}
