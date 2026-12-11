// Veo en Vertex. Dos usos:
//  - texto → video: genera SOLO el fondo/ambiente; el artículo real se compone encima (enfoque adoptado).
//  - imagen → video: anima un cuadro inicial. Si el artículo aparece en él, hay que verificar
//    que no cambió (scripts/veo-test.mjs) antes de usar el clip.
import { readFile, writeFile } from 'node:fs/promises';
import { vfetch, publisherURL } from './vertex.mjs';

export const VEO_MODELS = {
  lite: process.env.VEO_LITE || 'veo-3.1-lite-generate-001',
  fast: process.env.VEO_FAST || 'veo-3.1-fast-generate-001',
  standard: process.env.VEO_STD || 'veo-3.1-generate-001',
};

// audio y people solo se encienden para la plantilla de presentador (avatar); para fondos van apagados.
export async function animate({ imagePath, prompt, outPath, tier = 'fast', seconds = 6, negative, loc = 'us-central1', audio = false, people = false }) {
  const model = VEO_MODELS[tier] || tier;
  const t0 = Date.now();
  const img = imagePath ? await readFile(imagePath) : null; // sin imagen = texto → video (para fondos)
  const op = await vfetch(publisherURL(model, 'predictLongRunning', loc), {
    instances: [{ prompt, ...(img ? { image: { bytesBase64Encoded: img.toString('base64'), mimeType: imagePath.endsWith('.png') ? 'image/png' : 'image/jpeg' } } : {}) }],
    parameters: {
      aspectRatio: '9:16',
      durationSeconds: seconds,
      sampleCount: 1,
      generateAudio: audio,
      resolution: '720p',
      personGeneration: people ? 'allow_adult' : 'dont_allow',
      ...(negative ? { negativePrompt: negative } : {}),
    },
  });
  let res;
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    res = await vfetch(publisherURL(model, 'fetchPredictOperation', loc), { operationName: op.name });
    if (res.done) break;
  }
  if (!res?.done) throw new Error('Veo: tiempo agotado');
  if (res.error) throw new Error('Veo: ' + JSON.stringify(res.error));
  const v = res.response?.videos?.[0];
  if (!v?.bytesBase64Encoded) throw new Error('Veo sin video: ' + JSON.stringify(res.response || res).slice(0, 600));
  await writeFile(outPath, Buffer.from(v.bytesBase64Encoded, 'base64'));
  return { path: outPath, model, seconds, ms: Date.now() - t0, filtered: res.response?.raiMediaFilteredCount || 0 };
}
