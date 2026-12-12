// Bloque 3.7 — Contrato servidor → paneles. Las respuestas que se les dan a web/app.js y a deska/ponlo-en-venta/app.js
// son las que el servidor REAL (en modo simulado) contesta: se capturan aquí mismo y se reproducen en un DOM mínimo.
//  - `pasos`: los dos paneles leen los campos que el servidor manda (tipo, nombre, titulo, detalle, texto, ok).
//  - Reanudación de la web: un error de red o un 5xx al volver NO borra el trabajo guardado; un 404 sí.
//  - Llave del dueño: los dos paneles guardan el `token` de la creación y lo mandan en /cambio; un trabajo viejo sin llave sigue funcionando.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearDom, crearRed, ejecutarPagina } from './_dom.mjs';
import { levantar, resultadoSimulado, espera } from './_servidor.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web', 'app.js'), DESKA = path.join(ROOT, 'deska', 'ponlo-en-venta', 'app.js');

// ---------- respuestas reales del servidor ----------
let S, S2, S3, REAL, UGC, HOLD; // REAL = { creado: {id, token}, trabajando: {...con pasos}, listo: {...} }; UGC = lo mismo con el ejemplo de la plantilla con personaje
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
    if (!t2 && j.status === 'trabajando' && j.pasos.some((p) => p.imagen) && j.pasos.some((p) => p.veredicto === 'rechazado')) t2 = j;
    if (j.status === 'listo') l2 = j;
    await espera(40);
  }
  assert.ok(t2 && l2, 'capturé el ejemplo con personaje a medias y al final');
  UGC = { creado: c2, trabajando: t2, listo: l2 };
  // Tercero: el camino en que el personaje sostiene el artículo (PEV_UGC_HOLD), el único con comparación lado a lado.
  S3 = await levantar(null, { PEV_FAKE_MS: '2500', PEV_UGC_HOLD: 'ref' });
  const c3 = await (await fetch(S3.url + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: 'Vendo esta vela en $300', foto }) })).json();
  let t3;
  for (let i = 0; i < 300 && !t3; i++) {
    const j = await (await fetch(`${S3.url}/api/jobs/${c3.id}`)).json();
    if (j.status === 'trabajando' && j.pasos.some((p) => p.imagen) && j.pasos.some((p) => p.comparacion)) t3 = j;
    await espera(40);
  }
  assert.ok(t3, 'capturé el ejemplo con comparación a medias');
  HOLD = { creado: c3, trabajando: t3 };
});
after(() => { S?.proc.kill('SIGKILL'); S2?.proc.kill('SIGKILL'); S3?.proc.kill('SIGKILL'); });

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
  return { ...dom, red, localStorage, window };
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
  const { id, token } = HOLD.creado, job = HOLD.trabajando;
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
  // El encabezado no afirma un número de «ayudantes de IA»; el `tipo` de cada integrante viaja en los datos pero no se muestra.
  assert.ok(job.equipo.every((m) => ['ia', 'regla', 'programa'].includes(m.tipo)), 'el servidor dice qué es cada integrante');
  assert.equal(job.equipo.find((m) => m.agente === 'render').tipo, 'programa', 'el editor es un programa, no IA');
  assert.equal(UGC.trabajando.equipo.find((m) => m.agente === 'fidelidad').tipo, 'regla', 'en el anuncio con personaje el revisor del artículo no usa un modelo');
  assert.equal(job.equipo.find((m) => m.agente === 'fidelidad').tipo, 'ia', 'salvo cuando el personaje sostiene el artículo: ahí sí compara un modelo');
  assert.ok(!/\d|ayudantes|IA/.test(w.$('equipo-resumen').textContent));
  assert.equal(estadoDe('Editor').children.length, 3, 'sin marca de tipo');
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
  assert.equal(lis[iR].children[0].textContent, '↻', 'una corrección, no un tache: no es una falla del video');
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

// ---------- «Cuéntanos»: ejemplos, datos y tono ----------
const FUENTE = readFileSync(WEB, 'utf8');
// La lista de ejemplos, tal como está escrita en web/app.js (un literal sin código).
const EJEMPLOS = new Function('return ' + /const EJEMPLOS = (\{[\s\S]*?\n  \});/.exec(FUENTE)[1])();
const azar = (n) => Object.assign(Object.create(Math), { random: () => n });
const elegirFoto = (w) => w.$('in-foto').emitir('change', { target: { files: [{ type: 'image/jpeg', size: 5000 }] } });
const pulsado = (b) => b.getAttribute('aria-pressed') === 'true';

test('web: el ejemplo del campo sale de la lista (una para producto y otra para servicio) y cambia con el azar', async () => {
  for (const lista of [EJEMPLOS.producto, EJEMPLOS.servicio]) assert.ok(lista.length >= 4 && lista.length <= 5 && new Set(lista).size === lista.length);
  assert.ok(!EJEMPLOS.producto.some((e) => EJEMPLOS.servicio.includes(e)), 'conjuntos separados');
  assert.ok(![...EJEMPLOS.producto, ...EJEMPLOS.servicio].some((e) => /vela|cobra 500/i.test(e)), 'ya no es nuestro caso de prueba');
  const vistos = new Set();
  for (const n of [0, 0.3, 0.55, 0.8, 0.999]) {
    const w = await abrirWeb({ rutas: rutasServicio(), extra: { Math: azar(n) } });
    await elegirFoto(w);
    assert.deepEqual(visible(w), ['v-texto']);
    const p = w.$('in-texto').placeholder;
    assert.ok(EJEMPLOS.producto.some((e) => p === 'Por ejemplo: ' + e), p);
    vistos.add(p);
    await w.$('btn-sin-foto').emitir('click');
    const s = w.$('in-texto').placeholder;
    assert.ok(EJEMPLOS.servicio.some((e) => s === 'Por ejemplo: ' + e), s);
    assert.match(w.$('p-texto').textContent, /^Qué servicio das y qué lo hace especial/);
  }
  assert.ok(vistos.size >= 4, 'rota entre los ejemplos');
});

test('web: un chip de dato abre su campo, se quita con otro toque o con la ✕, y lo escrito ahí se compone en el texto sin tocar lo escrito a mano', async () => {
  const w = await abrirWeb({ rutas: rutasServicio() });
  await w.$('btn-sin-foto').emitir('click');
  const chips = () => w.$('chips-datos').children, campos = () => w.$('campos-datos').children, tonos = () => w.$('chips-tono').children;
  assert.deepEqual(chips().map((b) => b.textContent), ['Precio', 'Horario', 'Zona o ciudad', 'Cita o contacto']);
  assert.equal(campos().length, 0); assert.ok(chips().every((b) => !pulsado(b)));
  // Precio: se activa, muestra su campo y se escribe.
  await chips()[0].emitir('click');
  assert.ok(pulsado(chips()[0])); assert.equal(campos().length, 1);
  const campo = (i) => campos()[i].children[1], quitar = (i) => campos()[i].children[2];
  assert.equal(campos()[0].children[0].textContent, 'Precio');
  campo(0).value = '999'; await campo(0).emitir('input');
  // Otro toque al chip lo quita y borra su dato; al volver a activarlo el campo está vacío.
  await chips()[0].emitir('click');
  assert.equal(campos().length, 0); assert.ok(!pulsado(chips()[0]));
  assert.equal(w.localStorage.getItem('pev.extras'), null);
  await chips()[0].emitir('click');
  assert.equal(campo(0).value, '');
  campo(0).value = ' 220 '; await campo(0).emitir('input');
  await chips()[1].emitir('click');
  campo(1).value = 'lunes a sábado, de 9 a 6.'; await campo(1).emitir('input');
  // La ✕ quita el dato igual que el chip.
  await chips()[2].emitir('click');
  campo(2).value = 'Zapopan'; await campo(2).emitir('input');
  assert.equal(campos().length, 3);
  await quitar(2).emitir('click');
  assert.equal(campos().length, 2); assert.ok(!pulsado(chips()[2]));
  // Un chip activo con el campo vacío no añade nada.
  await chips()[3].emitir('click');
  // Tono: uno a la vez y se puede quitar.
  assert.deepEqual(tonos().map((b) => b.textContent), ['Cercano', 'Elegante', 'Divertido', 'Directo', 'De temporada']);
  await tonos()[1].emitir('click'); assert.deepEqual(tonos().map(pulsado), [false, true, false, false, false]);
  await tonos()[1].emitir('click'); assert.ok(tonos().every((b) => !pulsado(b)));
  await tonos()[2].emitir('click'); await tonos()[0].emitir('click');
  assert.deepEqual(tonos().map(pulsado), [true, false, false, false, false]);
  assert.deepEqual(JSON.parse(w.localStorage.getItem('pev.extras')), { datos: { precio: ' 220 ', horario: 'lunes a sábado, de 9 a 6.', cita: '' }, tono: 'cercano' });
  const mano = 'Corto y peino a domicilio.  Llevo todo';
  w.$('in-texto').value = mano;
  await w.$('f-texto').emitir('submit'); await w.asentar();
  const c = w.red.llamadas.find((x) => x.method === 'POST' && x.url === '/api/jobs');
  assert.equal(c.body.campos.texto, `${mano}\nPrecio: 220 pesos. Horario: lunes a sábado, de 9 a 6. Quiero un tono cercano.`);
  assert.equal(w.$('in-texto').value, mano, 'lo escrito a mano no cambia');
  assert.equal(w.$('txt-encargo').textContent, c.body.campos.texto, 'y la persona ve lo que se envió');
});

test('web: sin chips el texto viaja tal cual; con foto los datos son los de producto y un precio con letras no se retoca', async () => {
  const w = await abrirWeb({ rutas: rutasServicio() });
  await elegirFoto(w);
  assert.deepEqual(w.$('chips-datos').children.map((b) => b.textContent), ['Precio', 'Horario', 'Entrega o envíos', 'Zona o ciudad']);
  await w.$('chips-datos').children[0].emitir('click');
  const inp = w.$('campos-datos').children[0].children[1];
  inp.value = '$95 la hogaza'; await inp.emitir('input');
  w.$('in-texto').value = 'Pan de masa madre';
  await w.$('f-texto').emitir('submit'); await w.asentar();
  assert.equal(w.red.llamadas.find((x) => x.method === 'POST' && x.url === '/api/jobs').body.campos.texto, 'Pan de masa madre\nPrecio: $95 la hogaza.');
});

// ---------- «Tus videos» ----------
const ID_B = 'b'.repeat(24), ID_C = 'c'.repeat(24);
const guardados = (w) => JSON.parse(w.localStorage.getItem('pev.videos') || '[]');

test('web: «Tus videos» guarda el trabajo al crearlo y lo actualiza al terminar (título, miniatura); máximo 10, el más nuevo arriba', async () => {
  const { id, token } = REAL.creado;
  const viejos = Array.from({ length: 10 }, (_, i) => ({ id: String(i).repeat(24), token: 't', titulo: 'Viejo ' + i, fecha: Date.now() - 1000 * (i + 1), poster: '', estado: 'listo', texto: 'x' }));
  let listo = false;
  const w = await abrirWeb({ guardado: { 'pev.videos': JSON.stringify(viejos) }, rutas: { 'POST /api/jobs': () => ({ status: 201, body: REAL.creado }), [`GET /api/jobs/${id}`]: () => ({ status: 200, body: listo ? REAL.listo : REAL.trabajando }), 'GET /files/.*': () => ({ status: 200 }) } });
  assert.equal(w.$('tus-videos').hidden, false); assert.equal(w.$('btn-videos').hidden, false);
  assert.equal(w.$('lista-videos').children.length, 10);
  await elegirFoto(w);
  w.$('in-texto').value = 'Vendo velas de soya en $500';
  await w.$('f-texto').emitir('submit'); await w.asentar();
  assert.deepEqual(visible(w), ['v-trabajando']);
  let l = guardados(w);
  assert.equal(l.length, 10, 'no pasa de 10');
  assert.equal(l[0].id, id); assert.equal(l[0].token, token); assert.equal(l[0].estado, 'haciendo'); assert.equal(l[0].texto, 'Vendo velas de soya en $500');
  assert.equal(l[0].titulo, 'Vendo velas de soya en $500'); assert.equal(typeof l[0].fecha, 'number'); assert.equal(l[0].poster, '');
  assert.equal(l.at(-1).id, viejos[8].id, 'sale el más viejo');
  listo = true; await w.tick();
  assert.deepEqual(visible(w), ['v-resultado']);
  l = guardados(w);
  assert.equal(l[0].estado, 'listo'); assert.equal(l[0].poster, REAL.listo.resultado.video.poster); assert.equal(l[0].titulo, REAL.listo.resultado.publicacion.titulo);
  // «Empezar otro» ya no pierde el video: sigue en la lista, con su miniatura, y no pide confirmar.
  let preguntas = 0; w.window.confirm = () => { preguntas++; return true; };
  await w.$('btn-nuevo').emitir('click');
  assert.equal(preguntas, 0); assert.deepEqual(visible(w), ['v-foto']);
  assert.equal(w.localStorage.getItem('pev.job'), null);
  const li = w.$('lista-videos').children[0];
  assert.ok(li.textContent.includes(REAL.listo.resultado.publicacion.titulo) && li.textContent.includes('Listo'));
  assert.equal(bajo(li).find((e) => e.tag === 'img').src, REAL.listo.resultado.video.poster);
});

test('web: tocar uno de «Tus videos» abre su resultado con su llave; si el servidor dice 404 se marca «ya no está disponible» y se puede quitar', async () => {
  const { id, token } = REAL.creado;
  const lista = [
    { id, token, titulo: 'Velas de soya', fecha: Date.now() - 3600e3, poster: `/files/${id}/video.jpg?v=1`, estado: 'listo', texto: 'Vendo velas' },
    { id: ID_B, token: 'llave-b', titulo: 'Pan de masa madre', fecha: Date.now() - 7200e3, poster: `/files/${ID_B}/video.jpg?v=1`, estado: 'listo', texto: 'Vendo pan' },
    { id: ID_C, token: 'llave-c', titulo: 'Café de la semana pasada', fecha: Date.now() - 3 * 86400e3, poster: `/files/${ID_C}/video.jpg?v=1`, estado: 'listo', texto: 'Vendo café' },
  ];
  const no = () => ({ status: 404, body: { error: 'No encontré ese video.' } });
  const w = await abrirWeb({ guardado: { 'pev.videos': JSON.stringify(lista) }, rutas: { [`GET /api/jobs/${id}`]: () => ({ status: 200, body: REAL.listo }), [`GET /api/jobs/${ID_B}`]: no, [`GET /api/jobs/${ID_C}`]: no, 'GET /files/.*': () => ({ status: 200 }) } });
  assert.deepEqual(visible(w), ['v-foto']);
  const items = () => w.$('lista-videos').children;
  // El de hace tres días se revisó solo al abrir la página (el servidor los borra al día); el de hace dos horas, no.
  assert.equal(guardados(w)[2].estado, 'caduco'); assert.equal(guardados(w)[1].estado, 'listo');
  assert.ok(items()[2].textContent.includes('Ya no está disponible'));
  assert.equal(w.red.llamadas.filter((x) => x.url.includes(ID_B)).length, 0);
  // Tocar uno que el servidor ya no tiene: se queda en la portada, se marca y se ofrece quitarlo.
  await items()[1].children[0].emitir('click'); await w.asentar();
  assert.deepEqual(visible(w), ['v-foto']);
  assert.equal(guardados(w)[1].estado, 'caduco');
  assert.ok(items()[1].textContent.includes('Ya no está disponible') && items()[1].textContent.includes('Pan de masa madre'));
  assert.equal(items()[1].children[0].disabled, true);
  assert.equal(bajo(items()[1]).filter((e) => e.tag === 'img').length, 0, 'sin miniatura rota');
  assert.equal(items()[1].children[1].textContent, 'Quitar de la lista');
  await items()[1].children[1].emitir('click');
  assert.deepEqual(guardados(w).map((v) => v.id), [id, ID_C]);
  assert.equal(items().length, 2);
  // Tocar uno disponible: abre su resultado y manda su llave.
  await items()[0].children[0].emitir('click'); await w.asentar();
  assert.deepEqual(visible(w), ['v-resultado']);
  assert.equal(w.$('video').src, REAL.listo.resultado.video.url);
  assert.equal(w.red.llamadas.findLast((x) => x.url === `/api/jobs/${id}`).headers['X-Owner-Token'], token);
  assert.equal(w.localStorage.getItem('pev.job'), id);
  // Y desde ahí se le puede pedir un cambio con esa misma llave.
  assert.equal(w.localStorage.getItem('pev.token'), `${id}:${token}`);
  // Sin videos guardados el bloque y el botón de la barra no salen.
  const w2 = await abrirWeb({ rutas: {} });
  assert.equal(w2.$('tus-videos').hidden, true); assert.equal(w2.$('btn-videos').hidden, true);
});

test('web: si al pedir un cambio el video ya no existe (404), se ofrece empezar de nuevo con el mismo texto y se recupera el encargo', async () => {
  const { id, token } = UGC.creado;
  const entrada = { id, token, titulo: 'Estética', fecha: Date.now() - 1000, poster: '', estado: 'listo', texto: 'Corto y peino a domicilio', datos: { precio: '150' }, tono: 'cercano', sinFoto: true };
  const w = await abrirWeb({ guardado: { 'pev.job': id, 'pev.videos': JSON.stringify([entrada]) }, rutas: rutasServicio({ [`POST /api/jobs/${id}/cambio`]: () => ({ status: 404, body: { error: 'No encontré ese video. Puede que ya se haya borrado (los guardamos un día).' } }) }) });
  assert.deepEqual(visible(w), ['v-resultado']);
  assert.equal(w.$('btn-mismo-texto').hidden, true);
  w.$('in-cambio').value = 'Hazlo más corto.';
  await w.$('f-cambio').emitir('submit', { submitter: w.$('btn-x') }); await w.asentar();
  assert.match(w.$('e-cambio').textContent, /^Ese video ya se borró/);
  assert.equal(w.$('btn-mismo-texto').hidden, false);
  assert.equal(guardados(w)[0].estado, 'caduco');
  await w.$('btn-mismo-texto').emitir('click');
  assert.deepEqual(visible(w), ['v-texto']);
  assert.equal(w.$('in-texto').value, 'Corto y peino a domicilio');
  assert.equal(w.$('campos-datos').children[0].children[1].value, '150');
  assert.ok(pulsado(w.$('chips-tono').children[0]));
  assert.equal(w.localStorage.getItem('pev.job'), null);
});

// ---------- hallazgos de los testers (uso real) ----------
test('web: un id roto en pev.job no deja la página consultando para siempre: se limpia y abre la portada', async () => {
  const w = await abrirWeb({ guardado: { 'pev.job': '../../etc', 'pev.token': 'x:y' }, rutas: {} });
  assert.deepEqual(visible(w), ['v-foto']);
  assert.equal(w.localStorage.getItem('pev.job'), null);
  assert.equal(w.red.llamadas.filter((x) => x.url.startsWith('/api/jobs')).length, 0);
  // Y si el servidor contesta 400 a un id con buena forma, igual.
  const id = 'd'.repeat(24);
  const w2 = await abrirWeb({ guardado: { 'pev.job': id }, rutas: { [`GET /api/jobs/${id}`]: () => ({ status: 400, body: { error: 'Esa dirección no es válida.' } }) } });
  assert.deepEqual(visible(w2), ['v-foto']); assert.equal(w2.localStorage.getItem('pev.job'), null);
});

test('web: el aviso de «no pudimos hacer ese cambio» sale una vez; al reabrir el mismo video ya no', async () => {
  const id = REAL.creado.id, almacen = almacenLocal({ 'pev.job': id });
  const body = { ...REAL.listo, resultado: { ...REAL.listo.resultado, cambio_fallido: { aviso: 'No pudimos hacer ese cambio; aquí sigue tu video anterior.' } } };
  const rutas = { [`GET /api/jobs/${id}`]: () => ({ status: 200, body }), 'GET /files/.*': () => ({ status: 200 }) };
  const w = await abrirWeb({ almacen, rutas });
  assert.equal(w.$('aviso-cambio').hidden, false);
  const w2 = await abrirWeb({ almacen, rutas });
  assert.deepEqual(visible(w2), ['v-resultado']);
  assert.equal(w2.$('aviso-cambio').hidden, true); assert.equal(w2.$('t-resultado').textContent, 'Tu video está listo');
});

test('web: sin foto, lo que no se entregó no habla de «otra foto»; con foto sí', async () => {
  const id = UGC.creado.id, resultado = { entregable: false, video: null, publicacion: {}, bitacora: [], motivo: 'No pasó.', que_hacer: 'Vuelve a intentarlo.' };
  for (const [con_foto, boton] of [[false, 'Intentar otra vez'], [true, 'Intentar con otra foto']]) {
    const w = await abrirWeb({ guardado: { 'pev.job': id }, rutas: { [`GET /api/jobs/${id}`]: () => ({ status: 200, body: { id, status: 'no_entregable', pasos: [], version: 1, con_foto, resultado } }) } });
    assert.deepEqual(visible(w), ['v-no']);
    assert.equal(w.$('btn-no-reintentar').textContent, boton);
  }
});

test('web: en teléfono con Web Share de archivos, «Compartir mi video» es el botón principal y comparte el MP4; sin eso, descargar', async () => {
  const id = UGC.creado.id, compartidos = [];
  const rutas = { [`GET /api/jobs/${id}`]: () => ({ status: 200, body: UGC.listo }), 'GET /files/.*': () => ({ status: 200 }) };
  class Archivo { constructor(partes, nombre, o) { this.name = nombre; this.type = o?.type; } }
  const navigator = { canShare: (d) => Array.isArray(d.files) && d.files.length === 1, share: async (d) => { compartidos.push(d); } };
  const window = { scrollTo() {}, scrollY: 0, addEventListener() {}, confirm: () => true, matchMedia: () => ({ matches: true }) };
  const w = await abrirWeb({ guardado: { 'pev.job': id }, rutas, extra: { navigator, window, File: Archivo } });
  assert.equal(w.$('btn-compartir').hidden, false);
  assert.equal(w.$('btn-descargar').className, 'btn secundario grande');
  await w.$('btn-compartir').emitir('click'); await w.asentar();
  assert.equal(compartidos.length, 1);
  assert.equal(compartidos[0].files[0].name, 'mi-anuncio.mp4'); assert.equal(compartidos[0].files[0].type, 'video/mp4');
  assert.equal('url' in compartidos[0], false, 'se comparte el archivo, no una liga');
  const w2 = await abrirWeb({ guardado: { 'pev.job': id }, rutas });
  assert.equal(w2.$('btn-compartir').hidden, true);
  assert.equal(w2.$('btn-descargar').className, 'btn primario grande');
});

test('web: el código de acceso sirve aunque el navegador no deje guardar; uno que ya no vale se explica y regresa a «Cuéntanos»', async () => {
  const almacen = almacenLocal();
  almacen.setItem = () => { throw new Error('SecurityError'); };
  let n = 0;
  const w = await abrirWeb({ almacen, rutas: {
    'GET /api/health': () => ({ status: 200, body: { ok: true, requiere_codigo: true, servicios: true } }), 'POST /api/acceso': () => ({ status: 200, body: { ok: true } }),
    'POST /api/jobs': () => (++n === 1 ? { status: 401, body: { error: 'Ese código de acceso no es correcto.' } } : { status: 201, body: UGC.creado }),
    [`GET /api/jobs/${UGC.creado.id}`]: () => ({ status: 200, body: UGC.listo }), 'GET /files/.*': () => ({ status: 200 }),
  } });
  assert.deepEqual(visible(w), ['v-codigo']);
  w.$('in-codigo').value = 'viejo'; await w.$('f-codigo').emitir('submit'); await w.asentar();
  assert.deepEqual(visible(w), ['v-foto']);
  await w.$('btn-sin-foto').emitir('click');
  w.$('in-texto').value = 'Doy clases de guitarra a domicilio';
  await w.$('f-texto').emitir('submit'); await w.asentar();
  const primero = w.red.llamadas.find((x) => x.method === 'POST' && x.url === '/api/jobs');
  assert.equal(primero.headers['X-Access-Code'], 'viejo', 'el código viaja aunque no se pudo guardar');
  assert.deepEqual(visible(w), ['v-codigo']);
  assert.match(w.$('e-codigo').textContent, /^Ese código ya no es válido/);
  w.$('in-codigo').value = 'nuevo'; await w.$('f-codigo').emitir('submit'); await w.asentar();
  assert.deepEqual(visible(w), ['v-texto'], 'regresa a donde iba');
  assert.equal(w.$('in-texto').value, 'Doy clases de guitarra a domicilio');
  await w.$('f-texto').emitir('submit'); await w.asentar();
  assert.equal(w.red.llamadas.findLast((x) => x.method === 'POST' && x.url === '/api/jobs').headers['X-Access-Code'], 'nuevo');
  assert.deepEqual(visible(w), ['v-resultado']);
});

test('web: «Tus videos» pregunta por los que quedaron «haciendo» y los pone al día; ir a la lista suelta el trabajo en pantalla', async () => {
  const { id, token } = REAL.creado;
  const lista = [{ id, token, titulo: 'Velas', fecha: Date.now() - 60e3, poster: '', estado: 'haciendo', texto: 'Vendo velas' }, { id: ID_B, token: 't', titulo: 'Pan', fecha: Date.now() - 90e3, poster: '', estado: 'haciendo', texto: 'Vendo pan' }];
  const w = await abrirWeb({ guardado: { 'pev.videos': JSON.stringify(lista) }, rutas: { [`GET /api/jobs/${id}`]: () => ({ status: 200, body: REAL.listo }), [`GET /api/jobs/${ID_B}`]: () => ({ status: 200, body: { id: ID_B, status: 'error', pasos: [], error: 'x' } }), 'GET /files/.*': () => ({ status: 200 }) } });
  assert.deepEqual(visible(w), ['v-foto']);
  assert.deepEqual(guardados(w).map((v) => [v.id, v.estado]), [[id, 'listo']], 'el terminado queda listo y el que falló se quita');
  assert.equal(guardados(w)[0].poster, REAL.listo.resultado.video.poster);
  await w.$('lista-videos').children[0].children[0].emitir('click'); await w.asentar();
  assert.deepEqual(visible(w), ['v-resultado']); assert.equal(w.localStorage.getItem('pev.job'), id);
  await w.$('btn-videos').emitir('click');
  assert.deepEqual(visible(w), ['v-foto']); assert.equal(w.localStorage.getItem('pev.job'), null, 'al recargar no se reabre solo');
});

test('web: los avisos junto a los campos se borran al escribir; «Empezar otro» con borrador pide confirmar; sin red, un video ya hecho no dice «ya lo estamos haciendo»', async () => {
  const w = await abrirWeb({ rutas: rutasServicio() });
  await w.$('btn-sin-foto').emitir('click');
  w.$('in-texto').value = 'hola';
  await w.$('f-texto').emitir('submit');
  assert.equal(w.$('e-texto').hidden, false);
  w.$('in-texto').value = 'Doy clases de guitarra'; await w.$('in-texto').emitir('input');
  assert.equal(w.$('e-texto').hidden, true);
  let preguntas = 0; w.window.confirm = () => { preguntas++; return false; };
  await w.$('btn-nuevo').emitir('click');
  assert.equal(preguntas, 1); assert.deepEqual(visible(w), ['v-texto'], 'si dice que no, se queda con su borrador');
  // Sin red al volver a un video que ya estaba listo.
  const id = REAL.creado.id;
  const w2 = await abrirWeb({ guardado: { 'pev.job': id, 'pev.videos': JSON.stringify([{ id, token: 't', titulo: 'Velas', fecha: Date.now(), poster: '', estado: 'listo', texto: 'Vendo velas' }]) }, rutas: { [`GET /api/jobs/${id}`]: () => { throw new TypeError('Failed to fetch'); } } });
  assert.deepEqual(visible(w2), ['v-trabajando']);
  assert.equal(w2.$('t-trabajando').textContent, 'Tu video ya está hecho');
  assert.match(w2.$('p-espera').textContent, /^No hay conexión/);
});

// ---------- lo que ya no está en la web ----------
test('web: no queda micrófono ni dictado, ni enlace o botón de WhatsApp, ni «Marketplace»; el resultado descarga y copia', () => {
  const html = readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8'), css = readFileSync(path.join(ROOT, 'web', 'app.css'), 'utf8'), manifiesto = readFileSync(path.join(ROOT, 'web', 'manifest.webmanifest'), 'utf8');
  for (const [nombre, t] of [['index.html', html], ['app.js', FUENTE], ['app.css', css], ['manifest', manifiesto]]) {
    assert.ok(!/micr[oó]fono|dictado|d[ií]ctal[oa]|\bdictar\b/i.test(t), `${nombre}: sin micrófono ni dictado`);
    assert.ok(!/wa\.me|api\.whatsapp|whatsapp:\/\//i.test(t), `${nombre}: sin enlace a WhatsApp`);
    assert.ok(!/marketplace/i.test(t), `${nombre}: sin «Marketplace»`);
    assert.ok(!/ayudantes de (IA|inteligencia)/i.test(t), `${nombre}: sin «ayudantes de IA»`);
  }
  assert.ok(!/btn-whats|Mandar por WhatsApp|Mensaje para WhatsApp|pista-mic/.test(html + FUENTE));
  // WhatsApp solo aparece en la cita textual del negocio de ejemplo (sus palabras), no como destino ni acción.
  assert.equal((html.match(/WhatsApp/g) || []).length, 1);
  assert.match(html, /<blockquote>[^<]*WhatsApp[^<]*<\/blockquote>/);
  assert.match(html, /id="btn-descargar"[^>]*class="btn primario grande"|class="btn primario grande"[^>]*id="btn-descargar"/);
  assert.match(html, /Texto para tu publicación/);
  assert.ok(!/Lo que cuidamos|class="promesas"/.test(html), 'la sección de promesas ya no está');
  assert.match(html, /<footer[\s\S]*github\.com\/Saulloes\/ponloenventa[\s\S]*personaje creado con IA[\s\S]*Deskathon 2026[\s\S]*<\/footer>/);
  assert.equal((html.match(/class="bocina"/g) || []).length, 5, 'cada ejemplo del abanico tiene su bocina');
  assert.match(html, /un video de unos 10 segundos para tus redes: un personaje creado con IA presenta tu producto con tu foto real/);
  assert.ok(!/rechazó algo|✕ rechazó/.test(html + FUENTE + css), 'la leyenda dice «corrigió algo»');
  assert.match(html, /Copiar el texto de la publicación/);
  assert.ok(!/"orientation"/.test(manifiesto));
});

test('web: el resultado junta título y descripción en un solo texto copiable; la versión corta solo sale si el servidor la manda', async () => {
  const id = UGC.creado.id, pub = UGC.listo.resultado.publicacion;
  const abrir = (publicacion) => abrirWeb({ guardado: { 'pev.job': id }, rutas: { [`GET /api/jobs/${id}`]: () => ({ status: 200, body: { ...UGC.listo, resultado: { ...UGC.listo.resultado, publicacion } } }), 'GET /files/.*': () => ({ status: 200 }) } });
  const w = await abrir(pub);
  assert.equal(w.$('txt-market').textContent, pub.titulo + pub.descripcion);
  assert.equal(w.$('txt-whats').textContent, pub.whatsapp); assert.equal(w.$('panel-corto').hidden, false);
  assert.equal(w.$('btn-descargar').href, UGC.listo.resultado.video.url + '&descargar=1');
  assert.ok(UGC.listo.resultado.bitacora.every((b) => ['ia', 'regla', 'programa'].includes(b.tipo)), 'la bitácora dice qué es cada quien');
  const fid = UGC.listo.resultado.bitacora.findLast((b) => b.agente === 'fidelidad');
  assert.equal(fid.tipo, 'regla'); assert.match(fid.rol, /tu foto tal cual/);
  const w2 = await abrir({ titulo: pub.titulo, descripcion: pub.descripcion });
  assert.equal(w2.$('panel-corto').hidden, true);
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
