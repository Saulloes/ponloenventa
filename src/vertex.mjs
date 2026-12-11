// Google Vertex AI (paga con créditos de Google Cloud).
// La llave NUNCA se guarda en archivos: viene de VERTEX_API_KEY o se lee de 1Password
// en tiempo de ejecución con `op read` (referencia en VERTEX_KEY_REF).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import http from 'node:http';
import { currentSignal, abortError, sleep } from './cancel.mjs';

export const PROJECT = process.env.VERTEX_PROJECT;
const KEY_REF = process.env.VERTEX_KEY_REF;

let cachedKey;
export function apiKey() {
  if (cachedKey) return cachedKey;
  if (!process.env.VERTEX_API_KEY && !KEY_REF) throw new Error('Falta VERTEX_API_KEY o VERTEX_KEY_REF (ver .env.example)');
  cachedKey = process.env.VERTEX_API_KEY || execFileSync('op', ['read', '-n', KEY_REF], { encoding: 'utf8' }).trim();
  return cachedKey;
}

// Desarrollo local: si PEV_KEY_AGENT apunta al socket de scripts/dev-key-agent.mjs, la llamada pasa por él
// (la llave vive en la memoria de ese proceso y no se pide huella en cada corrida).
function viaAgent(url, body, method, signal) {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: process.env.PEV_KEY_AGENT, path: '/proxy', method: 'POST', signal, headers: { 'x-target': url, 'x-method': method } }, (res) => {
      const c = [];
      res.on('data', (d) => c.push(d));
      res.on('error', reject);
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, text: async () => Buffer.concat(c).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

// Tiempo máximo de UNA petición (una conexión colgada no detiene el trabajo para siempre).
const HTTP_TIMEOUT_MS = +(process.env.PEV_HTTP_TIMEOUT_MS || 180000);

// Reintenta aquí (y solo aquí, para que no se multipliquen los reintentos) los fallos pasajeros: 429 (cuota por minuto),
// 5xx y errores de red. Tres reintentos con espera de 5, 15 y 30 s (más un poco de azar para que dos trabajos a la vez
// no choquen de nuevo; si el servidor manda Retry-After, se respeta hasta 60 s). Los demás 4xx no se reintentan.
// `waits: []` apaga los reintentos. Los reintentos están acotados por `waits` y, de extremo a extremo, por la señal del
// trabajo: al cancelarse (tiempo máximo del servidor) se corta la petición en curso y la espera, y no se vuelve a llamar.
//   signal  AbortSignal; por defecto la del trabajo en curso (src/cancel.mjs).
//   retry   'transient' (por defecto) | 'rejected': solo se reintenta lo que el servidor RECHAZÓ con claridad (429).
//           Para llamadas que cobran al ser aceptadas (iniciar un video): si la respuesta es ambigua (error de red,
//           tiempo agotado, 5xx) no se sabe si arrancó, así que no se repite; el error lleva `ambiguous: true`.
export async function vfetch(url, body, { method = 'POST', waits = [5000, 15000, 30000], signal = currentSignal(), retry = 'transient', timeoutMs = HTTP_TIMEOUT_MS } = {}) {
  const useAgent = process.env.PEV_KEY_AGENT && !process.env.VERTEX_API_KEY && existsSync(process.env.PEV_KEY_AGENT);
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw abortError(signal);
    let err, retryAfter = 0;
    const limite = AbortSignal.timeout(timeoutMs);
    const sig = signal ? AbortSignal.any([signal, limite]) : limite;
    try {
      const r = useAgent ? await viaAgent(url, body, method, sig) : await fetch(url, {
        method,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey() },
        body: body ? JSON.stringify(body) : undefined,
        signal: sig,
      });
      const text = await r.text();
      let j;
      try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 500) }; }
      if (r.ok) return j;
      err = new Error(`Vertex ${r.status}: ${JSON.stringify(j).slice(0, 800)}`);
      err.status = r.status;
      retryAfter = Math.min(60, Number(r.headers?.get?.('retry-after')) || 0) * 1000;
    } catch (e) {
      if (signal?.aborted) throw abortError(signal); // cancelación del trabajo: nunca se reintenta
      if (/^Falta VERTEX_API_KEY/.test(e?.message || '') || e?.code === 'ENOENT') throw e; // sin llave no tiene caso reintentar
      err = limite.aborted ? Object.assign(new Error(`Vertex: sin respuesta en ${Math.round(timeoutMs / 1000)} s`), { code: 'TIEMPO_PETICION' }) : e; // error de red: sin status
    }
    const rejected = err.status === 429;
    const transient = !err.status || rejected || err.status >= 500;
    if (!rejected && transient) err.ambiguous = true; // pudo haber llegado al proveedor
    const again = retry === 'rejected' ? rejected : transient;
    if (!again || attempt >= waits.length) { err.attempts = attempt + 1; throw err; }
    await sleep(Math.max(retryAfter, waits[attempt]) + Math.random() * Math.min(2000, waits[attempt]), signal);
  }
}
export const openapiURL = (loc = 'global') =>
  `https://${loc === 'global' ? '' : loc + '-'}aiplatform.googleapis.com/v1/projects/${PROJECT}/locations/${loc}/endpoints/openapi/chat/completions`;

export const publisherURL = (model, method, loc = 'us-central1') =>
  `https://${loc === 'global' ? '' : loc + '-'}aiplatform.googleapis.com/v1/projects/${PROJECT}/locations/${loc}/publishers/google/models/${model}:${method}`;
