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
let S, S2, REAL, UGC; // REAL = { creado: {id, token}, trabajando: {...con pasos}, listo: {...} }; UGC = lo mismo con el ejemplo de la plantilla con personaje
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
  // Segundo servidor, sin resultado guardado: reproduce el ejemplo con personaje (guion, cara, veredictos y un rechazo).
  S2 = await levantar(null, { PEV_FAKE_MS: '2500' });
  const c2 = await (await fetch(S2.url + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: 'Vendo esta vela en $300', foto }) })).json();
  let t2, l2;
  for (let i = 0; i < 300 && !l2; i++) {
    const j = await (await fetch(`${S2.url}/api/jobs/${c2.id}`)).json();
    if (!t2 && j.status === 'trabajando' && j.pasos.some((p) => p.imagen) && j.pasos.some((p) => p.comparacion)) t2 = j;
    if (j.status === 'listo') l2 = j;
    await espera(40);
  }
  assert.ok(t2 && l2, 'capturé el ejemplo con personaje a medias y al final');
  UGC = { creado: c2, trabajando: t2, listo: l2 };
});
after(() => { S?.proc.kill('SIGKILL'); S2?.proc.kill('SIGKILL'); });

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
async function abrirWeb({ guardado = {}, rutas, extra = {}, almacen }) {
  const dom = crearDom(), red = crearRed({ 'GET /api/health': () => ({ status: 200, body: { ok: true, requiere_codigo: false } }), ...rutas });
  const localStorage = almacen || almacenLocal(guardado);
  const window = { scrollTo() {}, scrollY: 0, addEventListener() {}, confirm: () => true, open() {} };
  const navigator = {}, history = {}, location = { protocol: 'http:' };
  class FormData { constructor() { this.campos = {}; } append(k, v) { this.campos[k] = v; } }
  ejecutarPagina(WEB, { document: dom.document, window, localStorage, navigator, history, location, fetch: red.fetch, ...dom.relojes, FormData, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, Event: class {}, File: class {}, createImageBitmap: undefined, ...extra });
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

// Todos los elementos bajo uno dado (el DOM de prueba no tiene querySelector de verdad).
const bajo = (e) => e.children.flatMap((c) => (typeof c === 'string' ? [] : [c, ...bajo(c)]));

test('web: la pantalla de espera pinta al equipo con su estado, el guion, la cara del personaje y el rechazo como algo bueno', async () => {
  const { id, token } = UGC.creado, job = UGC.trabajando;
  const w = await abrirWeb({ guardado: { 'pev.job': id, 'pev.token': `${id}:${token}` }, rutas: { [`GET /api/jobs/${id}`]: () => ({ status: 200, body: job }), 'GET /files/[a-f0-9]+/vista/comparacion-\\d\\.jpg': () => ({ status: 200 }) } });
  assert.deepEqual(visible(w), ['v-trabajando']);
  const notas = job.pasos.filter((p) => p.tipo === 'nota'), lis = w.$('lista-pasos').children;
  assert.equal(lis.length, notas.length, 'una entrada por nota, en orden');
  // Equipo: todos los previstos, cada quien con su estado.
  const equipo = w.$('equipo').children;
  assert.deepEqual(equipo.map((li) => li.children[1].textContent), job.equipo.map((m) => m.nombre));
  const estadoDe = (nombre) => equipo.find((li) => li.children[1].textContent === nombre);
  assert.match(estadoDe('Analista').className, /es-listo/);
  assert.match(estadoDe('Analista').textContent, /listo/);
  assert.ok(equipo.some((li) => /es-esperando|es-trabajando/.test(li.className)), 'a medio trabajo alguien sigue esperando o trabajando');
  assert.match(w.$('equipo-resumen').textContent, new RegExp(`Somos ${job.equipo.length} ayudantes`));
  // Guion como cita.
  const iG = notas.findIndex((n) => n.guion), cita = bajo(lis[iG]).find((e) => e.tag === 'blockquote');
  assert.equal(cita.textContent, `«${notas[iG].guion}»`);
  // Cara del personaje, con su etiqueta.
  const iC = notas.findIndex((n) => n.imagen), img = bajo(lis[iC]).find((e) => e.tag === 'img');
  assert.equal(img.src, notas[iC].imagen);
  assert.ok(lis[iC].textContent.includes('Personaje creado con IA'));
  // Veredictos: palomita con a quién revisó; el rechazo se cuenta como algo bueno y pide su comparación con la llave del dueño.
  const iP = notas.findIndex((n) => n.veredicto === 'pasa');
  assert.ok(lis[iP].textContent.includes('Pasa la revisión') && lis[iP].textContent.includes(notas[iP].revisa));
  const iR = notas.findIndex((n) => n.veredicto === 'rechazado');
  assert.match(lis[iR].className, /v-rechazado/);
  assert.ok(lis[iR].textContent.includes('Rechazamos este intento porque cambiaba tu artículo; usamos tu foto real.'));
  assert.equal(lis[iR].children[0].textContent, '✕');
  const pedida = w.red.llamadas.find((x) => x.url === notas[iR].comparacion);
  assert.ok(pedida, 'pidió la comparación');
  assert.equal(pedida.headers['X-Owner-Token'], token);
  const comp = bajo(lis[iR]).find((e) => e.tag === 'figure');
  assert.equal(comp.hidden, false, 'y la muestra cuando llega');
  assert.equal(bajo(comp).find((e) => e.tag === 'img').src, 'blob:x');
  // Una segunda consulta con lo mismo no duplica nada.
  await w.tick();
  assert.equal(w.$('lista-pasos').children.length, notas.length);
  assert.equal(w.$('equipo').children.length, job.equipo.length);
  assert.equal(bajo(lis[iC]).filter((e) => e.tag === 'img').length, 1);
});

test('web: un video con personaje avisa que la persona es de IA; uno de producto no', async () => {
  const id = UGC.creado.id;
  for (const [plantilla, seVe] of [['ugc', true], ['presentador', true], ['producto', false]]) {
    const body = { ...UGC.listo, resultado: { ...UGC.listo.resultado, plantilla } };
    const w = await abrirWeb({ guardado: { 'pev.job': id }, rutas: { [`GET /api/jobs/${id}`]: () => ({ status: 200, body }), 'GET /files/.*': () => ({ status: 200 }) } });
    assert.deepEqual(visible(w), ['v-resultado']);
    assert.equal(w.$('nota-personaje').hidden, !seVe, plantilla);
  }
  assert.equal(UGC.listo.resultado.plantilla, 'ugc');
  assert.ok(UGC.listo.resultado.sugerencias.some((s) => /^Tu video ya trae voz/.test(s.tip)), 'la sugerencia de música no da a entender que el video va sin sonido');
  assert.ok(!UGC.listo.resultado.sugerencias.some((s) => /^Ponle música/.test(s.tip)));
});

test('web: si «Cambiar algo» falló, se ve el video anterior con el aviso del servidor; sin fallo no hay aviso', async () => {
  const id = REAL.creado.id;
  const fallido = { aviso: 'No pudimos hacer ese cambio; aquí sigue tu video anterior.', motivo: 'Algo falló de nuestro lado.' };
  const abrir = (resultado) => abrirWeb({ guardado: { 'pev.job': id }, rutas: { [`GET /api/jobs/${id}`]: () => ({ status: 200, body: { ...REAL.listo, resultado } }), 'GET /files/.*': () => ({ status: 200 }) } });
  const w = await abrir({ ...REAL.listo.resultado, cambio_fallido: fallido });
  assert.deepEqual(visible(w), ['v-resultado']);
  assert.equal(w.$('aviso-cambio').hidden, false);
  assert.match(w.$('aviso-cambio').textContent, /^No pudimos hacer ese cambio; aquí sigue tu video anterior\. Algo falló de nuestro lado\. Puedes pedir otro cambio/);
  assert.equal(w.$('t-resultado').textContent, 'Tu video sigue aquí');
  assert.equal(w.$('video').src, REAL.listo.resultado.video.url);
  assert.equal(w.$('btn-cambiar').hidden, false, 'puede pedir otro cambio');
  const w2 = await abrir(REAL.listo.resultado);
  assert.equal(w2.$('aviso-cambio').hidden, true);
  assert.equal(w2.$('t-resultado').textContent, 'Tu video está listo');
});

test('web: sin foto, de la portada al video (el botón sale si el servidor lo ofrece y el envío no lleva foto)', async () => {
  const { id } = UGC.creado;
  const w = await abrirWeb({ rutas: { 'GET /api/health': () => ({ status: 200, body: { ok: true, servicios: true, simulado: true } }), 'POST /api/jobs': () => ({ status: 201, body: UGC.creado }), [`GET /api/jobs/${id}`]: () => ({ status: 200, body: UGC.listo }), 'GET /files/.*': () => ({ status: 200 }) } });
  assert.equal(w.$('btn-sin-foto').hidden, false);
  assert.equal(w.$('sello-simulado').hidden, false, 'en modo simulado se dice que las piezas son de ejemplo');
  await w.$('btn-sin-foto').emitir('click');
  assert.deepEqual(visible(w), ['v-texto']);
  assert.equal(w.$('txt-sin-foto').hidden, false);
  w.$('in-texto').value = 'Hago declaraciones de impuestos, cobro 500';
  await w.$('f-texto').emitir('submit'); await w.asentar();
  const c = w.red.llamadas.find((x) => x.method === 'POST' && x.url === '/api/jobs');
  assert.equal(c.body.campos.texto, 'Hago declaraciones de impuestos, cobro 500');
  assert.equal('foto' in c.body.campos, false);
  assert.deepEqual(visible(w), ['v-resultado']);
  // Y si el servidor no lo ofrece, el botón no sale.
  const w2 = await abrirWeb({ rutas: { 'GET /api/health': () => ({ status: 200, body: { ok: true, servicios: false } }) } });
  assert.equal(w2.$('btn-sin-foto').hidden, true);
});

// ---------- tu negocio (nombre y logo, opcionales) ----------
const LOGO_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const rutasServicio = (extra = {}) => ({ 'GET /api/health': () => ({ status: 200, body: { ok: true, servicios: true } }), 'POST /api/jobs': () => ({ status: 201, body: UGC.creado }), [`GET /api/jobs/${UGC.creado.id}`]: () => ({ status: 200, body: UGC.listo }), 'GET /files/.*': () => ({ status: 200 }), ...extra });
class LectorFalso { readAsDataURL() { this.result = LOGO_URL; this.onload(); } }

test('web: el negocio guardado se precarga, se avisa que se usará y viaja con el encargo (nombre y logo)', async () => {
  const w = await abrirWeb({ guardado: { 'pev.negocio': JSON.stringify({ nombre: 'Velas Luna', logo: LOGO_URL }) }, rutas: rutasServicio() });
  assert.equal(w.$('in-negocio').value, 'Velas Luna');
  assert.equal(w.$('negocio-recordado').hidden, false, 'dice que usaremos esos datos');
  assert.equal(w.$('mini-logo').hidden, false); assert.equal(w.$('mini-logo').src, LOGO_URL);
  assert.equal(w.$('btn-quitar-logo').hidden, false);
  await w.$('btn-sin-foto').emitir('click');
  w.$('in-texto').value = 'Hago velas de soya, cuestan 300';
  await w.$('f-texto').emitir('submit'); await w.asentar();
  const c = w.red.llamadas.find((x) => x.method === 'POST' && x.url === '/api/jobs');
  assert.equal(c.body.campos.negocio, 'Velas Luna');
  assert.equal(c.body.campos.logo.type, 'image/png'); assert.ok(c.body.campos.logo.size > 20, 'el logo va como archivo');
  // «Quitar» borra el logo guardado y conserva el nombre.
  await w.$('btn-quitar-logo').emitir('click');
  assert.equal(w.$('mini-logo').hidden, true);
  assert.deepEqual(JSON.parse(w.localStorage.getItem('pev.negocio')), { nombre: 'Velas Luna', logo: '' });
});

test('web: nombre y logo nuevos se guardan en el teléfono; sin negocio el encargo va igual que antes', async () => {
  const w = await abrirWeb({ rutas: rutasServicio(), extra: { FileReader: LectorFalso } });
  assert.equal(w.$('negocio-recordado').hidden, true); assert.equal(w.$('mini-logo').hidden, true);
  await w.$('btn-sin-foto').emitir('click');
  w.$('in-negocio').value = '  Café   1910 ';
  await w.$('in-logo').emitir('change', { target: { files: [{ type: 'image/png', size: 900 }], value: 'x' } }); await w.asentar();
  assert.equal(w.$('mini-logo').src, LOGO_URL);
  assert.deepEqual(JSON.parse(w.localStorage.getItem('pev.negocio')), { nombre: 'Café 1910', logo: LOGO_URL });
  // Un archivo que no es imagen se rechaza con un aviso y no cambia nada.
  await w.$('in-logo').emitir('change', { target: { files: [{ type: 'application/pdf', size: 900 }], value: 'x' } });
  assert.equal(w.$('e-logo').hidden, false); assert.equal(w.$('mini-logo').src, LOGO_URL);
  // Sin negocio: ni `negocio` ni `logo` en el envío.
  const w2 = await abrirWeb({ rutas: rutasServicio() });
  await w2.$('btn-sin-foto').emitir('click');
  w2.$('in-texto').value = 'Hago declaraciones de impuestos, cobro 500';
  await w2.$('f-texto').emitir('submit'); await w2.asentar();
  const c = w2.red.llamadas.find((x) => x.method === 'POST' && x.url === '/api/jobs');
  assert.equal('negocio' in c.body.campos, false); assert.equal('logo' in c.body.campos, false);
  assert.equal(w2.localStorage.getItem('pev.negocio'), null);
  assert.deepEqual(visible(w2), ['v-resultado']);
});

test('web: si el teléfono no deja guardar el logo (cuota), se avisa, se usa en este video y el nombre sí se guarda', async () => {
  const almacen = almacenLocal();
  const poner = almacen.setItem;
  almacen.setItem = (k, v) => { if (String(v).length > 80) throw new Error('QuotaExceededError'); return poner(k, v); };
  const w = await abrirWeb({ rutas: rutasServicio(), extra: { FileReader: LectorFalso }, almacen });
  await w.$('btn-sin-foto').emitir('click');
  w.$('in-negocio').value = 'Velas Luna';
  await w.$('in-logo').emitir('change', { target: { files: [{ type: 'image/png', size: 900 }], value: 'x' } }); await w.asentar();
  assert.match(w.$('e-logo').textContent, /no pudimos guardarlo/);
  assert.deepEqual(JSON.parse(almacen.getItem('pev.negocio')), { nombre: 'Velas Luna', logo: '' });
  w.$('in-texto').value = 'Hago velas de soya, cuestan 300';
  await w.$('f-texto').emitir('submit'); await w.asentar();
  const c = w.red.llamadas.find((x) => x.method === 'POST' && x.url === '/api/jobs');
  assert.equal(c.body.campos.negocio, 'Velas Luna'); assert.ok(c.body.campos.logo, 'el logo sí va en este video');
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
