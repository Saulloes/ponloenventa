// EXPERIMENTO (rompe a propósito la regla de fidelidad para medirla): ¿puede un modelo de imagen
// rehacer la foto casera como foto de estudio, o poner el producto en manos de un personaje, SIN cambiar el producto?
// node --env-file=.env scripts/estudio-test.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { vfetch, publisherURL } from '../src/vertex.mjs';
import { animate } from '../src/veo.mjs';

const MODEL = process.env.PEV_IMAGE_MODEL || 'gemini-3-pro-image';
const OUT = 'out/estudio';
await mkdir(OUT, { recursive: true });

async function imagen(prompt, refs, out) {
  const t0 = Date.now();
  const parts = [];
  for (const r of refs) parts.push({ inlineData: { mimeType: 'image/jpeg', data: (await sharp(r).rotate().resize(1600, 1600, { fit: 'inside' }).jpeg({ quality: 92 }).toBuffer()).toString('base64') } });
  parts.push({ text: prompt });
  const r = await vfetch(publisherURL(MODEL, 'generateContent', 'global'), { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '9:16' } } });
  const p = r.candidates?.[0]?.content?.parts?.find((x) => x.inlineData);
  if (!p) throw new Error('sin imagen: ' + JSON.stringify(r).slice(0, 300));
  await writeFile(out, Buffer.from(p.inlineData.data, 'base64'));
  console.log(out, ((Date.now() - t0) / 1000).toFixed(1) + ' s');
}
const paso = async (nombre, fn) => { try { await fn(); } catch (e) { console.log(`FALLÓ ${nombre}: ${e.message.slice(0, 300)}`); } };
const IGUAL = 'The product must be EXACTLY the one in the reference photo: same shape, proportions, colors, materials, every decoration, marking and letter in the same place. Do not redesign, clean up, add or remove anything on the product. Do not add any text or logo.';

await paso('vela estudio', () => imagen(`Professional product photograph for an ad, vertical 9:16. Place the candle from the reference photo on a rustic wooden table with warm autumn bokeh lights behind, soft studio key light from the left, natural contact shadow. Camera angle identical to the reference photo. ${IGUAL}`, ['samples/velas/vela-3.jpg'], `${OUT}/vela-estudio.png`));
await paso('mac estudio', () => imagen(`Professional product photograph for an ad, vertical 9:16. Place the laptop from the reference photo on a clean light wooden desk, soft daylight, natural contact shadow, screen off exactly as in the reference. Camera angle identical to the reference photo. ${IGUAL}`, ['samples/mac/mac.jpg'], `${OUT}/mac-estudio.png`));
await paso('vela avatar', () => imagen(`Photorealistic vertical 9:16 UGC selfie-style photo, phone front camera, soft window light. A fictional Mexican woman in her fifties, artisan, apron over a blouse, warm smile, in a home workshop softly out of focus. She holds the candle from the reference photo with both hands at chest height, tilted slightly toward the camera so its top is visible. ${IGUAL} No phone interface, no text.`, ['samples/velas/vela-3.jpg'], `${OUT}/vela-avatar.png`));
await paso('video avatar', async () => {
  const v = await animate({ tier: 'fast', seconds: 8, imagePath: `${OUT}/vela-avatar.png`, outPath: `${OUT}/vela-avatar.mp4`, audio: true, people: true,
    prompt: 'The woman keeps the same face and clothes and keeps holding the exact same candle, which does not change shape, color or decorations. Handheld selfie video. She says to the camera in Mexican Spanish, warm and natural: "Estas velas las hago yo a mano, con cera de soya. Huelen a canela con manzana. Cuestan trescientos ochenta pesos, mándame mensaje." No on-screen text, no subtitles, no music.',
    negative: 'subtitles, captions, on-screen text, logo, watermark, music, candle changing, flame' });
  console.log('video avatar', (v.ms / 1000).toFixed(1) + ' s');
});
await paso('video estudio', async () => {
  const v = await animate({ tier: 'fast', seconds: 4, imagePath: `${OUT}/vela-estudio.png`, outPath: `${OUT}/vela-estudio.mp4`,
    prompt: 'Very slow, smooth camera push-in toward the candle. The candle is completely static and rigid; it does not change shape, color or decorations. Background lights shimmer softly. No text.',
    negative: 'text, logo, flame, smoke, object morphing, hands, people' });
  console.log('video estudio', (v.ms / 1000).toFixed(1) + ' s');
});
