// SOLO DESARROLLO LOCAL. Lee la llave de Vertex UNA vez de 1Password (una huella) y la guarda en memoria
// de este proceso; nunca la escribe en archivo ni en logs. Los scripts le hablan por un socket Unix (0600)
// para no pedir huella en cada corrida. En producción no se usa: ahí la llave vive en VERTEX_API_KEY.
//   node --env-file=.env scripts/dev-key-agent.mjs <ruta-del-socket>
//
// Alcance mínimo: este proceso SOLO reenvía inferencias a Vertex. No aprovisiona servicios ni lanza otros programas, y la
// llave no pasa por argumentos de ningún proceso (los argumentos se ven en `ps`). Para poner la llave en el proveedor de
// hosting se usa su panel, o un pipe directo desde 1Password a su CLI, fuera de este archivo.
//   - Destinos: https, host de Vertex AI (global o regional), puerto por defecto, sin usuario ni parámetros.
//   - Rutas: las tres que usa src/ (chat/completions del endpoint OpenAI, y generateContent / predictLongRunning /
//     fetchPredictOperation de un modelo de Google), dentro del proyecto de VERTEX_PROJECT.
//   - Método: POST (el único que usa src/vertex.mjs).
//   - Redirecciones: no se siguen (una redirección sacaría la llave del destino permitido).
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const METODOS = ['POST'];
const HOST_OK = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?aiplatform\.googleapis\.com$/;
const RUTA_OK = /^\/v1\/projects\/([a-z0-9][a-z0-9-]*)\/locations\/[a-z0-9-]+\/(?:endpoints\/openapi\/chat\/completions|publishers\/google\/models\/[A-Za-z0-9._-]+:(?:generateContent|predictLongRunning|fetchPredictOperation))$/;

// → { ok: true, url } | { ok: false, motivo }. Función pura: no toca la red ni la llave.
export function destinoPermitido(target, method = 'POST', { project = process.env.VERTEX_PROJECT } = {}) {
  if (!METODOS.includes(String(method || '').toUpperCase())) return { ok: false, motivo: 'método no permitido' };
  let url;
  try { url = new URL(String(target)); } catch { return { ok: false, motivo: 'destino ilegible' }; }
  if (url.protocol !== 'https:') return { ok: false, motivo: 'solo https' };
  if (url.username || url.password || url.port || url.search || url.hash) return { ok: false, motivo: 'destino con usuario, puerto o parámetros' };
  if (!HOST_OK.test(url.hostname)) return { ok: false, motivo: 'host no permitido' };
  const m = RUTA_OK.exec(url.pathname); // pathname ya viene normalizado: «..» no escapa de la ruta
  if (!m) return { ok: false, motivo: 'ruta no permitida' };
  if (project && m[1] !== project) return { ok: false, motivo: 'otro proyecto' };
  return { ok: true, url };
}

const leer = (req, max) => new Promise((res, rej) => {
  const c = []; let n = 0;
  req.on('data', (d) => { n += d.length; if (n > max) { rej(Object.assign(new Error('cuerpo demasiado grande'), { status: 413 })); req.resume(); return; } c.push(d); });
  req.on('end', () => res(Buffer.concat(c)));
  req.on('error', rej);
});

// El servidor del intermediario, sin escuchar todavía. `key` se queda en esta clausura; `fetchImpl` se sustituye en pruebas.
export function crearAgente({ key, fetchImpl = fetch, project = process.env.VERTEX_PROJECT, maxBody = 40 * 1024 * 1024 }) {
  const limpio = (s) => String(s).replaceAll(key, '***');
  return http.createServer(async (req, res) => {
    try {
      if (req.url === '/ping') return res.end('ok');
      if (req.url !== '/proxy') { res.statusCode = 404; return res.end('no'); }
      if (req.method !== 'POST') { res.statusCode = 405; return res.end('no'); }
      const method = String(req.headers['x-method'] || 'POST').toUpperCase();
      const d = destinoPermitido(req.headers['x-target'], method, { project });
      if (!d.ok) { req.resume(); res.statusCode = 400; return res.end(`destino no permitido: ${d.motivo}`); }
      const b = await leer(req, maxBody);
      const r = await fetchImpl(d.url, { method, redirect: 'error', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: b.length ? b : undefined });
      res.statusCode = r.status;
      return res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { res.statusCode = e.status || 502; res.end(limpio(e.message)); }
  });
}

// Solo al ejecutarlo directamente (importarlo en una prueba no lee ninguna llave ni abre ningún socket).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sock = process.argv[2];
  if (!sock) throw new Error('uso: dev-key-agent.mjs <socket>');
  const key = execFileSync('op', ['read', '-n', process.env.VERTEX_KEY_REF], { encoding: 'utf8' }).trim();
  const server = crearAgente({ key });
  if (existsSync(sock)) unlinkSync(sock);
  const previa = process.umask(0o177); // el socket nace 0600: no hay un instante en que otro usuario pueda abrirlo
  server.listen(sock, () => { process.umask(previa); chmodSync(sock, 0o600); console.log('agente de llave listo'); });
  process.on('SIGTERM', () => { try { unlinkSync(sock); } catch {} process.exit(0); });
}
