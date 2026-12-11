// Bloque 1.1 — La salida de cada proveedor se valida contra el schema; una revisión incompleta no es «cero objeciones».
import './_apoyo.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { planBase, askSimulado } from './_apoyo.mjs';

const { askJSON, validateSchema, resolveBackend } = await import('../src/llm.mjs');
const { checkClaims } = await import('../src/agent.mjs');

const SCHEMA = { type: 'object', properties: { titulo: { type: 'string' }, piezas: { type: 'integer' }, tono: { type: 'string', enum: ['calido', 'frio'] } }, required: ['titulo', 'piezas'], additionalProperties: false };
const pide = (provider, extra = {}) => askJSON({ system: 's', prompt: 'p', schema: SCHEMA, label: 'prueba', provider, ...extra });

test('askJSON rechaza un número donde el schema pide texto, tras un reintento limitado', async () => {
  let n = 0;
  const provider = async () => { n++; return { data: { titulo: 5, piezas: 3 } }; };
  await assert.rejects(pide(provider), (e) => e.code === 'LLM_SCHEMA' && /titulo/.test(e.message));
  assert.equal(n, 2, 'un intento + un reintento, no más');
});

test('askJSON rechaza una respuesta sin un campo requerido', async () => {
  await assert.rejects(pide(async () => ({ data: { titulo: 'Velas' } })), (e) => e.code === 'LLM_SCHEMA' && /piezas/.test(e.message));
  await assert.rejects(pide(async () => ({ data: null })), (e) => e.code === 'LLM_SCHEMA');
});

test('askJSON reintenta y acepta la segunda respuesta si ya cumple', async () => {
  let n = 0;
  const r = await pide(async () => (++n === 1 ? { data: {} } : { data: { titulo: 'Velas', piezas: 3, tono: 'calido' } }));
  assert.deepEqual(r.data, { titulo: 'Velas', piezas: 3, tono: 'calido' });
  assert.equal(r.meta.attempts, 2);
});

test('validateSchema revisa tipos, requeridos y enum dentro de listas y objetos', () => {
  const s = { type: 'object', properties: { claims: { type: 'array', items: { type: 'object', properties: { phrase: { type: 'string' }, supported: { type: 'boolean' }, kind: { type: 'string', enum: ['estado', 'dato'] } }, required: ['phrase', 'supported'] } } }, required: ['claims'] };
  assert.deepEqual(validateSchema({ claims: [] }, s), []);
  assert.deepEqual(validateSchema({ claims: [{ phrase: 'como nueva', supported: false, kind: 'estado' }] }, s), []);
  assert.equal(validateSchema({}, s).length, 1);
  assert.equal(validateSchema({ claims: [{ phrase: 'como nueva' }] }, s).length, 1);
  assert.equal(validateSchema({ claims: [{ phrase: 'x', supported: 'sí' }] }, s).length, 1);
  assert.equal(validateSchema({ claims: [{ phrase: 'x', supported: true, kind: 'otro' }] }, s).length, 1);
  assert.equal(validateSchema({ claims: 'ninguna' }, s).length, 1);
  assert.equal(validateSchema({ piezas: 2.5 }, { type: 'object', properties: { piezas: { type: 'integer' } } }).length, 1);
});

test('PEV_LLM: solo nombres admitidos; un typo no activa la CLI local', () => {
  assert.equal(resolveBackend(undefined), 'vertex');
  assert.equal(resolveBackend(''), 'vertex');
  for (const ok of ['vertex', 'anthropic', 'claude-cli']) assert.equal(resolveBackend(ok), ok);
  for (const mal of ['claude-clii', 'vertx', 'Vertex', 'cli', 'openai']) assert.throws(() => resolveBackend(mal), /no es un proveedor admitido/);
});

const pedido = { planData: planBase(), facts: ['3 piezas por $500'], sellerText: 'Vendo 3 piezas por $500' };

test('checkClaims: revisión completa sin objeciones ≠ respuesta incompleta', async () => {
  const completa = await checkClaims({ ...pedido, ask: askSimulado({ afirmaciones: { claims: [] } }).ask });
  assert.equal(completa.data.complete, true);
  assert.deepEqual(completa.data.unsupported, []);
  // {} NO son cero objeciones: es una revisión que no se hizo.
  await assert.rejects(checkClaims({ ...pedido, ask: askSimulado({ afirmaciones: {} }).ask }), (e) => e.code === 'REVIEW_INCOMPLETE');
  // Una afirmación sin veredicto tampoco cuenta como revisada.
  await assert.rejects(checkClaims({ ...pedido, ask: askSimulado({ afirmaciones: { claims: [{ phrase: 'como nuevas', kind: 'estado', field: 'headline', seller_support: '' }] } }).ask }), (e) => e.code === 'REVIEW_INCOMPLETE');
});

test('checkClaims con el proveedor simulado de askJSON: {} se rechaza, no se convierte en «sin objeciones»', async () => {
  const ask = (req) => askJSON({ ...req, provider: async () => ({ data: {} }) });
  await assert.rejects(checkClaims({ ...pedido, ask }), (e) => e.code === 'LLM_SCHEMA');
});

test('checkClaims no descarta por corta una afirmación sin respaldo', async () => {
  const c = { phrase: 'OK', kind: 'estado', field: 'headline', seller_support: '', supported: false };
  const r = await checkClaims({ ...pedido, ask: askSimulado({ afirmaciones: { claims: [c] } }).ask });
  assert.equal(r.data.unsupported.length, 1);
});
