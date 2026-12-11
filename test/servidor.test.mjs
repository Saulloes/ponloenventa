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
  assert.equal(j.resultado.video.url, `/files/${id}/video.mp4?v=1`); // contrato que usa la web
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
  assert.equal(j.resultado.video.url, `/files/${id}/video.mp4?v=2`);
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

test('un cambio rechazado retira la versión anterior: no queda un video viejo sirviéndose', async () => {
  const { id, token } = await crear(A);
  await terminar(A, id);
  assert.equal((await cambio(A, id, { texto: 'simular rechazo', token })).status, 202);
  const j = await terminar(A, id);
  assert.equal(j.status, 'no_entregable');
  for (const f of ['video.mp4', 'video.mp4?v=1', 'video.mp4?v=2']) assert.equal((await archivo(A, id, f)).status, 404, f);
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
