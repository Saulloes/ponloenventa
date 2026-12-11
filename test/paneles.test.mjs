// Bloque 3.7 — Contrato servidor → paneles. Las respuestas que se les dan a web/app.js y a deska/ponlo-en-venta/app.js
// son las que el servidor REAL (en modo simulado) contesta: se capturan aquí mismo y se reproducen en un DOM mínimo.
//  - `pasos`: los dos paneles leen los campos que el servidor manda (tipo, nombre, titulo, detalle, texto, ok).
//  - Reanudación de la web: un error de red o un 5xx al volver NO borra el trabajo guardado; un 404 sí.
//  - Llave del dueño: los dos paneles guardan el `token` de la creación y lo mandan en /cambio; un trabajo viejo sin llave sigue funcionando.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearDom, crearRed, ejecutarPagina } from './_dom.mjs';
import { levantar, resultadoSimulado, espera } from './_servidor.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web', 'app.js'), DESKA = path.join(ROOT, 'deska', 'ponlo-en-venta', 'app.js');

// ---------- respuestas reales del servidor ----------
let S, REAL; // REAL = { creado: {id, token}, trabajando: {...con pasos}, listo: {...}, cambio: {id} }
before(async () => {
  const { base, foto } = await resultadoSimulado();
  S = await levantar(base);
  const r = await fetch(S.url + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: 'Vendo velas de soya en $500', foto }) });
  const creado = await r.json();
  let trabajando, listo;
  for (let i = 0; i < 200 && !listo; i++) {
    const j = await (await fetch(`${S.url}/api/jobs/${creado.id}`)).json();
    if (j.status === 'trabajando' && j.pasos.filter((p) => p.tipo === 'nota').length >= 3) trabajando = j;
    if (j.status === 'listo') listo = j;
    await espera(40);
  }
  assert.ok(trabajando && listo, 'capturé un estado a medias y el final');
  REAL = { creado, trabajando, listo };
});
after(() => S?.proc.kill('SIGKILL'));

test('contrato: `pasos` del servidor trae tipo/nombre/titulo/ok (y detalle o texto según el caso)', () => {
  const notas = REAL.trabajando.pasos.filter((p) => p.tipo === 'nota'), pasos = REAL.trabajando.pasos.filter((p) => p.tipo === 'paso');
  assert.ok(notas.length >= 3 && pasos.length >= 1);
  for (const n of notas) { assert.equal(typeof n.nombre, 'string'); assert.equal(typeof n.titulo, 'string'); assert.equal(typeof n.ok, 'boolean'); assert.equal(n.type, undefined); assert.equal(n.hizo, undefined); }
  for (const p of pasos) assert.equal(typeof p.texto, 'string');
  assert.ok(notas.some((n) => n.detalle), 'alguna nota lleva detalle');
  assert.ok(notas.some((n) => n.ok === false), 'y hay una que no pasó');
  assert.ok(REAL.creado.token, 'la creación devuelve la llave del dueño');
});

// ---------- web/app.js ----------
function almacenLocal(inicial = {}) {
  const m = new Map(Object.entries(inicial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}
async function abrirWeb({ guardado = {}, rutas }) {
  const dom = crearDom(), red = crearRed({ 'GET /api/health': () => ({ status: 200, body: { ok: true, requiere_codigo: false } }), ...rutas });
  const localStorage = almacenLocal(guardado);
  const window = { scrollTo() {}, scrollY: 0, addEventListener() {}, confirm: () => true, open() {} };
  const navigator = {}, history = {}, location = { protocol: 'http:' };
  class FormData { constructor() { this.campos = {}; } append(k, v) { this.campos[k] = v; } }
  ejecutarPagina(WEB, { document: dom.document, window, localStorage, navigator, history, location, fetch: red.fetch, ...dom.relojes, FormData, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, Event: class {}, File: class {}, createImageBitmap: undefined });
  await dom.asentar();
  return { ...dom, red, localStorage };
}
const visible = (w) => ['v-codigo', 'v-foto', 'v-texto', 'v-trabajando', 'v-error', 'v-resultado', 'v-no'].filter((v) => !w.$(v).hidden);

test('web: pinta las notas del servidor con nombre, título y detalle, y el paso en curso', async () => {
  const id = REAL.creado.id;
  const w = await abrirWeb({ guardado: { 'pev.job': id }, rutas: { [`GET /api/jobs/${id}`]: () => ({ status: 200, body: REAL.trabajando }) } });
  assert.deepEqual(visible(w), ['v-trabajando']);
  const lis = w.$('lista-pasos').children, notas = REAL.trabajando.pasos.filter((p) => p.tipo === 'nota');
  assert.equal(lis.length, notas.length);
  notas.forEach((n, i) => { assert.ok(lis[i].textContent.includes(n.nombre) && lis[i].textContent.includes(n.titulo)); if (n.detalle) assert.ok(lis[i].textContent.includes(n.detalle)); });
  const ultimo = REAL.trabajando.pasos.at(-1);
  if (ultimo.tipo === 'paso') assert.equal(w.$('paso-actual-txt').textContent, ultimo.texto);
});

for (const [nombre, falla] of [['un 503 del servidor', () => ({ status: 503, body: { error: 'Algo falló de nuestro lado.' } })], ['un error de red', () => { throw new TypeError('Failed to fetch'); }]]) {
  test(`web: al volver, ${nombre} NO borra el trabajo guardado; se queda esperando y reintenta`, async () => {
    const id = REAL.creado.id;
    let n = 0;
    const w = await abrirWeb({ guardado: { 'pev.job': id, 'pev.token': `${id}:${REAL.creado.token}` }, rutas: { [`GET /api/jobs/${id}`]: () => (++n <= 2 ? falla() : { status: 200, body: REAL.listo }) } });
    assert.equal(w.localStorage.getItem('pev.job'), id, 'el ID del trabajo sigue guardado');
    assert.equal(w.localStorage.getItem('pev.token'), `${id}:${REAL.creado.token}`, 'y su llave también');
    assert.deepEqual(visible(w), ['v-trabajando'], 'no regresa a la primera pantalla');
    await w.tick(); // primer reintento: sigue fallando
    assert.equal(w.localStorage.getItem('pev.job'), id);
    await w.tick(); // segundo reintento: ya contesta
    assert.deepEqual(visible(w), ['v-resultado'], 'cuando el servidor vuelve, muestra el video');
    assert.equal(w.$('video').src, REAL.listo.resultado.video.url);
  });
}

test('web: si el servidor dice 404 (el trabajo ya no existe), sí se olvida y vuelve al inicio', async () => {
  const w = await abrirWeb({ guardado: { 'pev.job': 'a'.repeat(24), 'pev.token': `${'a'.repeat(24)}:x` }, rutas: { 'GET /api/jobs/a{24}': () => ({ status: 404, body: { error: 'No encontré ese video.' } }) } });
  assert.equal(w.localStorage.getItem('pev.job'), null);
  assert.equal(w.localStorage.getItem('pev.token'), null);
  assert.deepEqual(visible(w), ['v-foto']);
});

test('web: guarda la llave del dueño al crear y la manda en /cambio (X-Owner-Token)', async () => {
  const { id, token } = REAL.creado;
  const w = await abrirWeb({ rutas: {
    'POST /api/jobs': () => ({ status: 201, body: REAL.creado }),
    [`GET /api/jobs/${id}`]: () => ({ status: 200, body: REAL.listo }),
    [`POST /api/jobs/${id}/cambio`]: () => ({ status: 202, body: { id } }),
  } });
  await w.$('in-foto').emitir('change', { target: { files: [{ type: 'image/jpeg', size: 5000 }] } });
  w.$('in-texto').value = 'Vendo velas de soya en $500';
  await w.$('f-texto').emitir('submit'); await w.asentar();
  assert.equal(w.localStorage.getItem('pev.job'), id);
  assert.equal(w.localStorage.getItem('pev.token'), `${id}:${token}`);
  assert.deepEqual(visible(w), ['v-resultado']);
  w.$('in-cambio').value = 'Que el precio se vea más grande.';
  await w.$('f-cambio').emitir('submit', { submitter: w.$('btn-x') }); await w.asentar();
  const c = w.red.llamadas.find((x) => x.method === 'POST' && x.url.endsWith('/cambio'));
  assert.equal(c.headers['X-Owner-Token'], token);
  assert.equal(c.body.texto, 'Que el precio se vea más grande.');
  assert.equal(c.body.token, undefined, 'la llave va en la cabecera, no hace falta repetirla');
});

test('web: un trabajo viejo sin llave guardada sigue pudiendo pedir cambios (sin cabecera de llave)', async () => {
  const { id } = REAL.creado;
  const w = await abrirWeb({ guardado: { 'pev.job': id, 'pev.token': 'otro-trabajo:llave-de-otro' }, rutas: { [`GET /api/jobs/${id}`]: () => ({ status: 200, body: REAL.listo }), [`POST /api/jobs/${id}/cambio`]: () => ({ status: 202, body: { id } }) } });
  assert.deepEqual(visible(w), ['v-resultado']);
  w.$('in-cambio').value = 'Hazlo más corto.';
  await w.$('f-cambio').emitir('submit', { submitter: w.$('btn-x') }); await w.asentar();
  const c = w.red.llamadas.find((x) => x.method === 'POST' && x.url.endsWith('/cambio'));
  assert.ok(c, 'el cambio se envió');
  assert.equal('X-Owner-Token' in c.headers, false, 'no manda la llave de otro trabajo');
});

// ---------- deska/ponlo-en-venta/app.js ----------
async function abrirDeska({ guardado = {}, rutas }) {
  const dom = crearDom(), red = crearRed(rutas);
  const almacen = new Map(Object.entries(guardado));
  const deska = {
    visible: true, ready: async () => ({ panel: { name: 'Ponlo en venta' } }), setTitle: async () => {}, on() {},
    storage: { get: async (k) => (almacen.has(k) ? almacen.get(k) : null), set: async (k, v) => { almacen.set(k, structuredClone(v)); }, remove: async (k) => { almacen.delete(k); } },
    clipboard: { write: async () => {} }, files: { save: async () => true },
  };
  await ejecutarPagina(DESKA, { deska, document: dom.document, navigator: { onLine: true }, fetch: red.fetch, ...dom.relojes, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, FileReader: class {}, AbortController, Blob, console: { warn() {}, log() {} } });
  await dom.asentar();
  return { ...dom, red, almacen, deska };
}
const rutaJob = (id) => `GET https://[^/]+/api/jobs/${id}`;

test('deska: el progreso muestra las notas que manda el servidor (antes leía campos que no existen y no salía ninguna)', async () => {
  const id = REAL.creado.id;
  const d = await abrirDeska({ guardado: { trabajo: { id } }, rutas: { [rutaJob(id)]: () => ({ status: 200, body: REAL.trabajando }) } });
  const lineas = d.$('pasos').children.map((li) => li.textContent);
  const notas = REAL.trabajando.pasos.filter((p) => p.tipo === 'nota');
  for (const n of notas) assert.ok(lineas.some((l) => l.includes(n.nombre) && l.includes(n.titulo) && (!n.detalle || l.includes(n.detalle))), `falta la nota de ${n.nombre}: ${JSON.stringify(lineas)}`);
  assert.ok(lineas.some((l) => l.includes('(no pasó)')), 'la nota que no pasó se marca');
  for (const p of REAL.trabajando.pasos.filter((x) => x.tipo === 'paso')) assert.ok(lineas.includes(p.texto));
  assert.equal(lineas.length, REAL.trabajando.pasos.length);
});

test('deska: guarda la llave del dueño al crear, sobrevive a una recarga del panel y va en /cambio', async () => {
  const { id, token } = REAL.creado;
  const rutas = { 'POST https://[^/]+/api/jobs': () => ({ status: 201, body: REAL.creado }), [rutaJob(id)]: () => ({ status: 200, body: REAL.listo }), [`POST https://[^/]+/api/jobs/${id}/cambio`]: () => ({ status: 202, body: { id } }), 'GET https://[^/]+/files/.*': () => ({ status: 200 }) };
  const d = await abrirDeska({ rutas });
  d.$('es-servicio').checked = true; d.$('texto').value = 'Doy clases de guitarra, $200 la hora';
  await d.$('enviar').emitir('click'); await d.asentar();
  assert.deepEqual(d.almacen.get('trabajo'), { id, token });
  assert.equal(d.$('vista-resultado').hidden, false);
  // Recarga: otro panel con el mismo storage.
  const d2 = await abrirDeska({ guardado: Object.fromEntries(d.almacen), rutas });
  assert.equal(d2.$('vista-resultado').hidden, false);
  d2.$('cambio-texto').value = 'Ponle otro fondo';
  await d2.$('cambio-enviar').emitir('click'); await d2.asentar();
  const c = d2.red.llamadas.find((x) => x.method === 'POST' && x.url.endsWith('/cambio'));
  assert.equal(c.body.token, token);
  assert.equal(c.body.texto, 'Ponle otro fondo');
  assert.deepEqual(d2.almacen.get('trabajo'), { id, token }, 'la llave sigue guardada para el siguiente cambio');
});

test('deska: un trabajo viejo guardado sin llave sigue pudiendo pedir cambios', async () => {
  const { id } = REAL.creado;
  const d = await abrirDeska({ guardado: { trabajo: { id } }, rutas: { [rutaJob(id)]: () => ({ status: 200, body: REAL.listo }), [`POST https://[^/]+/api/jobs/${id}/cambio`]: () => ({ status: 202, body: { id } }), 'GET https://[^/]+/files/.*': () => ({ status: 200 }) } });
  d.$('cambio-texto').value = 'Hazlo más corto';
  await d.$('cambio-enviar').emitir('click'); await d.asentar();
  const c = d.red.llamadas.find((x) => x.method === 'POST' && x.url.endsWith('/cambio'));
  assert.ok(c);
  assert.equal('token' in c.body, false);
});
