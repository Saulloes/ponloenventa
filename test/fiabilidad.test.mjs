// Bloque 2.4 — Fiabilidad del servidor: un trabajo vencido se cancela de verdad, no suelta el cupo mientras siga vivo,
// no deja artefactos ni pisa a uno nuevo; job.json se guarda de forma atómica; la cuota diaria sobrevive a un reinicio;
// las fotos se limitan en píxeles y las subidas simultáneas se acotan ANTES de leer y normalizar.
// Servidor real en modo simulado (PEV_FAKE=1), datos ficticios, directorios temporales. Nada de red externa ni llaves.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, readFile, readdir, access, rm, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { escribirAtomico, crearGuardador, crearCuota, diaLocal } from '../server/almacen.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const existe = (f) => access(f).then(() => true, () => false);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const puertoLibre = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });

let base, FOTO;
const servidores = [];
async function levantar(extra = {}, data) {
  const port = await puertoLibre();
  data ||= await mkdtemp(path.join(os.tmpdir(), 'pev-fiab-'));
  const env = { PATH: process.env.PATH, PORT: String(port), DATA_DIR: data, PEV_FAKE: '1', PEV_FAKE_DIR: base, PEV_FAKE_MS: '600', PEV_MAX_JOBS_PER_DAY: '500', PEV_CONCURRENCY: '1', ...extra };
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.mjs')], { env, stdio: 'ignore' });
  const s = { url: `http://127.0.0.1:${port}`, data, proc, port };
  servidores.push(s);
  for (let i = 0; i < 100; i++) { try { if ((await fetch(s.url + '/api/health')).ok) return s; } catch { /* aún no escucha */ } await espera(100); }
  throw new Error('el servidor de prueba no arrancó');
}
const apagar = (s) => new Promise((res) => { s.proc.once('exit', res); s.proc.kill('SIGKILL'); });
const post = (s, cuerpo, cabeceras = {}) => fetch(s.url + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json', ...cabeceras }, body: JSON.stringify(cuerpo) });
const crear = async (s, texto = 'Vendo velas de soya en $500') => { const r = await post(s, { texto, foto: FOTO }); assert.equal(r.status, 201); return r.json(); };
const ver = async (s, id) => (await fetch(`${s.url}/api/jobs/${id}`)).json();
const salud = async (s) => (await fetch(s.url + '/api/health')).json();
async function terminar(s, id, ms = 15000) {
  for (let i = 0; i < ms / 50; i++) { const j = await ver(s, id); if (!['en_cola', 'trabajando'].includes(j.status)) return j; await espera(50); }
  throw new Error('el trabajo simulado no terminó');
}
const cambio = (s, id, cuerpo) => fetch(`${s.url}/api/jobs/${id}/cambio`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
// Todos los archivos bajo la carpeta de un trabajo, relativos.
async function arbol(dir, rel = '') {
  const out = [];
  for (const e of await readdir(path.join(dir, rel), { withFileTypes: true }).catch(() => [])) {
    const r = path.join(rel, e.name);
    if (e.isDirectory()) out.push(...(await arbol(dir, r))); else out.push(r);
  }
  return out;
}

before(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), 'pev-simulado-'));
  await writeFile(path.join(base, 'video.mp4'), Buffer.from('video ficticio de prueba'));
  await sharp({ create: { width: 90, height: 160, channels: 3, background: '#335577' } }).jpeg().toFile(path.join(base, 'video.jpg'));
  await writeFile(path.join(base, 'publicacion.txt'), 'Velas de soya\n\nEn $500.\n');
  await writeFile(path.join(base, 'result.json'), JSON.stringify({
    entregable: true, sugerencias: [], facts: ['Precio: $500'],
    plan: { listing: { marketplace_title: 'Velas de soya', marketplace_description: 'En $500.', whatsapp_message: 'Vendo velas en $500.' }, decisions: ['Puse el precio al final.'] },
    fact_check: { ok: true, problems: [] }, fidelity: { ok: true }, video: { path: path.join(base, 'video.mp4'), duration: 6, width: 1080, height: 1920 }, trace: [],
    bitacora: [{ agente: 'analista', rol: 'Analista: mira la foto', hizo: 'Vi: velas.', porque: 'Para encuadrar.' }, { agente: 'render', rol: 'Render: arma el video', hizo: 'Video de 6.0 s.', porque: 'Determinista.' }],
  }));
  FOTO = 'data:image/jpeg;base64,' + (await sharp({ create: { width: 320, height: 320, channels: 3, background: '#aa8844' } }).jpeg().toBuffer()).toString('base64');
});
after(() => { for (const s of servidores) s.proc.kill('SIGKILL'); });

test('tiempo máximo: el trabajo vencido se cancela de verdad y no deja artefactos después', async () => {
  const s = await levantar({ PEV_FAKE_MS: '2400', PEV_JOB_TIMEOUT_MS: '300' });
  const { id } = await crear(s);
  const j = await terminar(s, id);
  assert.equal(j.status, 'error');
  assert.match(j.error, /tardó demasiado/);
  await espera(300);
  assert.equal((await salud(s)).trabajando, 0, 'el trabajo cancelado ya no ocupa cupo');
  await espera(2600); // más de lo que habría tardado el trabajo simulado si siguiera vivo
  const archivos = await arbol(path.join(s.data, id));
  assert.deepEqual(archivos.filter((f) => /video\.mp4|publicacion\.txt|video\.jpg/.test(f)), [], 'un trabajo vencido no escribe salidas después de vencer');
  assert.deepEqual(archivos.filter((f) => f.startsWith('intentos')), [], 'la carpeta temporal del intento se borra');
});

test('un trabajo vencido que no obedece la cancelación NO suelta el cupo ni pisa al trabajo nuevo', async () => {
  // «simular sordo»: el trabajo simulado ignora la señal (como un paso que no se puede cortar a la mitad).
  const s = await levantar({ PEV_FAKE_MS: '2000', PEV_JOB_TIMEOUT_MS: '300', PEV_ABORT_GRACE_MS: '6000' });
  const { id } = await crear(s, 'Vendo velas de soya en $500, simular sordo');
  assert.equal((await terminar(s, id)).status, 'error');
  // El dueño vuelve a intentar de inmediato con un trabajo nuevo (uno en error ya no admite «Cambiar algo»). El viejo sigue vivo ~1.7 s más.
  assert.equal((await cambio(s, id, { texto: 'simular sordo otra vez no' })).status, 409);
  const nuevo = await crear(s, 'Vendo velas de soya en $500, simular sordo');
  await espera(400);
  const medio = await ver(s, nuevo.id), h = await salud(s);
  assert.equal(medio.status, 'en_cola', 'el nuevo espera: el cupo sigue ocupado por el trabajo vencido que aún no para');
  assert.equal(h.trabajando, 1);
  assert.ok(h.vencidos_vivos >= 1, 'la salud del servicio dice que hay un trabajo vencido todavía vivo');
  // Con tiempo de sobra para el nuevo no hace falta: el simulado tarda más que el tiempo máximo. Basta ver que el viejo no dejó nada.
  await terminar(s, nuevo.id);
  await espera(2500);
  const archivos = await arbol(path.join(s.data, id));
  assert.deepEqual(archivos.filter((f) => f === 'video.mp4' || f === 'publicacion.txt' || f === 'result.json'), [], 'ningún intento escribe en la carpeta común del trabajo');
  assert.deepEqual(archivos.filter((f) => f.startsWith('intentos')), [], 'no quedan carpetas de intentos vencidos');
  assert.equal((await ver(s, id)).version, 1, 'el trabajo vencido quedó como estaba');
  assert.equal((await ver(s, nuevo.id)).version, 1, 'y el estado del trabajo nuevo no fue tocado por el viejo');
});

test('éxito: las salidas se publican completas (carpeta aprobado/) y lo demás queda en la carpeta del intento terminado', async () => {
  const s = await levantar();
  const { id } = await crear(s);
  const j = await terminar(s, id);
  assert.equal(j.status, 'listo');
  // La API contesta «listo» desde la memoria un instante antes de que termine el guardado atómico de job.json
  // (temporal + rename). Se espera a que el estado final esté EN DISCO; a partir de ahí no debe quedar ningún temporal.
  let enDisco;
  for (let i = 0; i < 100 && enDisco?.status !== 'listo'; i++) { enDisco = JSON.parse(await readFile(path.join(s.data, id, 'job.json'), 'utf8')); if (enDisco.status !== 'listo') await espera(50); }
  assert.equal(enDisco.status, 'listo', 'el estado final quedó guardado en disco');
  const archivos = await arbol(path.join(s.data, id));
  for (const f of ['aprobado/video.mp4', 'aprobado/video.jpg', 'aprobado/publicacion.txt', 'job.json', 'foto.jpg']) assert.ok(archivos.includes(f), `falta ${f}`);
  assert.deepEqual(archivos.filter((f) => f.startsWith('intentos') || f.includes('.tmp') || f.startsWith('aprobado.')), [], 'sin temporales a la vista');
  const job = JSON.parse(await readFile(path.join(s.data, id, 'job.json'), 'utf8'));
  assert.ok(job.trabajo && archivos.includes(`${job.trabajo}/video.mp4`), 'job.json apunta a la carpeta del intento que terminó');
  assert.equal((await fetch(s.url + j.resultado.video.url)).status, 200);
});

test('reinicio: lo terminado se sigue sirviendo, lo que estaba en curso queda como error claro y la cuota diaria NO vuelve a cero', async () => {
  const data = await mkdtemp(path.join(os.tmpdir(), 'pev-reinicio-'));
  let s = await levantar({ PEV_MAX_JOBS_PER_DAY: '3', PEV_FAKE_MS: '600' }, data);
  const a = await crear(s);
  const ja = await terminar(s, a.id);
  assert.equal(ja.status, 'listo');
  const b = await crear(s, 'Vendo una lámpara en $200');
  await terminar(s, b.id);
  const c = await post(s, { texto: 'Vendo una silla en $300, despacio', foto: FOTO }); // el tercero queda a medias
  assert.equal(c.status, 201);
  const cid = (await c.json()).id;
  await espera(200);
  await apagar(s); // corte brusco, sin aviso
  s = await levantar({ PEV_MAX_JOBS_PER_DAY: '3', PEV_FAKE_MS: '300' }, data);
  assert.equal((await ver(s, a.id)).status, 'listo');
  assert.equal((await fetch(s.url + ja.resultado.video.url)).status, 200, 'el video aprobado sobrevive al reinicio');
  const jc = await ver(s, cid);
  assert.equal(jc.status, 'error');
  assert.match(jc.error, /reiniciamos/);
  const r = await post(s, { texto: 'Vendo una mesa en $900', foto: FOTO });
  assert.equal(r.status, 429, 'ya se habían gastado los 3 de hoy antes del reinicio');
  const h = await salud(s);
  assert.equal(h.cuota.usados, 3);
  assert.equal(h.cuota.max, 3);
  assert.match(h.cuota.duracion, /disco/, 'la salud dice de qué depende la cuota (no finge durabilidad)');
});

test('fotos: límite de píxeles antes de decodificar (una imagen enorme que pesa poco no pasa)', async () => {
  const s = await levantar({ PEV_MAX_PIXELS: '1000000' });
  const grande = 'data:image/png;base64,' + (await sharp({ create: { width: 1300, height: 1300, channels: 3, background: '#cccccc' } }).png().toBuffer()).toString('base64');
  const r = await post(s, { texto: 'Vendo velas de soya en $500', foto: grande });
  assert.equal(r.status, 413);
  assert.match((await r.json()).error, /demasiado grande/);
  assert.equal((await post(s, { texto: 'Vendo velas de soya en $500', foto: FOTO })).status, 201, 'una foto normal sí pasa');
  assert.equal((await salud(s)).cuota.usados, 1, 'la foto rechazada no gastó cuota');
});

test('admisión: las subidas simultáneas se acotan antes de leer el cuerpo', async () => {
  const s = await levantar({ PEV_MAX_UPLOADS: '1' });
  // Subida lenta: manda la cabecera y parte del cuerpo, y se queda abierta.
  const lenta = http.request({ host: '127.0.0.1', port: s.port, path: '/api/jobs', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '5000000' } });
  lenta.on('error', () => {});
  lenta.write('{"texto":"');
  await espera(200);
  const r = await post(s, { texto: 'Vendo velas de soya en $500', foto: FOTO });
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /mucha gente/);
  lenta.destroy();
  await espera(200);
  assert.equal((await post(s, { texto: 'Vendo velas de soya en $500', foto: FOTO })).status, 201, 'al terminar la subida lenta se vuelve a admitir');
});

test('admisión: con el código de acceso equivocado en la cabecera se rechaza sin leer la foto', async () => {
  const s = await levantar({ PEV_ACCESS_CODE: 'codigo-de-prueba' });
  const t0 = Date.now();
  const r = await new Promise((res, rej) => {
    const q = http.request({ host: '127.0.0.1', port: s.port, path: '/api/jobs', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '5000000', 'x-access-code': 'otro' } }, res);
    q.on('error', rej); q.write('{"texto":"'); // nunca termina de mandar el cuerpo
  });
  assert.equal(r.statusCode, 401);
  assert.ok(Date.now() - t0 < 2000, 'contestó sin esperar el cuerpo');
  r.destroy();
});

test('guardado atómico: nunca hay un archivo a medias, los guardados van en orden y un fallo se informa', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pev-guardar-'));
  const file = path.join(dir, 'job.json');
  const errores = [];
  const guardar = crearGuardador((f, e) => errores.push([f, e.code]));
  const job = { id: 'x', n: 0, relleno: 'r'.repeat(200000) };
  const tareas = [];
  let roto = 0;
  const lector = (async () => { for (let i = 0; i < 200; i++) { try { JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') roto++; } await espera(1); } })();
  for (let i = 1; i <= 40; i++) { job.n = i; tareas.push(guardar(file, job)); }
  assert.deepEqual([...new Set(await Promise.all(tareas))], [true]);
  await lector;
  assert.equal(roto, 0, 'ningún lector vio un JSON a medias');
  assert.equal(JSON.parse(await readFile(file, 'utf8')).n, 40, 'queda el último estado, no uno anterior');
  assert.deepEqual((await readdir(dir)).filter((f) => f.includes('.tmp')), [], 'no quedan temporales');
  // Fallo de escritura: la carpeta ya no existe.
  await rm(dir, { recursive: true });
  assert.equal(await guardar(file, job), false, 'el guardado dice que NO quedó en disco');
  assert.equal(errores.length, 1);
  assert.equal(errores[0][1], 'ENOENT');
  assert.equal(guardar.errores, 1);
  await assert.rejects(escribirAtomico(file, '{}'));
});

test('cuota diaria: el día es el de Guadalajara (America/Mexico_City), no el de UTC', async () => {
  // 11-dic 20:00 en Guadalajara ya es 12-dic 02:00 UTC: la cuenta NO debe reiniciarse a media tarde.
  assert.equal(diaLocal(new Date('2026-12-12T02:00:00Z')), '2026-12-11');
  assert.equal(diaLocal(new Date('2026-12-12T05:59:59Z')), '2026-12-11');
  assert.equal(diaLocal(new Date('2026-12-12T06:00:00Z')), '2026-12-12', 'cambia a la medianoche de allá');
  assert.match(diaLocal(), /^\d{4}-\d{2}-\d{2}$/);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pev-cuota-')), file = path.join(dir, 'cuota.json');
  const q = await crearCuota({ file, max: 2, guardar: crearGuardador() });
  assert.equal(q.fecha(), diaLocal(), 'por defecto la cuota usa ese día');
});

test('cuota diaria: se lee del disco al arrancar, cambia de día y no pasa del máximo', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pev-cuota-'));
  const file = path.join(dir, 'cuota.json');
  const guardar = crearGuardador();
  let dia = '2026-12-11';
  let q = await crearCuota({ file, max: 2, guardar, hoy: () => dia });
  assert.equal(q.gastar(), true); assert.equal(q.gastar(), true); assert.equal(q.gastar(), false);
  await q.guardado;
  q = await crearCuota({ file, max: 2, guardar, hoy: () => dia }); // «reinicio»
  assert.equal(q.usados(), 2);
  assert.equal(q.agotada(), true);
  dia = '2026-12-12';
  assert.equal(q.agotada(), false, 'al día siguiente hay cuota de nuevo');
  await mkdir(dir, { recursive: true });
  await writeFile(file, '{basura');
  q = await crearCuota({ file, max: 2, guardar, hoy: () => dia });
  assert.equal(q.usados(), 0, 'un archivo dañado no tumba el arranque');
});

test('clon limpio: `npm run start:fake` funciona sin la carpeta de resultados guardados (que no está en el repo)', async () => {
  const s = await levantar({ PEV_FAKE_DIR: path.join(os.tmpdir(), 'pev-no-existe-' + Date.now()) });
  const { id } = await crear(s);
  const j = await terminar(s, id);
  assert.equal(j.status, 'listo', j.error);
  assert.match(j.resultado.publicacion.titulo, /simulado/i, 'el resultado dice que es un ejemplo simulado');
  assert.ok(j.pasos.some((p) => p.tipo === 'nota'));
  const v = await fetch(s.url + j.resultado.video.url);
  assert.equal(v.status, 200);
  const { size } = await (await import('node:fs/promises')).stat(path.join(ROOT, 'web', 'ejemplos', 'neg-vela.mp4'));
  assert.equal((await v.arrayBuffer()).byteLength, size, 'sirve el video de ejemplo que sí está en el repo');
});
