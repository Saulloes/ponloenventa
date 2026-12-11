// Cancelación de un trabajo: una sola señal (AbortSignal) que llega a peticiones, esperas y procesos hijos.
// runJob la deja en un AsyncLocalStorage; así vfetch, Veo y FFmpeg la encuentran sin pasarla por cada función.
// Lo que NO se puede cortar a la mitad (el recorte local con ONNX, un paso de sharp) termina su paso y el trabajo
// se detiene en la siguiente llamada que revise la señal.
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';

const als = new AsyncLocalStorage();
export const withSignal = (signal, fn) => (signal ? als.run(signal, fn) : fn());
export const currentSignal = () => als.getStore();

export function abortError(signal) {
  const motivo = signal?.reason;
  const e = new Error(motivo?.message || 'Trabajo cancelado');
  e.name = 'AbortError'; e.code = 'CANCELADO'; e.cause = motivo;
  return e;
}
export const isAbort = (e) => e?.name === 'AbortError' || e?.code === 'CANCELADO' || e?.code === 'ABORT_ERR';
export function checkAbort(signal = currentSignal()) { if (signal?.aborted) throw abortError(signal); }

// Espera que se corta en cuanto llega la cancelación.
export function sleep(ms, signal = currentSignal()) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal));
    const onAbort = () => { clearTimeout(t); reject(abortError(signal)); };
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// Proceso hijo con errores de arranque manejados (binario que no existe, sin permiso) y que muere si se cancela el trabajo.
// → { code, stderr } si terminó con 0; rechaza con el final de stderr si no.
export function runProc(cmd, args, { signal = currentSignal(), name = 'proceso', stdio = ['ignore', 'ignore', 'pipe'], ...opts } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal));
    let p, err = '', out = '', done = false;
    const fin = (fn, v) => { if (done) return; done = true; signal?.removeEventListener('abort', onAbort); fn(v); };
    const onAbort = () => { try { p?.kill('SIGKILL'); } catch { /* ya no está */ } fin(reject, abortError(signal)); };
    try { p = spawn(cmd, args, { stdio, ...opts }); }
    catch (e) { return reject(Object.assign(new Error(`${name}: no pude arrancarlo (${e.code || e.message})`), { code: e.code, cause: e })); }
    signal?.addEventListener('abort', onAbort, { once: true });
    p.stderr?.on('data', (d) => { err += d; if (err.length > 2e5) err = err.slice(-1e5); });
    p.stdout?.on('data', (d) => { out += d; });
    p.on('error', (e) => fin(reject, Object.assign(new Error(`${name}: no pude arrancarlo (${e.code || e.message})`), { code: e.code, cause: e })));
    p.on('close', (code) => (code === 0 ? fin(resolve, { code, stderr: err, stdout: out }) : fin(reject, Object.assign(new Error(`${name}: ${err.slice(-1500) || 'código ' + code}`), { exitCode: code, stdout: out }))));
  });
}
