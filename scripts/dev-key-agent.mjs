// SOLO DESARROLLO LOCAL. Lee la llave de Vertex UNA vez de 1Password (una huella) y la guarda en memoria
// de este proceso; nunca la escribe en archivo ni en logs. Los scripts le hablan por un socket Unix (0600)
// para no pedir huella en cada corrida. En producción no se usa: ahí la llave vive en VERTEX_API_KEY.
//   node --env-file=.env scripts/dev-key-agent.mjs <ruta-del-socket>
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, unlinkSync } from 'node:fs';

const sock = process.argv[2];
if (!sock) throw new Error('uso: dev-key-agent.mjs <socket>');
const key = execFileSync('op', ['read', '-n', process.env.VERTEX_KEY_REF], { encoding: 'utf8' }).trim();
const HOST_OK = /(^|\.)aiplatform\.googleapis\.com$|\.rep\.googleapis\.com$/;

const body = (req) => new Promise((res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => res(Buffer.concat(c))); });

const server = http.createServer(async (req, res) => {
  try {
    if (req.url === '/ping') return res.end('ok');
    if (req.url === '/proxy') {
      const target = new URL(req.headers['x-target']);
      if (target.protocol !== 'https:' || !HOST_OK.test(target.hostname)) { res.statusCode = 400; return res.end('destino no permitido'); }
      const b = await body(req);
      const r = await fetch(target, { method: req.headers['x-method'] || 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: b.length ? b : undefined });
      res.statusCode = r.status;
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (req.url === '/railway-set') {
      // Entrega la llave directo al CLI de Railway (sin pasar por archivos ni por la salida).
      const { cwd, service } = JSON.parse((await body(req)).toString() || '{}');
      const args = ['variables', '--set', `VERTEX_API_KEY=${key}`, '--skip-deploys', ...(service ? ['--service', service] : [])];
      const p = spawn('railway', args, { cwd, stdio: 'ignore' });
      return p.on('close', (code) => res.end(JSON.stringify({ code })));
    }
    res.statusCode = 404; res.end('no');
  } catch (e) { res.statusCode = 500; res.end(String(e.message).replaceAll(key, '***')); }
});
if (existsSync(sock)) unlinkSync(sock);
server.listen(sock, () => { chmodSync(sock, 0o600); console.log('agente de llave listo'); });
process.on('SIGTERM', () => { try { unlinkSync(sock); } catch {} process.exit(0); });
