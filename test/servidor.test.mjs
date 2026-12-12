// Bloque 1.3 — El servidor solo sirve la versión APROBADA vigente; editar es privado (llave del dueño) y leer es por liga;
// las respuestas públicas no llevan diagnósticos, palabras del vendedor ni errores crudos.
// Servidor real en modo simulado (PEV_FAKE=1) con datos ficticios en un directorio temporal: no llama a ningún proveedor.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, mkdir, access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CODIGO = 'codigo-de-prueba';
const SECRETO = 'FRASE-PRIVADA-DEL-VENDEDOR-7731';
const existe = (f) => access(f).then(() => true, () => false);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const puertoLibre = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });

let base, FOTO;
const servidores = [];
async function levantar(extra = {}) {
  const port = await puertoLibre(), data = await mkdtemp(path.join(os.tmpdir(), 'pev-datos-'));
  // Entorno mínimo y explícito: el servidor de prueba no hereda llaves ni configuración de la máquina.
  const env = { PATH: process.env.PATH, PORT: String(port), DATA_DIR: data, PEV_FAKE: '1', PEV_FAKE_DIR: base, PEV_FAKE_MS: '900', PEV_ACCESS_CODE: CODIGO, PEV_MAX_JOBS_PER_DAY: '500', PEV_CONCURRENCY: '4', ...extra };
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.mjs')], { env, stdio: 'ignore' });
  const s = { url: `http://127.0.0.1:${port}`, data, proc };
  servidores.push(s);
  for (let i = 0; i < 100; i++) { try { if ((await fetch(s.url + '/api/health')).ok) return s; } catch { /* aún no escucha */ } await espera(100); }
  throw new Error('el servidor de prueba no arrancó');
}
const crear = async (s, texto = 'Vendo velas de soya en $500') => {
  const r = await fetch(s.url + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-code': CODIGO }, body: JSON.stringify({ texto: `${texto} ${SECRETO}`, foto: FOTO }) });
  assert.equal(r.status, 201);
  return r.json();
};
const ver = async (s, id) => (await fetch(`${s.url}/api/jobs/${id}`)).json();
async function terminar(s, id) {
  for (let i = 0; i < 150; i++) { const j = await ver(s, id); if (!['en_cola', 'trabajando'].includes(j.status)) return j; await espera(100); }
  throw new Error('el trabajo simulado no terminó');
}
const cambio = (s, id, cuerpo, cabeceras = {}) => fetch(`${s.url}/api/jobs/${id}/cambio`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-code': CODIGO, ...cabeceras }, body: JSON.stringify(cuerpo) });
// Carpeta de trabajo del motor de la última versión terminada (job.trabajo en job.json; cada intento corre en la suya).
const enTrabajo = async (s, id, nombre) => { const job = JSON.parse(await readFile(path.join(s.data, id, 'job.json'), 'utf8')); return path.join(s.data, id, job.trabajo || '', nombre); };
const archivo = (s, id, nombre, method = 'GET') => fetch(`${s.url}/files/${id}/${nombre}`, { method });

let A, B; // A: compatible (llave opcional). B: llave del dueño obligatoria.
before(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), 'pev-simulado-'));
  await mkdir(base, { recursive: true });
  await writeFile(path.join(base, 'video.mp4'), Buffer.from('video ficticio de prueba'));
  await sharp({ create: { width: 90, height: 160, channels: 3, background: '#335577' } }).jpeg().toFile(path.join(base, 'video.jpg'));
  await writeFile(path.join(base, 'publicacion.txt'), 'Velas de soya\n\nEn $500.\n');
  await writeFile(path.join(base, 'result.json'), JSON.stringify({
    entregable: true, sugerencias: [{ tip: 'Di dónde entregas', why: 'Es lo primero que preguntan.' }], facts: ['Precio: $500'],
    plan: { listing: { marketplace_title: 'Velas de soya', marketplace_description: 'En $500.', whatsapp_message: 'Vendo velas en $500.' }, decisions: ['Puse el precio al final.'] },
    fact_check: { ok: true, problems: [], claims: { ok: true } }, fidelity: { ok: true }, video: { path: path.join(base, 'video.mp4'), duration: 6, width: 1080, height: 1920 }, trace: [{ label: 'analista', cost_usd: 0 }],
    bitacora: [
      { agente: 'oido', rol: 'Oído: convierte el audio en texto', hizo: `Transcribí el audio: «${SECRETO}»`, porque: 'El vendedor habla.' },
      { agente: 'render', rol: 'Render: arma el video', hizo: 'Video de 6.0 s.', porque: 'Con herramientas deterministas.' },
      // Una nota con piezas mal formadas o fuera de la lista blanca: nada de eso debe salir.
      { agente: 'guionista', rol: 'Guionista: escribe lo que dice el personaje', hizo: 'Guion.', porque: 'Prueba.',
        ver: { guion: 'Mira\u0000 estas   velas. ' + 'muy largo '.repeat(80), imagen: '../foto.jpg', comparacion: 'foto.jpg', veredicto: 'aprobadísimo', revisa: '__proto__', otro: 'DATO-INTERNO-9917' } },
    ],
  }));
  FOTO = 'data:image/jpeg;base64,' + (await sharp({ create: { width: 320, height: 320, channels: 3, background: '#aa8844' } }).jpeg().toBuffer()).toString('base64');
  [A, B] = await Promise.all([levantar(), levantar({ PEV_OWNER_TOKEN: 'required' })]);
});
after(() => { for (const s of servidores) s.proc.kill(); });

test('dueño: al crear recibe su llave; el video aprobado se sirve por GET y HEAD solo en su versión', async () => {
  const { id, token } = await crear(A);
  assert.match(id, /^[a-f0-9]{24}$/);
  assert.ok(token && token.length >= 24, 'la creación devuelve la llave del dueño');
  const j = await terminar(A, id);
  assert.equal(j.status, 'listo');
  assert.equal(j.resultado.video.url, `/files/${id}/video.mp4?v=1&r=2`); // contrato que usa la web
  assert.ok(j.resultado.video.poster && j.resultado.publicacion.titulo && j.resultado.bitacora.length && j.resultado.decisiones.length && j.resultado.sugerencias.length);
  const g = await fetch(A.url + j.resultado.video.url);
  assert.equal(g.status, 200);
  assert.equal(g.headers.get('content-type'), 'video/mp4');
  assert.equal(await g.text(), 'video ficticio de prueba');
  assert.equal((await archivo(A, id, 'video.mp4', 'HEAD')).status, 200);
  assert.equal((await archivo(A, id, 'video.mp4?v=1&descargar=1')).status, 200);
  assert.equal((await archivo(A, id, 'publicacion.txt?v=1')).status, 200);
  assert.equal((await archivo(A, id, 'video.mp4?v=2')).status, 404, 'una versión que no es la aprobada no se sirve');
  assert.ok(await existe(path.join(A.data, id, 'aprobado', 'video.mp4')), 'las salidas aprobadas viven aparte de los archivos de trabajo');
});

test('«Tus videos» tiene su dirección: /videos responde 200 con el index (también al recargar); un archivo que no existe sigue siendo 404', async () => {
  const [inicio, videos] = await Promise.all([fetch(A.url + '/'), fetch(A.url + '/videos')]);
  assert.equal(videos.status, 200); assert.match(videos.headers.get('content-type'), /^text\/html/);
  const html = await videos.text();
  assert.equal(html, await inicio.text());
  assert.match(html, /<section id="v-videos"/);
  assert.equal((await fetch(A.url + '/videos', { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(A.url + '/videos.js')).status, 404);
});

test('archivos de trabajo: ni la foto del vendedor ni el estado interno se sirven', async () => {
  const { id } = await crear(A);
  await terminar(A, id);
  assert.ok(await existe(path.join(A.data, id, 'foto.jpg')), 'la foto existe como archivo de trabajo');
  for (const f of ['foto.jpg', 'job.json', 'analysis.json', 'result.json', 'cambios.json', 'aprobado/video.mp4'])
    for (const m of ['GET', 'HEAD']) assert.equal((await archivo(A, id, f, m)).status, 404, `${m} ${f}`);
});

test('lector de la liga: puede ver el resultado aprobado, pero no editar; el dueño sí', async () => {
  const { id, token } = await crear(B);
  const j = await terminar(B, id);
  // Lector: conoce el id (la liga) y hasta el código global, pero no la llave del dueño.
  assert.equal((await fetch(B.url + j.resultado.video.url)).status, 200);
  assert.equal((await cambio(B, id, { texto: 'ponle otro precio' })).status, 403, 'sin llave no se edita');
  assert.equal((await cambio(B, id, { texto: 'ponle otro precio', token: 'llave-equivocada' })).status, 403);
  assert.equal((await cambio(B, id, { texto: 'ponle otro precio' }, { 'x-owner-token': 'llave-equivocada' })).status, 403);
  assert.equal((await ver(B, id)).version, 1, 'los intentos rechazados no cambian nada');
  // El código global se conserva: la llave del dueño no lo sustituye.
  assert.equal((await cambio(B, id, { texto: 'hazlo más corto', token }, { 'x-access-code': 'otro-codigo' })).status, 401);
  // Dueño: con su llave (en el cuerpo o en la cabecera) sí.
  assert.equal((await cambio(B, id, { texto: 'hazlo más corto' }, { 'x-owner-token': token })).status, 202);
  assert.equal((await terminar(B, id)).status, 'listo');
  assert.equal((await cambio(B, id, { texto: 'ahora más largo', token })).status, 202);
  await terminar(B, id);
});

test('modo compatible: sin llave se acepta (clientes actuales), pero una llave equivocada nunca pasa', async () => {
  const { id, token } = await crear(A);
  await terminar(A, id);
  assert.equal((await cambio(A, id, { texto: 'hazlo más corto', token: 'llave-equivocada' })).status, 403);
  assert.equal((await cambio(A, id, { texto: 'hazlo más corto' }, { 'x-access-code': '' })).status, 401, 'el código global sigue siendo obligatorio');
  assert.equal((await cambio(A, id, { texto: 'hazlo más corto' })).status, 202);
  await terminar(A, id);
  assert.equal((await cambio(A, id, { texto: 'otro cambio', token })).status, 202);
  await terminar(A, id);
});

test('revisión en proceso: mientras se rehace no se sirve ningún video; al terminar, solo la versión nueva', async () => {
  const { id, token } = await crear(A);
  await terminar(A, id);
  assert.equal((await archivo(A, id, 'video.mp4?v=1')).status, 200);
  assert.equal((await cambio(A, id, { texto: 'hazlo más corto', token })).status, 202);
  const enProceso = await ver(A, id);
  assert.ok(['en_cola', 'trabajando'].includes(enProceso.status));
  assert.equal(enProceso.resultado, undefined);
  assert.ok(await existe(await enTrabajo(A, id, 'video.mp4')), 'el MP4 anterior sigue en la carpeta de trabajo');
  for (const f of ['video.mp4', 'video.mp4?v=1', 'video.mp4?v=2', 'video.jpg', 'publicacion.txt'])
    for (const m of ['GET', 'HEAD']) assert.equal((await archivo(A, id, f, m)).status, 404, `${m} ${f} durante la revisión`);
  const j = await terminar(A, id);
  assert.equal(j.status, 'listo');
  assert.equal(j.resultado.video.url, `/files/${id}/video.mp4?v=2&r=2`);
  assert.equal((await archivo(A, id, 'video.mp4?v=2')).status, 200);
  assert.equal((await archivo(A, id, 'video.mp4?v=1')).status, 404, 'la versión anterior ya no se sirve');
});

test('versión rechazada por fidelidad: el MP4 existe en trabajo pero GET y HEAD no lo sirven', async () => {
  const { id } = await crear(A, 'simular no entregable: vendo velas');
  const j = await terminar(A, id);
  assert.equal(j.status, 'no_entregable');
  assert.ok(await existe(await enTrabajo(A, id, 'video.mp4')), 'el motor dejó un MP4 rechazado en la carpeta de trabajo');
  for (const f of ['video.mp4', 'video.mp4?v=1', 'video.jpg', 'publicacion.txt'])
    for (const m of ['GET', 'HEAD']) assert.equal((await archivo(A, id, f, m)).status, 404, `${m} ${f}`);
  assert.equal(j.resultado.video, null);
  assert.deepEqual(j.resultado.publicacion, {}, 'el texto de un anuncio rechazado no se entrega');
  assert.equal(j.resultado.publicacion_url, undefined);
  assert.ok(j.resultado.motivo && j.resultado.que_hacer && Array.isArray(j.resultado.bitacora));
});

test('rechazo de hechos sin MP4: es un resultado válido (no un error) en el servidor', async () => {
  const { id } = await crear(A, 'simular rechazo: vendo velas');
  const j = await terminar(A, id);
  assert.equal(j.status, 'no_entregable');
  assert.equal(j.error, undefined);
  assert.equal(j.resultado.entregable, false);
  assert.equal(j.resultado.video, null);
  assert.match(j.resultado.motivo, /número/);
  assert.equal(await existe(await enTrabajo(A, id, 'video.mp4')), false);
  assert.equal((await archivo(A, id, 'video.mp4')).status, 404);
});

test('un cambio que falla (error, error público o no entregable) conserva la versión aprobada: se sigue sirviendo, con aviso, y se puede pedir otro cambio', async () => {
  const { id, token } = await crear(A);
  const v1 = await terminar(A, id);
  const trabajo1 = await enTrabajo(A, id, 'video.mp4');
  for (const [frase, motivo] of [['simular error', /^Algo falló de nuestro lado\.$/], ['simular rechazo', /número/], ['simular no entregable', /no se veía igual/], ['simular error publico', /No pudimos hacer el video/]]) {
    assert.equal((await cambio(A, id, { texto: frase, token })).status, 202, frase);
    const enProceso = await ver(A, id);
    assert.ok(['en_cola', 'trabajando'].includes(enProceso.status) && enProceso.resultado === undefined);
    assert.equal((await archivo(A, id, 'video.mp4?v=1')).status, 404, 'mientras se rehace no se sirve ningún video');
    const j = await terminar(A, id);
    assert.equal(j.status, 'listo', frase); assert.equal(j.error, undefined);
    assert.equal(j.resultado.cambio_fallido.aviso, 'No pudimos hacer ese cambio; aquí sigue tu video anterior.');
    assert.match(j.resultado.cambio_fallido.motivo, motivo, frase);
    assert.equal(j.resultado.video.url, v1.resultado.video.url, 'el video es el de la versión aprobada');
    assert.deepEqual(j.resultado.publicacion, v1.resultado.publicacion);
    for (const f of [j.resultado.video.url, j.resultado.video.poster, j.resultado.publicacion_url]) assert.equal((await fetch(A.url + f)).status, 200, f);
    assert.equal(await (await archivo(A, id, 'video.mp4')).text(), 'video ficticio de prueba');
    assert.equal((await archivo(A, id, `video.mp4?v=${j.version}`)).status, 404, 'la versión del intento fallido no existe');
    assert.equal(await enTrabajo(A, id, 'video.mp4'), trabajo1, 'el estado del motor sigue siendo el de la versión aprobada: el cambio fallido no se acumula');
    assert.ok(!JSON.stringify(j).includes(SECRETO) && !JSON.stringify(j).includes('error simulado'));
  }
  // Otro cambio, ahora sí: versión nueva, sin aviso, y la anterior deja de servirse.
  assert.equal((await cambio(A, id, { texto: 'hazlo más corto', token })).status, 202);
  const j = await terminar(A, id);
  assert.equal(j.status, 'listo'); assert.equal(j.resultado.cambio_fallido, undefined);
  assert.equal(j.resultado.video.url, `/files/${id}/video.mp4?v=${j.version}&r=2`); assert.equal(j.version, 6);
  assert.equal((await fetch(A.url + j.resultado.video.url)).status, 200);
  assert.equal((await archivo(A, id, 'video.mp4?v=1')).status, 404);
  // Los intentos fallidos sí contaron: el tope de cambios por video (5) no se salta.
  assert.equal((await cambio(A, id, { texto: 'otro fondo', token })).status, 429);
});

test('cambio fallido: si vence por tiempo se conserva la versión aprobada; un primer video que falla sigue siendo un error sin video', async () => {
  const s = await levantar({ PEV_JOB_TIMEOUT_MS: '2500', PEV_ABORT_GRACE_MS: '300', PEV_FAKE_MS: '600' });
  const { id, token } = await crear(s);
  assert.equal((await terminar(s, id)).status, 'listo');
  const lento = await levantar({ PEV_JOB_TIMEOUT_MS: '400', PEV_ABORT_GRACE_MS: '300', PEV_FAKE_MS: '600', DATA_DIR: s.data }); // mismo disco, tiempo límite más corto que el trabajo
  assert.equal((await cambio(lento, id, { texto: 'hazlo más corto', token })).status, 202);
  const j = await terminar(lento, id);
  assert.equal(j.status, 'listo');
  assert.match(j.resultado.cambio_fallido.motivo, /tardó demasiado/);
  assert.equal((await fetch(lento.url + j.resultado.video.url)).status, 200);
  const { id: id2 } = await crear(A, 'simular error: vendo velas');
  const e = await terminar(A, id2);
  assert.equal(e.status, 'error'); assert.equal(e.resultado, undefined);
  assert.equal((await archivo(A, id2, 'video.mp4')).status, 404);
});

test('respuestas públicas: sin palabras del vendedor, sin diagnósticos y sin errores crudos', async () => {
  const { id } = await crear(A, 'simular fallo interno: vendo velas');
  const durante = JSON.stringify(await ver(A, id));
  const j = await terminar(A, id);
  const publico = JSON.stringify(j) + durante;
  assert.ok(!publico.includes(SECRETO), 'el texto original del vendedor no sale (ni en la transcripción de la bitácora)');
  assert.ok(!publico.includes('proyecto-ficticio-000') && !publico.includes('Proveedor 403'), 'los errores crudos del proveedor no salen');
  for (const k of ['"fact_check"', '"fidelity"', '"trace"', '"facts"', '"plan"', '"token_hash"', '"texto":"Vendo', base]) assert.ok(!publico.includes(k), `no debe salir ${k}`);
  assert.ok(j.resultado.bitacora.some((b) => /fallo interno del servicio/.test(b.porque)), 'el motivo se da en términos generales');
  // Un error del motor tampoco sale crudo.
  const e = await crear(A, 'simular error: vendo velas');
  const je = await terminar(A, e.id);
  assert.equal(je.status, 'error');
  assert.ok(!/simulado|Error|stack/.test(je.error));
});

// ---------- plantillas con personaje: sin foto, plantilla ugc y piezas para la pantalla de espera ----------
const postJob = (s, cuerpo) => fetch(s.url + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-code': CODIGO }, body: JSON.stringify(cuerpo) });

test('plantilla ugc aceptada; sin foto se crea el trabajo por defecto (presentador); con PEV_SERVICIOS=off, 400', async () => {
  assert.equal((await (await fetch(A.url + '/api/health')).json()).servicios, true, 'sin foto viene encendido');
  const conFoto = await postJob(A, { texto: 'Vendo velas de soya en $500', foto: FOTO, plantilla: 'ugc' });
  assert.equal(conFoto.status, 201);
  assert.equal((await terminar(A, (await conFoto.json()).id)).resultado.plantilla, 'ugc');
  const sinFoto = await postJob(A, { texto: 'Hago declaraciones de impuestos, cobro 500' });
  assert.equal(sinFoto.status, 201);
  const j = await terminar(A, (await sinFoto.json()).id);
  assert.equal(j.status, 'listo');
  assert.equal(j.con_foto, false);
  assert.equal(j.resultado.plantilla, 'presentador');
  assert.equal((await postJob(A, { texto: 'Vendo velas de soya en $500', plantilla: 'producto' })).status, 400, 'la plantilla de producto sí necesita foto');
  const off = await levantar({ PEV_SERVICIOS: 'off' });
  assert.equal((await (await fetch(off.url + '/api/health')).json()).servicios, false);
  const r = await postJob(off, { texto: 'Hago declaraciones de impuestos, cobro 500' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /foto/);
});

test('piezas en `pasos`: llegan saneadas; lo que no está en la lista blanca no sale', async () => {
  const { id } = await crear(A);
  const j = await terminar(A, id);
  const n = j.pasos.find((p) => p.agente === 'guionista');
  assert.ok(n, 'la nota del guionista llegó');
  assert.ok(n.guion.startsWith('Mira estas velas. muy largo') && n.guion.length <= 320 && !/[\u0000-\u001f]/.test(n.guion), 'guion: texto plano, sin caracteres de control y acotado');
  for (const k of ['imagen', 'comparacion', 'veredicto', 'revisa', 'ver', 'otro']) assert.equal(k in n, false, `no debe salir ${k}`);
  await espera(300); // una publicación de imagen sería asíncrona: tampoco aparece después
  const publico = JSON.stringify(await ver(A, id));
  assert.ok(!publico.includes('DATO-INTERNO-9917') && !publico.includes('foto.jpg') && !publico.includes('/vista/'));
});

test('ejemplo simulado por defecto: imita el camino real (sin comparación lado a lado), con las palabras del vendedor y sin compromisos inventados', async () => {
  const C = await levantar({ PEV_FAKE_DIR: undefined, PEV_FAKE_MS: '700' });
  const { id } = await crear(C, 'Vendo velas de soya hechas a mano');
  const j = await terminar(C, id);
  assert.equal(j.status, 'listo');
  const notas = j.pasos.filter((p) => p.tipo === 'nota');
  assert.ok(!notas.some((p) => p.comparacion), 'la comparación lado a lado solo existe con PEV_UGC_HOLD');
  const rechazos = notas.filter((p) => p.veredicto === 'rechazado');
  assert.deepEqual(rechazos.map((p) => p.agente), ['escucha'], 'el rechazo de ejemplo es el del revisor de la grabación descartando una toma');
  assert.match(notas.find((p) => p.guion).guion, /^Vendo velas de soya hechas a mano.*simulado/i, 'el guion de muestra repite lo que se escribió y dice que es simulado');
  const todo = JSON.stringify(j);
  assert.ok(!/env[ií]os|300 pesos|\$300|en las manos|Marketplace/i.test(todo) && !todo.includes('WhatsApp'), 'ni compromisos, ni precio fijo, ni «en las manos», ni destinos');
  assert.match(j.resultado.publicacion.titulo, /^Vendo velas de soya hechas a mano.*\(ejemplo simulado\)$/);
  assert.equal(notas.findLast((p) => p.agente === 'fidelidad').titulo, 'Usó tu foto tal cual, sin redibujarla');
  // Sin foto: el analista solo leyó, no hay «revisor de tu artículo» y el video de muestra es el de un servicio (con persona y voz).
  const r = await fetch(C.url + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-code': CODIGO }, body: JSON.stringify({ texto: 'Doy clases de guitarra a domicilio' }) });
  const s = await terminar(C, (await r.json()).id);
  assert.equal(s.resultado.plantilla, 'presentador');
  assert.equal(s.pasos.find((p) => p.tipo === 'nota' && p.agente === 'analista').titulo, 'Leyó lo que escribiste');
  assert.ok(!s.pasos.some((p) => p.tipo === 'nota' && p.agente === 'fidelidad') && !s.resultado.bitacora.some((b) => b.agente === 'fidelidad'), 'sin foto no hay revisor del artículo');
  const { size } = await (await import('node:fs/promises')).stat(path.join(ROOT, 'web', 'ejemplos', 'neg-ingles.mp4'));
  assert.equal((await (await fetch(C.url + s.resultado.video.url)).arrayBuffer()).byteLength, size);
});

test('la nota temprana del revisor (solo el recorte de la foto) lleva su propio título y va marcada como parcial', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pev-recorte-'));
  await writeFile(path.join(dir, 'video.mp4'), Buffer.from('video ficticio de prueba'));
  await writeFile(path.join(dir, 'result.json'), JSON.stringify({
    entregable: true, sugerencias: [], plan: { listing: { marketplace_title: 'Velas', marketplace_description: 'Velas.', whatsapp_message: 'Velas.' }, decisions: [] }, fact_check: { ok: true, problems: [] }, fidelity: { ok: true }, video: {}, trace: [],
    bitacora: [
      { agente: 'analista', rol: 'Analista: mira tu foto', hizo: 'Vi: velas.', porque: 'Para encuadrar.' },
      { agente: 'fidelidad', rol: 'Verificador de fidelidad: compara contra tu foto original', hizo: 'El artículo cabe entero en la foto (ocupa 40% y no toca los bordes). Todavía no reviso si el contorno del recorte quedó parejo.', porque: 'Los píxeles se copian de la foto.', ok: true },
      { agente: 'render', rol: 'Render: arma el video', hizo: 'Video de 6.0 s.', porque: 'Determinista.' },
      { agente: 'fidelidad', rol: 'Verificador de fidelidad: compara contra tu foto original', hizo: 'Medí el artículo del video contra la foto: cambio de 1%.', porque: 'Tolerancia 8%.', ok: true },
    ],
  }));
  const D = await levantar({ PEV_FAKE_DIR: dir, PEV_FAKE_MS: '400' });
  const j = await terminar(D, (await crear(D)).id);
  const fid = j.pasos.filter((p) => p.tipo === 'nota' && p.agente === 'fidelidad');
  assert.deepEqual(fid.map((p) => [p.titulo, p.parcial === true]), [['Revisó el recorte de tu foto', true], ['Comparó el artículo del video con tu foto', false]]);
  assert.match(j.resultado.bitacora.find((b) => b.agente === 'fidelidad').rol, /antes de hacer el video/);
});

test('entradas raras no dan 500: URL mal codificada, JSON que no es objeto, nombres de archivo de Object y textos que no son texto', async () => {
  const cab = { 'content-type': 'application/json', 'x-access-code': CODIGO };
  for (const u of ['/%zz', '/api/jobs/%E0%A4%A', '/files/%E0%A4%A/video.mp4']) assert.ok([400, 404].includes((await fetch(A.url + u)).status), u);
  const { id, token } = await crear(A);
  await terminar(A, id);
  for (const cuerpo of ['null', '7', '[]', '"hola"']) {
    assert.equal((await fetch(A.url + '/api/jobs', { method: 'POST', headers: cab, body: cuerpo })).status, 400, `crear con ${cuerpo}`);
    assert.equal((await fetch(`${A.url}/api/jobs/${id}/cambio`, { method: 'POST', headers: cab, body: cuerpo })).status, 400, `cambio con ${cuerpo}`);
    assert.equal((await fetch(A.url + '/api/acceso', { method: 'POST', headers: { 'content-type': 'application/json' }, body: cuerpo })).status, 401, `acceso con ${cuerpo}`);
  }
  for (const f of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) assert.equal((await archivo(A, id, f)).status, 404, f);
  for (const texto of [{ a: 1 }, ['Vendo velas de soya'], 12345678, '🕯️🕯️🕯️🕯️🕯️🕯️', '!!!!!!!! ????']) {
    const r = await fetch(A.url + '/api/jobs', { method: 'POST', headers: cab, body: JSON.stringify({ texto, foto: FOTO }) });
    assert.equal(r.status, 400, JSON.stringify(texto));
  }
  assert.equal((await cambio(A, id, { texto: { a: 1 }, token })).status, 400);
  assert.equal((await cambio(A, id, { texto: '🙂🙂🙂', token })).status, 400);
  // Demasiado largo: cada cosa dice lo suyo, no «la foto pesa demasiado».
  const largo = await cambio(A, id, { texto: 'x'.repeat(70 * 1024), token });
  assert.equal(largo.status, 413); assert.match((await largo.json()).error, /^El cambio es muy largo/);
  const codigo = await fetch(A.url + '/api/acceso', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ codigo: 'x'.repeat(5000) }) });
  assert.equal(codigo.status, 413); assert.match((await codigo.json()).error, /código/);
  const robots = await fetch(A.url + '/robots.txt');
  assert.equal(robots.status, 200); assert.match(robots.headers.get('content-type'), /^text\/plain/); assert.match(await robots.text(), /^User-agent: \*/);
});

test('«Cambiar algo»: varias peticiones a la vez dan un solo 202; sobre un trabajo que terminó en error, ninguno', async () => {
  // Desde un rechazo (no hay versión aprobada que conservar): ahí había una espera entre revisar el estado y encolar.
  const { id, token } = await crear(A, 'simular rechazo: vendo velas');
  assert.equal((await terminar(A, id)).status, 'no_entregable');
  const rs = await Promise.all([1, 2, 3, 4].map((n) => cambio(A, id, { texto: `ponle el precio más grande ${n}`, token })));
  assert.deepEqual(rs.map((r) => r.status).sort(), [202, 409, 409, 409]);
  const j = await terminar(A, id);
  assert.equal(j.version, 2, 'un solo cambio encolado');
  // Y desde un video listo.
  const b = await crear(A); await terminar(A, b.id);
  const rs2 = await Promise.all([1, 2, 3].map((n) => cambio(A, b.id, { texto: `hazlo más corto ${n}`, token: b.token })));
  assert.deepEqual(rs2.map((r) => r.status).sort(), [202, 409, 409]);
  await terminar(A, b.id);
  // Un trabajo en error no admite cambios: se empieza uno nuevo.
  const e = await crear(A, 'simular error: vendo velas');
  assert.equal((await terminar(A, e.id)).status, 'error');
  const r = await cambio(A, e.id, { texto: 'inténtalo otra vez', token: e.token });
  assert.equal(r.status, 409); assert.match((await r.json()).error, /Empieza uno nuevo/);
});

test('piezas de ejemplo con el artículo en manos del personaje (PEV_UGC_HOLD): guion, cara, veredictos y un rechazo con comparación solo para el dueño', async () => {
  const C = await levantar({ PEV_FAKE_DIR: undefined, PEV_FAKE_MS: '1500', PEV_UGC_HOLD: 'ref' });
  const { id, token } = await crear(C);
  // Mientras el trabajo corre: quién va a trabajar y la imagen ya servida.
  let durante, vista;
  for (let i = 0; i < 100 && !vista; i++) { durante = await ver(C, id); const p = durante.pasos.find((x) => x.imagen); if (p && durante.status === 'trabajando') vista = await fetch(C.url + p.imagen); else await espera(50); }
  assert.ok(vista, 'la cara del personaje aparece en `pasos` antes de que termine el trabajo');
  assert.equal(vista.status, 200);
  assert.equal(vista.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(durante.equipo.map((m) => m.agente), ['analista', 'director', 'guionista', 'hechos', 'casting', 'actor', 'escucha', 'render', 'fidelidad']);
  assert.ok(durante.equipo.every((m) => typeof m.nombre === 'string' && m.nombre), 'cada integrante trae su nombre para mostrar');
  assert.ok(durante.pasos.some((p) => p.tipo === 'paso' && p.agente === 'casting'), 'los avisos dicen de quién son');

  const j = await terminar(C, id);
  assert.equal(j.status, 'listo');
  assert.equal(j.resultado.plantilla, 'ugc');
  assert.equal(j.equipo, undefined, 'el equipo previsto solo va mientras se trabaja');
  const notas = j.pasos.filter((p) => p.tipo === 'nota');
  const guion = notas.find((p) => p.guion), cara = notas.find((p) => p.imagen), rechazo = notas.find((p) => p.veredicto === 'rechazado');
  assert.match(guion.guion, /^Vendo velas de soya en \$500/);
  assert.equal(guion.agente, 'guionista');
  assert.match(cara.imagen, new RegExp(`^/files/${id}/vista/personaje-\\d\\.jpg\\?v=1$`));
  assert.ok(notas.some((p) => p.veredicto === 'pasa' && p.revisa === 'Guionista'), 'el revisor de datos dice a quién revisó');
  assert.equal(rechazo.ok, false);
  assert.equal(rechazo.agente, 'fidelidad');
  assert.match(rechazo.comparacion, new RegExp(`^/files/${id}/vista/comparacion-\\d\\.jpg\\?v=1$`));
  for (const p of notas) { assert.equal(p.ver, undefined); assert.equal(p.hizo, undefined); }
  // La comparación incluye la foto del vendedor: solo con la llave del dueño.
  assert.equal((await fetch(C.url + rechazo.comparacion)).status, 404, 'sin llave no se sirve');
  assert.equal((await fetch(C.url + rechazo.comparacion, { headers: { 'x-owner-token': 'llave-equivocada' } })).status, 404);
  const propia = await fetch(C.url + rechazo.comparacion, { headers: { 'x-owner-token': token } });
  assert.equal(propia.status, 200);
  assert.equal(propia.headers.get('content-type'), 'image/jpeg');
  // Lista blanca: solo los nombres que este trabajo publicó.
  const fuera = ['foto.jpg', 'job.json', 'personaje.png', 'personaje-9.jpg', 'comparacion-9.jpg', 'video.mp4', '..%2Ffoto.jpg', '%2e%2e%2ffoto.jpg', '%2e%2e%2f%2e%2e%2fjob.json', 'personaje-1.jpg%2f..%2f..%2ffoto.jpg'];
  for (const f of fuera) for (const m of ['GET', 'HEAD']) assert.equal((await fetch(`${C.url}/files/${id}/vista/${f}`, { method: m, headers: { 'x-owner-token': token } })).status, 404, `${m} vista/${f}`);
  assert.equal((await fetch(`${C.url}/files/${id}/vista/../foto.jpg`)).status, 404);
  assert.equal((await fetch(C.url + cara.imagen.replace('?v=1', '?v=2'))).status, 404, 'una pieza de otra versión no se sirve');
  // Al pedir un cambio, las piezas de la versión anterior dejan de servirse.
  assert.equal((await cambio(C, id, { texto: 'hazlo más corto', token })).status, 202);
  assert.equal((await fetch(C.url + cara.imagen)).status, 404);
  const j2 = await terminar(C, id);
  const cara2 = j2.pasos.find((p) => p.imagen);
  assert.match(cara2.imagen, /\?v=2$/);
  assert.equal((await fetch(C.url + cara2.imagen)).status, 200);
});

test('un error que el motor marca como público llega con su mensaje; los demás siguen sin salir crudos', async () => {
  const { id } = await crear(A, 'simular error publico: vendo velas');
  const j = await terminar(A, id);
  assert.equal(j.status, 'error');
  assert.match(j.error, /^No pudimos hacer el video con el personaje/);
});

test('negocio: nombre saneado (máx. 60) y logo dentro de límites se guardan en el trabajo; el logo nunca se sirve', async () => {
  const png = async (w, h) => 'data:image/png;base64,' + (await sharp({ create: { width: w, height: h, channels: 4, background: { r: 30, g: 110, b: 200, alpha: 0.5 } } }).png().toBuffer()).toString('base64');
  const r = await postJob(A, { texto: 'Vendo velas de soya en $500', foto: FOTO, negocio: '  Velas\n "Luna"\u0000 <b>  ' + 'x'.repeat(90), logo: await png(900, 600) });
  assert.equal(r.status, 201);
  const { id } = await r.json();
  assert.equal((await terminar(A, id)).status, 'listo', 'el modo simulado lo acepta y termina');
  const job = JSON.parse(await readFile(path.join(A.data, id, 'job.json'), 'utf8'));
  assert.ok(job.negocio.startsWith('Velas Luna b xxx'), job.negocio); assert.ok(job.negocio.length <= 60);
  assert.equal(job.logo, true);
  const meta = await sharp(path.join(A.data, id, 'logo.png')).metadata();
  assert.equal(meta.format, 'png'); assert.equal(meta.width, 512); assert.equal(meta.hasAlpha, true, 'conserva la transparencia');
  for (const n of ['logo.png', 'negocio-logo.png']) assert.equal((await archivo(A, id, n)).status, 404, `${n} no se sirve`);
  assert.equal(JSON.stringify(await ver(A, id)).includes('logo.png'), false);
  // Solo nombre, y multipart con el logo como archivo.
  assert.equal((await postJob(A, { texto: 'Hago declaraciones de impuestos, cobro 500', negocio: 'Despacho Ruiz' })).status, 201);
  const fd = new FormData();
  fd.append('texto', 'Vendo velas de soya en $500'); fd.append('negocio', 'Café 1910');
  fd.append('logo', new Blob([Buffer.from((await png(64, 64)).split(',')[1], 'base64')], { type: 'image/png' }), 'logo.png');
  const m = await fetch(A.url + '/api/jobs', { method: 'POST', headers: { 'x-access-code': CODIGO }, body: fd });
  assert.equal(m.status, 201);
  const idm = (await m.json()).id;
  await terminar(A, idm);
  const jm = JSON.parse(await readFile(path.join(A.data, idm, 'job.json'), 'utf8'));
  assert.equal(jm.negocio, 'Café 1910'); assert.equal(jm.logo, true);
});

test('negocio: un logo fuera de límites se rechaza con un mensaje claro y no crea el trabajo', async () => {
  const b64 = (buf) => buf.toString('base64');
  const casos = [
    ['otro tipo declarado', 'data:text/html;base64,' + b64(Buffer.from('<script>1</script>')), 400],
    ['bytes que no son imagen', 'data:image/png;base64,' + b64(Buffer.from('esto no es un png '.repeat(20))), 400],
    ['formato no admitido (GIF)', 'data:image/png;base64,' + b64(await sharp({ create: { width: 64, height: 64, channels: 3, background: '#123456' } }).gif().toBuffer()), 400],
    ['demasiados píxeles', 'data:image/png;base64,' + b64(await sharp({ create: { width: 4200, height: 4200, channels: 3, background: '#ffffff' } }).png().toBuffer()), 413],
    ['muy chico', 'data:image/png;base64,' + b64(await sharp({ create: { width: 8, height: 8, channels: 3, background: '#ffffff' } }).png().toBuffer()), 400],
    ['pesa más de 2 MB', 'data:image/png;base64,' + b64(Buffer.alloc(2 * 1024 * 1024 + 10, 7)), 413],
  ];
  for (const [nombre, logo, status] of casos) {
    const r = await postJob(A, { texto: 'Vendo velas de soya en $500', foto: FOTO, negocio: 'Velas Luna', logo });
    assert.equal(r.status, status, nombre);
    assert.match((await r.json()).error, /logo/i, nombre);
  }
});
