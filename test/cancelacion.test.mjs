// Bloque 2.4 — Cancelación de verdad: la señal del trabajo llega a peticiones, esperas y procesos hijos.
// Veo: no se repite a ciegas el inicio de una generación con respuesta ambigua, y una operación ya aceptada que se
// cancela aquí se reporta como «puede seguir cobrándose». Todo con `fetch` simulado: sin red, sin llaves, sin cobro.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, access } from 'node:fs/promises';
import './_apoyo.mjs';

process.env.VERTEX_API_KEY = 'llave-ficticia-de-prueba';
process.env.VERTEX_PROJECT = 'proyecto-ficticio';
const { vfetch } = await import('../src/vertex.mjs');
const { animate } = await import('../src/veo.mjs');
const { withSignal, runProc, sleep, isAbort } = await import('../src/cancel.mjs');

const respuesta = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(), text: async () => JSON.stringify(body) });
function red(fn) { const llamadas = []; globalThis.fetch = async (url, init) => { llamadas.push({ url: String(url), init }); return fn(String(url), init, llamadas.length); }; return llamadas; }

test('vfetch: al cancelar durante la espera de un reintento, corta de inmediato y no vuelve a llamar', async () => {
  const llamadas = red(() => respuesta(503, { error: 'ocupado' }));
  const ac = new AbortController();
  const t0 = Date.now();
  setTimeout(() => ac.abort(new Error('El video tardó demasiado')), 60);
  await assert.rejects(vfetch('https://aiplatform.googleapis.com/x', { a: 1 }, { waits: [3000, 3000], signal: ac.signal }), (e) => isAbort(e));
  assert.ok(Date.now() - t0 < 1500, 'no esperó los 3 s del reintento');
  assert.equal(llamadas.length, 1, 'después de cancelar no hay más peticiones');
});

test('vfetch: la señal del trabajo (withSignal) llega a la petición aunque nadie la pase a mano', async () => {
  const ac = new AbortController();
  const llamadas = red((url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))));
  setTimeout(() => ac.abort(), 40);
  await assert.rejects(withSignal(ac.signal, () => vfetch('https://aiplatform.googleapis.com/x', {}, { waits: [2000] })), (e) => isAbort(e));
  assert.equal(llamadas.length, 1);
  assert.ok(llamadas[0].init.signal, 'la petición lleva señal');
});

test('vfetch: los reintentos quedan acotados (waits) y el error dice cuántos intentos hubo', async () => {
  const llamadas = red(() => respuesta(500, {}));
  await assert.rejects(vfetch('https://aiplatform.googleapis.com/x', {}, { waits: [1, 1] }), (e) => e.attempts === 3 && e.status === 500);
  assert.equal(llamadas.length, 3);
});

test('Veo: un inicio con respuesta ambigua (error de red o 5xx) NO se repite a ciegas', async () => {
  for (const falla of [() => { throw new Error('socket hang up'); }, () => respuesta(502, { error: 'bad gateway' })]) {
    const llamadas = red(falla);
    await assert.rejects(animate({ prompt: 'mesa vacía', outPath: '/dev/null', pollMs: 1 }), (e) => e.code === 'VEO_INICIO_AMBIGUO' && e.cobro === 'posible');
    assert.equal(llamadas.filter((c) => c.url.includes('predictLongRunning')).length, 1, 'una sola petición de inicio');
  }
});

test('Veo: un 429 al iniciar sí se reintenta (rechazo claro: no se cobró)', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pev-veo-'));
  const llamadas = red((url, init, n) => {
    if (url.includes('predictLongRunning')) return n === 1 ? respuesta(429, { error: 'cuota' }) : respuesta(200, { name: 'operations/ficticia-1' });
    return respuesta(200, { done: true, response: { videos: [{ bytesBase64Encoded: Buffer.from('video').toString('base64') }] } });
  });
  const r = await animate({ prompt: 'mesa vacía', outPath: path.join(dir, 'v.mp4'), pollMs: 1, startWaits: [1] });
  assert.equal(llamadas.filter((c) => c.url.includes('predictLongRunning')).length, 2);
  assert.equal(r.operation, 'operations/ficticia-1');
});

test('Veo: cancelar localmente una operación ya aceptada se reporta como remota viva (puede seguir cobrándose)', async () => {
  const llamadas = red((url) => (url.includes('predictLongRunning') ? respuesta(200, { name: 'operations/ficticia-2' }) : respuesta(200, { done: false })));
  const ac = new AbortController();
  setTimeout(() => ac.abort(new Error('tardó demasiado')), 80);
  await assert.rejects(animate({ prompt: 'mesa vacía', outPath: '/dev/null', pollMs: 20, signal: ac.signal }),
    (e) => isAbort(e) && e.code === 'VEO_REMOTO_VIVO' && e.operation === 'operations/ficticia-2' && e.cobro === 'posible');
  const n = llamadas.length;
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(llamadas.length, n, 'después de cancelar ya no consulta la operación');
});

test('Veo: cancelar ANTES de que el inicio sea aceptado es una cancelación local (sin operación remota)', async () => {
  const ac = new AbortController(); ac.abort();
  const llamadas = red(() => respuesta(200, { name: 'operations/no-deberia' }));
  await assert.rejects(animate({ prompt: 'x', outPath: '/dev/null', pollMs: 1, signal: ac.signal }), (e) => isAbort(e) && e.code === 'CANCELADO' && !e.operation);
  assert.equal(llamadas.length, 0);
});

test('proceso hijo: un binario que no existe rechaza con un error claro (no deja la promesa colgada ni tumba el proceso)', async () => {
  await assert.rejects(runProc('/no/existe/ffmpeg-ficticio', ['-version'], { name: 'ffmpeg' }), (e) => /ffmpeg: no pude arrancarlo/.test(e.message) && e.code === 'ENOENT');
});

test('proceso hijo: al cancelar el trabajo, el proceso muere', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pev-proc-'));
  const marca = path.join(dir, 'termino.txt');
  const ac = new AbortController();
  const p = runProc(process.execPath, ['-e', `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(marca)}, 'x'), 600)`], { signal: ac.signal });
  setTimeout(() => ac.abort(), 100);
  await assert.rejects(p, (e) => isAbort(e));
  await new Promise((r) => setTimeout(r, 900));
  await assert.rejects(access(marca), 'el hijo no llegó a terminar su trabajo');
});

test('sleep: se corta con la señal', async () => {
  const ac = new AbortController(); setTimeout(() => ac.abort(), 20);
  const t0 = Date.now();
  await assert.rejects(sleep(5000, ac.signal), (e) => isAbort(e));
  assert.ok(Date.now() - t0 < 1000);
});
