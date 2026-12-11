// Flujo «personaje primero»: 1) imagen del personaje FICTICIO con el modelo de imagen de Gemini (Nano Banana),
// 2) Veo anima ESA imagen diciendo el guion. Prueba también el «molde»: mismo encuadre, rasgos distintos.
// node --env-file=.env scripts/avatar-flow-test.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import { vfetch, publisherURL } from '../src/vertex.mjs';
import { animate } from '../src/veo.mjs';

const CANDIDATOS = (process.env.PEV_IMAGE_MODEL ? [process.env.PEV_IMAGE_MODEL] : ['gemini-3-pro-image-preview', 'gemini-3-pro-image', 'gemini-2.5-flash-image']);
// El molde: encuadre, luz y pose fijos. Solo cambia la persona.
const MOLDE = (persona, lugar) => `Photorealistic vertical 9:16 photo, shot on a phone front camera at arm's length (UGC selfie framing), head and shoulders centered, eyes looking at the lens, soft natural window light from the left, shallow depth of field. ${persona} Background: ${lugar}, softly out of focus. Real skin texture, no retouching, no text, no logos, no watermark, no phone camera interface or buttons. This is a fictional person.`;
const PERSONAS = [
  ['abogada', 'A Mexican woman in her late thirties with shoulder-length dark hair, wearing a navy blazer over a cream blouse, friendly confident half smile.', 'a small tidy law office with a bookshelf'],
  ['contador', 'A Mexican man in his fifties with short gray hair and glasses, wearing a light blue shirt, calm trustworthy expression.', 'a modest home office with a desk and folders'],
  ['estilista', 'A Mexican woman in her twenties with curly hair tied up, wearing a black apron over a t-shirt, cheerful expression.', 'a small neighborhood beauty salon with mirrors'],
];
await mkdir('out/avatar', { recursive: true });
let modelo;
async function imagen(prompt, out) {
  const t0 = Date.now();
  for (const m of modelo ? [modelo] : CANDIDATOS) {
    try {
      const r = await vfetch(publisherURL(m, 'generateContent', 'global'), { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '9:16' } } });
      const part = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
      if (!part) throw new Error('sin imagen: ' + JSON.stringify(r).slice(0, 300));
      await writeFile(out, Buffer.from(part.inlineData.data, 'base64'));
      modelo = m;
      return { modelo: m, ms: Date.now() - t0, mime: part.inlineData.mimeType, uso: r.usageMetadata };
    } catch (e) { console.log(`  (${m}: ${e.message.slice(0, 160)})`); }
  }
  throw new Error('ningún modelo de imagen respondió');
}
for (const [nombre, persona, lugar] of PERSONAS) {
  const r = await imagen(MOLDE(persona, lugar), `out/avatar/${nombre}.png`);
  console.log(nombre, JSON.stringify(r));
}
const frase = '¿Problemas con tu contrato de renta? Soy abogada, te asesoro por WhatsApp. La primera consulta es gratis.';
const v = await animate({ tier: process.env.PEV_AVATAR_TIER || 'fast', seconds: 8, imagePath: 'out/avatar/abogada.png', outPath: 'out/avatar/abogada-desde-imagen.mp4', audio: true, people: true,
  prompt: `The woman in the image keeps the exact same face, hair, clothes and background. Handheld selfie video. She looks at the camera and says in Mexican Spanish, in a warm, natural tone: "${frase}" Light natural hand gesture. No on-screen text, no subtitles, no music.`,
  negative: 'subtitles, captions, on-screen text, logo, watermark, music, different person' });
console.log('video', JSON.stringify(v));
