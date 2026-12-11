// Bloque 1.2 — Precio, cantidad y unidad separados; cambios acumulados; todos los textos finales verificados;
// si los hechos impiden entregar, se sale antes de imagen/Veo/FFmpeg y el rechazo es un resultado válido sin MP4.
import './_apoyo.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, writeFile, readFile, access } from 'node:fs/promises';
import { planBase, analysisBase, askSimulado } from './_apoyo.mjs';

const { checkFacts, secondPrices, planTexts, changePrice } = await import('../src/agent.mjs');
const { direct, finish } = await import('../src/pipeline.mjs');
const job = await import('../src/job.mjs');

const tmp = () => mkdtemp(path.join(os.tmpdir(), 'pev-hechos-'));
const existe = (f) => access(f).then(() => true, () => false);
const nums = (p) => p.map((x) => x.number.replace(/[.,]$/, ''));
const solo = (headline, price_label = '') => ({ headline, price_label, scenes: [], listing: { marketplace_title: '', marketplace_description: '', whatsapp_message: '' } });

test('«3 piezas por $500» no permite $3 (ni en el rótulo del precio ni en la publicación)', () => {
  const facts = ['3 piezas por $500'];
  assert.deepEqual(checkFacts(planBase(), facts), [], 'el plan fiel pasa');
  assert.deepEqual(nums(checkFacts(planBase({ price_label: '$3' }), facts)), ['3']);
  assert.deepEqual(nums(checkFacts(solo('Velas a solo $3'), facts)), ['3']);
  assert.deepEqual(nums(checkFacts(solo('Velas a 3 pesos'), facts)), ['3']);
  assert.deepEqual(nums(checkFacts(solo('Velas', '3'), facts)), ['3'], 'una cifra suelta en price_label es un precio');
  assert.deepEqual(nums(checkFacts(solo('Velas'), ['tres piezas por quinientos pesos']).concat(checkFacts(solo('Solo $3'), ['tres piezas por quinientos pesos']))), ['3'], 'también con números escritos con letra');
});

test('un precio no autoriza una cantidad, ni una unidad otra unidad', () => {
  assert.deepEqual(nums(checkFacts(solo('500 piezas disponibles'), ['3 piezas por $500'])), ['500']);
  assert.deepEqual(nums(checkFacts(solo('Pesa 45 kg'), ['consulta de 45 minutos', '$1,200'])), ['45']);
  assert.deepEqual(checkFacts(solo('45 min por $1,200'), ['consulta de 45 minutos', '$1,200']), []);
  // Sin marca de precio en los hechos («las vendo en 3500») la cifra queda libre y sí puede salir como precio.
  assert.deepEqual(checkFacts(solo('Raquetas', '$3,500 las dos'), ['2 raquetas', 'las vende en 3500 las dos']), []);
});

test('se mantiene la regla del primer precio: «400 o lo menos 350» → 400', () => {
  const sellerText = 'Vendo la bici, 400 o lo menos 350';
  const banned = secondPrices(sellerText);
  assert.deepEqual(banned, ['350']);
  const facts = ['Bicicleta', 'Precio: $400', 'Lo menos: $350'];
  assert.deepEqual(checkFacts(solo('Bici', '$400'), facts, { banned, sellerText }), []);
  assert.deepEqual(nums(checkFacts(solo('Bici', '$350'), facts, { banned, sellerText })), ['350']);
  assert.deepEqual(nums(checkFacts(solo('Bici desde $350', '$400'), facts, { banned, sellerText })), ['350']);
});

test('las cifras de siempre se siguen rechazando igual (paridad con el panel de Deska)', () => {
  const casos = [
    [['2 raquetas', '$3,500 las dos'], 'Dos raquetas por $3,500. Año 2019, 10% menos.', '2019,|10'],
    [['una vela', 'cuesta 120 pesos', 'un par de velas chicas'], 'Vela a $120.00, 2 chicas, 3 aromas. Llama al 33.', '120.00,|3|33.'],
    [['consulta de 45 minutos', '$1,200.50'], '45 min por 1200.50, o 1,200.5; 24/7.', '1,200.5|24|7.'],
    [[], 'Sin números aquí.', ''],
  ];
  for (const [hechos, anuncio, esperado] of casos) assert.equal(checkFacts(solo(anuncio), hechos).map((p) => p.number).join('|'), esperado);
});

test('changePrice reconoce el precio nuevo de un cambio y no confunde otras cifras', () => {
  assert.equal(changePrice('ahora $450'), '450');
  assert.equal(changePrice('bájale a 450'), '450');
  assert.equal(changePrice('ahora 450 o lo menos 400'), '450');
  assert.equal(changePrice('hazlo más corto'), null);
  assert.equal(changePrice('hazlo de 8 segundos'), null);
});

// Estado guardado de un encargo ficticio, como lo deja start() en analysis.json.
async function encargo() {
  const workDir = await tmp();
  const sellerText = 'Vendo velas de soya hechas a mano en $500';
  await writeFile(path.join(workDir, 'analysis.json'), JSON.stringify({ imagePath: path.join(workDir, 'no-existe.jpg'), sellerText, workDir, trace: [], bitacora: [], analysis: analysisBase(['Velas de soya hechas a mano', 'Precio: $500']), cutout: null }));
  return workDir;
}
const con = (precio) => planBase({ price_label: `$${precio}`, scenes: planBase().scenes.filter((s) => s.type !== 'facts'),
  listing: { marketplace_title: 'Velas de soya', marketplace_description: `Velas de soya hechas a mano en $${precio}.`, whatsapp_message: `Vendo velas de soya en $${precio}.` } });

test('«ahora $450» y luego «hazlo más corto» conserva $450 en anuncio y publicación', async () => {
  const workDir = await encargo();
  await job.stateWithChange(workDir, 'ahora $450');
  const state = await job.stateWithChange(workDir, 'hazlo más corto');
  assert.deepEqual(state.changes, ['ahora $450', 'hazlo más corto'], 'el segundo cambio no borra el primero');
  assert.match(state.sellerText, /ahora \$450/);
  assert.match(state.sellerText, /hazlo más corto/);

  // El director recibe los dos cambios y el precio vigente; si respeta $450, pasa.
  const bien = askSimulado({ plan: con(450), afirmaciones: { claims: [] } });
  const r = await direct(structuredClone(state), { ask: bien.ask });
  const prompt = bien.llamadas.find((c) => c.label === 'plan').prompt;
  assert.match(prompt, /ahora \$450/);
  assert.match(prompt, /hazlo más corto/);
  assert.match(prompt, /PRECIO VIGENTE[^\n]*\$450/);
  assert.deepEqual(r.problems, []);
  assert.equal(r.claims.ok, true);
  assert.equal(r.p.data.price_label, '$450');
  assert.match(r.p.data.listing.marketplace_description, /\$450/);
  assert.match(r.p.data.listing.whatsapp_message, /\$450/);

  // Si el director regresa al precio viejo, el verificador lo rechaza: $500 ya no vale.
  const mal = askSimulado({ plan: con(500), afirmaciones: { claims: [] } });
  const r2 = await direct(structuredClone(state), { ask: mal.ask });
  assert.ok(nums(r2.problems).includes('500'), 'el precio anterior se rechaza');
  // Y mezclado (rótulo nuevo, publicación vieja) tampoco pasa.
  const mixto = askSimulado({ plan: { ...con(450), listing: con(500).listing }, afirmaciones: { claims: [] } });
  assert.ok(nums((await direct(structuredClone(state), { ask: mixto.ask })).problems).includes('500'));
});

test('price_label entra a la revisión de afirmaciones y se vuelve a verificar después de corregir', async () => {
  const workDir = await encargo();
  const state = JSON.parse(await readFile(path.join(workDir, 'analysis.json'), 'utf8'));
  const plan = planBase({ price_label: '$500 negociable', scenes: planBase().scenes.filter((s) => s.type !== 'facts'), listing: con(500).listing });
  assert.ok(planTexts(plan).some((t) => t.field === 'price_label'), 'el revisor ve el rótulo del precio');
  const sim = askSimulado({ plan, afirmaciones: (req) => ({ claims: /negociable/.test(req.prompt) ? [{ phrase: 'negociable', kind: 'compromiso', field: 'price_label', seller_support: '', supported: false }] : [] }) });
  const r = await direct(state, { ask: sim.ask });
  assert.match(sim.llamadas.find((c) => c.label === 'afirmaciones').prompt, /\[price_label\] \$500 negociable/);
  assert.equal(r.p.data.price_label, '$500', 'la promesa sin respaldo se quita del rótulo');
  assert.equal(r.claims.ok, true);
  assert.deepEqual(r.problems, []);
});

test('si el revisor de afirmaciones contesta incompleto, no se entrega', async () => {
  const workDir = await encargo();
  const state = JSON.parse(await readFile(path.join(workDir, 'analysis.json'), 'utf8'));
  const sim = askSimulado({ plan: con(500), afirmaciones: {} });
  const r = await direct(state, { ask: sim.ask });
  assert.equal(r.claims.ok, false, '{} no son cero objeciones');
  assert.ok(r.claims.error);
});

test('hechos que impiden entregar: finish sale antes de imagen, Veo y FFmpeg; rechazo válido sin MP4', async () => {
  const workDir = await encargo();
  await writeFile(path.join(workDir, 'video.mp4'), 'video-de-la-version-anterior'); // quedó de una versión previa
  await writeFile(path.join(workDir, 'publicacion.txt'), 'publicación anterior');
  const state = JSON.parse(await readFile(path.join(workDir, 'analysis.json'), 'utf8'));
  process.env.PEV_CLAIMS = 'off';
  let r;
  try { r = await finish(state, { planOverride: planBase({ price_label: '$3' }) }); } finally { delete process.env.PEV_CLAIMS; }
  // No hay foto, ni recorte, ni llaves: si hubiera intentado imagen, Veo o FFmpeg habría lanzado un error en vez de regresar.
  assert.equal(r.entregable, false);
  assert.equal(r.video, null);
  assert.equal(r.fact_check.ok, false);
  assert.ok(!r.trace.some((t) => /render|estudio|escen|camar|fidelidad/i.test(t.label)), 'ninguna etapa de imagen o video corrió');
  assert.equal(await existe(path.join(workDir, 'video.mp4')), false, 'no queda MP4 de una versión anterior');
  assert.equal(await existe(path.join(workDir, 'publicacion.txt')), false);
  const guardado = JSON.parse(await readFile(path.join(workDir, 'result.json'), 'utf8'));
  assert.equal(guardado.entregable, false);
  assert.equal(guardado.video, null);
});

test('revisión de afirmaciones incompleta: finish rechaza sin hacer video', async () => {
  const workDir = await encargo();
  const state = JSON.parse(await readFile(path.join(workDir, 'analysis.json'), 'utf8'));
  const r = await finish(state, { ask: askSimulado({ plan: con(500), afirmaciones: {} }).ask });
  assert.equal(r.entregable, false);
  assert.equal(r.video, null);
  assert.equal(r.fact_check.claims.ok, false);
});
