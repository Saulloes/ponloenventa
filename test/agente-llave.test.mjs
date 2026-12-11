// Bloque 2.5 — El proceso local que guarda la llave de Vertex (scripts/dev-key-agent.mjs) solo sirve para inferencias:
// no aprovisiona Railway, no pasa la llave por argumentos de procesos, y solo reenvía a los destinos y métodos que el
// producto usa, sin seguir redirecciones. Se prueba con una llave ficticia, un `fetch` falso y un socket temporal propio:
// NO se toca el agente real ni su socket, y no se lee ninguna llave.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ARCHIVO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'dev-key-agent.mjs');
const LLAVE = 'llave-ficticia-de-prueba-000';
const OK = 'https://us-central1-aiplatform.googleapis.com/v1/projects/proyecto-ficticio/locations/us-central1/publishers/google/models/veo-3.1-fast-generate-001:predictLongRunning';

test('el archivo ya no puede aprovisionar Railway ni pasar la llave por argumentos de un proceso', async () => {
  const src = await readFile(ARCHIVO, 'utf8');
  assert.doesNotMatch(src, /railway/i, 'sin ruta ni comando de Railway');
  assert.doesNotMatch(src, /\bspawn\b/, 'el agente no lanza procesos con la llave');
  assert.doesNotMatch(src, /=\$\{key\}/, 'la llave no se interpola en argumentos');
  assert.match(src, /redirect:\s*'error'/, 'no sigue redirecciones');
});

test('lista blanca: solo https, solo los hosts de Vertex, solo las rutas y el método que usa el producto', async () => {
  const { destinoPermitido } = await import('../scripts/dev-key-agent.mjs');
  const si = [
    OK,
    'https://aiplatform.googleapis.com/v1/projects/proyecto-ficticio/locations/global/endpoints/openapi/chat/completions',
    'https://aiplatform.googleapis.com/v1/projects/proyecto-ficticio/locations/global/publishers/google/models/gemini-3-pro-image:generateContent',
    'https://us-central1-aiplatform.googleapis.com/v1/projects/proyecto-ficticio/locations/us-central1/publishers/google/models/veo-3.1-lite-generate-001:fetchPredictOperation',
  ];
  for (const u of si) assert.equal(destinoPermitido(u, 'POST', { project: 'proyecto-ficticio' }).ok, true, u);
  const no = [
    ['http://aiplatform.googleapis.com/v1/projects/proyecto-ficticio/locations/global/endpoints/openapi/chat/completions', 'POST'], // sin TLS
    ['https://aiplatform.googleapis.com.atacante.example/v1/projects/proyecto-ficticio/locations/global/endpoints/openapi/chat/completions', 'POST'],
    ['https://atacante.example/?x=aiplatform.googleapis.com', 'POST'],
    ['https://storage.googleapis.com/v1/projects/proyecto-ficticio/locations/global/endpoints/openapi/chat/completions', 'POST'], // otro servicio de Google
    ['https://cualquiera.rep.googleapis.com/v1/projects/proyecto-ficticio/locations/global/endpoints/openapi/chat/completions', 'POST'],
    ['https://usuario:clave@aiplatform.googleapis.com/v1/projects/proyecto-ficticio/locations/global/endpoints/openapi/chat/completions', 'POST'],
    ['https://aiplatform.googleapis.com:8443/v1/projects/proyecto-ficticio/locations/global/endpoints/openapi/chat/completions', 'POST'],
    ['https://aiplatform.googleapis.com/v1/projects/proyecto-ficticio/locations/global/endpoints/openapi/chat/completions?alt=media', 'POST'], // sin parámetros
    ['https://aiplatform.googleapis.com/v1/projects/proyecto-ficticio/locations/global/publishers/google/models/x:rawPredict', 'POST'], // método de modelo no usado
    ['https://aiplatform.googleapis.com/v1/projects/proyecto-ficticio/locations/global/endpoints', 'POST'], // administración
    ['https://aiplatform.googleapis.com/v1/projects/proyecto-ficticio/locations/global/publishers/google/models/x:generateContent/../../../../endpoints', 'POST'],
    ['https://aiplatform.googleapis.com/v1/projects/OTRO-proyecto/locations/global/endpoints/openapi/chat/completions', 'POST'], // otro proyecto
    [OK, 'GET'], [OK, 'DELETE'], [OK, 'PATCH'],
    ['no es una url', 'POST'], [undefined, 'POST'],
  ];
  for (const [u, m] of no) assert.equal(destinoPermitido(u, m, { project: 'proyecto-ficticio' }).ok, false, `${m} ${u}`);
});

test('el intermediario reenvía solo lo permitido, con la llave en la cabecera y sin seguir redirecciones; lo demás no sale', async () => {
  const { crearAgente } = await import('../scripts/dev-key-agent.mjs');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pev-agente-'));
  const sock = path.join(dir, 'a.sock');
  const salidas = [];
  const fetchFalso = async (url, init) => { salidas.push({ url: String(url), init }); return new Response(JSON.stringify({ name: 'operations/ficticia' }), { status: 200 }); };
  const server = crearAgente({ key: LLAVE, fetchImpl: fetchFalso, project: 'proyecto-ficticio', maxBody: 1000 });
  await new Promise((r) => server.listen(sock, r));
  const pedir = (ruta, cabeceras = {}, cuerpo = '') => new Promise((res, rej) => {
    const q = http.request({ socketPath: sock, path: ruta, method: 'POST', headers: cabeceras }, (r) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => res({ status: r.statusCode, text: Buffer.concat(c).toString() })); });
    q.on('error', rej); q.end(cuerpo);
  });
  try {
    const bien = await pedir('/proxy', { 'x-target': OK, 'x-method': 'POST' }, '{"instances":[]}');
    assert.equal(bien.status, 200);
    assert.equal(salidas.length, 1);
    assert.equal(salidas[0].init.headers['x-goog-api-key'], LLAVE);
    assert.equal(salidas[0].init.redirect, 'error');
    assert.equal(salidas[0].init.method, 'POST');
    assert.ok(!bien.text.includes(LLAVE));

    for (const [ruta, cab] of [
      ['/proxy', { 'x-target': 'https://atacante.example/robar', 'x-method': 'POST' }],
      ['/proxy', { 'x-target': OK, 'x-method': 'DELETE' }],
      ['/proxy', {}],
      ['/railway-set', {}],
      ['/otra-cosa', {}],
    ]) {
      const r = await pedir(ruta, cab, '{}');
      assert.ok(r.status === 400 || r.status === 404 || r.status === 405, `${ruta} ${JSON.stringify(cab)} → ${r.status}`);
      assert.ok(!r.text.includes(LLAVE));
    }
    assert.equal(salidas.length, 1, 'nada más salió hacia afuera');
    const grande = await pedir('/proxy', { 'x-target': OK, 'x-method': 'POST' }, 'x'.repeat(5000));
    assert.equal(grande.status, 413);
    assert.equal(salidas.length, 1);
  } finally { server.close(); }
});
