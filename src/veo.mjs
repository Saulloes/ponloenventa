// Veo en Vertex. Dos usos:
//  - texto → video: genera SOLO el fondo/ambiente; el artículo real se compone encima (enfoque adoptado).
//  - imagen → video: anima un cuadro inicial. Si el artículo aparece en él, hay que verificar
//    que no cambió (scripts/veo-test.mjs) antes de usar el clip.
import { readFile, writeFile } from 'node:fs/promises';
import { vfetch, publisherURL } from './vertex.mjs';
import { currentSignal, checkAbort, isAbort, sleep } from './cancel.mjs';

export const VEO_MODELS = {
  lite: process.env.VEO_LITE || 'veo-3.1-lite-generate-001',
  fast: process.env.VEO_FAST || 'veo-3.1-fast-generate-001',
  standard: process.env.VEO_STD || 'veo-3.1-generate-001',
};

// audio y people solo se encienden para la plantilla de presentador (avatar); para fondos van apagados.
//
// Cobro y cancelación (Veo cobra por generación ACEPTADA, no por video descargado):
//  - Inicio: solo se reintenta un rechazo claro (429). Con respuesta ambigua (red, 5xx, tiempo agotado) no se sabe si la
//    generación arrancó: NO se repite a ciegas; error `VEO_INICIO_AMBIGUO` con `cobro: 'posible'`.
//  - Cancelación ANTES de que el inicio sea aceptado: local (`CANCELADO`), no hay operación remota.
//  - Cancelación o tiempo agotado DESPUÉS: aquí se deja de esperar, pero la operación remota ya fue aceptada y puede seguir
//    y cobrarse; error `VEO_REMOTO_VIVO` / `VEO_TIEMPO` con `operation` y `cobro: 'posible'`. No se intenta cancelarla en el
//    proveedor (no tenemos verificado un método de cancelación para estas operaciones).
// `references`: hasta 3 fotos del MISMO sujeto o producto (referenceType «asset»): el modelo intenta conservar su apariencia.
// No se combina con imagePath (primer cuadro). Lo que salga se verifica contra la foto original antes de usarse.
export async function animate({ imagePath, references, prompt, outPath, tier = 'fast', seconds = 6, negative, loc = 'us-central1', audio = false, people = false,
  signal = currentSignal(), pollMs = +(process.env.PEV_VEO_POLL_MS || 5000), startWaits = [5000, 15000, 30000] }) {
  const model = VEO_MODELS[tier] || tier;
  const t0 = Date.now();
  checkAbort(signal);
  const img = imagePath ? await readFile(imagePath) : null; // sin imagen = texto → video (para fondos)
  const mime = (f) => (f.endsWith('.png') ? 'image/png' : 'image/jpeg');
  const refs = [];
  for (const f of (references || []).slice(0, 3)) refs.push({ image: { bytesBase64Encoded: (await readFile(f)).toString('base64'), mimeType: mime(f) }, referenceType: 'asset' });
  let op;
  try {
    op = await vfetch(publisherURL(model, 'predictLongRunning', loc), {
      instances: [{ prompt, ...(img ? { image: { bytesBase64Encoded: img.toString('base64'), mimeType: mime(imagePath) } } : {}), ...(refs.length ? { referenceImages: refs } : {}) }],
      parameters: {
        aspectRatio: '9:16',
        durationSeconds: seconds,
        sampleCount: 1,
        generateAudio: audio,
        resolution: '720p',
        personGeneration: people ? 'allow_adult' : 'dont_allow',
        ...(negative ? { negativePrompt: negative } : {}),
      },
    }, { signal, retry: 'rejected', waits: startWaits });
  } catch (e) {
    // Cancelado con la petición de inicio ya en camino: tampoco se sabe si el proveedor la aceptó.
    if (isAbort(e)) throw Object.assign(e, { code: 'VEO_INICIO_AMBIGUO', cobro: 'posible' });
    if (e.ambiguous) throw Object.assign(new Error(`Veo: no supe si la generación arrancó (${String(e.message).slice(0, 200)}); no la repito a ciegas porque pudo haberse aceptado`), { code: 'VEO_INICIO_AMBIGUO', cobro: 'posible', status: e.status, cause: e });
    throw e;
  }
  if (!op?.name) throw new Error('Veo: el inicio no devolvió una operación: ' + JSON.stringify(op).slice(0, 300));
  const remoto = (code, msg, base = {}) => Object.assign(new Error(`Veo: ${msg}; la operación remota ${op.name} ya estaba aceptada y puede seguir (y cobrarse)`), base, { code, operation: op.name, cobro: 'posible' });
  let res;
  try {
    for (let i = 0; i < 90; i++) {
      await sleep(pollMs, signal);
      res = await vfetch(publisherURL(model, 'fetchPredictOperation', loc), { operationName: op.name }, { signal });
      if (res.done) break;
    }
  } catch (e) {
    if (isAbort(e)) { console.warn(`[veo] cancelado localmente; operación remota sin cancelar: ${op.name}`); throw remoto('VEO_REMOTO_VIVO', 'dejé de esperar porque el trabajo se canceló', { name: 'AbortError', cause: e }); }
    throw Object.assign(e, { operation: op.name, cobro: 'posible' });
  }
  if (!res?.done) throw remoto('VEO_TIEMPO', 'tiempo agotado');
  if (res.error) throw new Error('Veo: ' + JSON.stringify(res.error));
  const v = res.response?.videos?.[0];
  if (!v?.bytesBase64Encoded) throw new Error('Veo sin video: ' + JSON.stringify(res.response || res).slice(0, 600));
  await writeFile(outPath, Buffer.from(v.bytesBase64Encoded, 'base64'));
  return { path: outPath, model, seconds, ms: Date.now() - t0, filtered: res.response?.raiMediaFilteredCount || 0, operation: op.name };
}
