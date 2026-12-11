// «Fotógrafo de estudio»: un modelo de imagen rehace la foto casera como foto de anuncio (lugar, luz, encuadre 9:16)
// con EL MISMO artículo. Lo que devuelve NO se da por bueno aquí: el verificador (fidelity.checkSameItem) lo compara
// contra la foto original y, si el artículo cambió, se reintenta una vez o se usa el respaldo (recorte + composición).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { vfetch, publisherURL } from './vertex.mjs';
import { imageCost } from './costs.mjs';
import { sleep, checkAbort } from './cancel.mjs';

export const STUDIO_MODEL = process.env.PEV_IMAGE_MODEL || 'gemini-3-pro-image';
export const STUDIO_W = 1080, STUDIO_H = 1920;

const ANGLES = {
  eye_level: 'at eye level, straight on',
  slightly_above: 'from slightly above',
  from_above_45: 'from above at about 45 degrees',
  top_down: 'straight from the top (flat lay)',
};

const SAME = 'The product must be EXACTLY the one in the reference photo: same shape, same proportions (do not make it taller, wider, straighter or slimmer), same number of pieces, same colors, same materials, and every decoration, marking, label, wear mark and letter in the same place. Do not redesign, clean up, repair, complete, open, switch on, add or remove anything on the product. If part of the product is not visible in the reference, do not invent it: keep the same view.';

export function studioPrompt({ plan, scene = plan?.scene, strict = false }) {
  const place = scene?.veo_prompt ? scene.veo_prompt.replace(/\s+/g, ' ').trim() : 'A clean, softly lit surface with an out-of-focus neutral background.';
  const angle = ANGLES[scene?.camera_angle] ? ` The reference photo was taken ${ANGLES[scene.camera_angle]}.` : '';
  // Se pide como EDICIÓN de la foto (cambiar solo fondo, superficie y luz), no como una foto nueva: cuando se le pide
  // «pon el producto en tal lugar», el modelo lo vuelve a dibujar desde otro ángulo y cambia teclas, logos y proporciones.
  return [
    'Edit the reference photo into a professional product photograph for a social media ad, vertical 9:16, photorealistic.',
    'Change ONLY what surrounds the product: the background, the surface it rests on, and the lighting. The product itself is kept as photographed: same viewpoint, same perspective, same orientation and rotation in the frame, same arrangement of its pieces. Do not re-shoot it from another angle.',
    `New surroundings: ${place}`,
    `The surroundings must be drawn AS SEEN FROM THE VIEWPOINT OF THE REFERENCE PHOTO, even if the description above suggests another camera position.${angle} If the reference looks down at the product, the picture looks down at the new surface and shows little or no horizon. The product rests naturally on the new surface with a soft contact shadow and takes the light of the new surroundings.`,
    'Composition: ONE single full-bleed photograph. The surroundings fill the whole frame from edge to edge: no borders, no bands, no panels, no blank or flat-color areas, no collage, no frame within the frame. The product is complete, in sharp focus and centered. Extend the surroundings above and below the product to fill the vertical frame, so that the product takes roughly 60 to 70% of the frame width and nothing important sits in the top fifth or the bottom fifth of the picture (only surface or out-of-focus background there).',
    SAME,
    'No text, no letters, no logos, no watermark, no price tags, no people, no hands anywhere in the image (other than what is physically printed on the product itself). No extra props touching or overlapping the product.',
    strict ? 'IMPORTANT: a previous attempt was rejected because the product changed. Treat the product as a cut-out that cannot be repainted: every key, letter, label and edge stays exactly as in the reference; only the background, the surface and the lighting may change.' : '',
  ].filter(Boolean).join(' ');
}

async function generate(parts, imageConfig) {
  let r;
  // vfetch ya reintenta 429/5xx (5, 15 y 30 s). La cuota por minuto del modelo de imagen tarda más en soltarse cuando hay
  // varios trabajos a la vez (en el lote r1 siguió en 429 después de 45 s de espera): una última ronda tras 60 s.
  // Una llamada rechazada no se cobra.
  try { r = await call(parts, imageConfig); }
  catch (e) { if (e.status !== 429) throw e; await sleep(60000); r = await call(parts, imageConfig); } // la espera se corta si el trabajo se cancela
  const p = r.candidates?.[0]?.content?.parts?.find((x) => x.inlineData);
  if (!p) throw new Error('el modelo de imagen no devolvió imagen: ' + JSON.stringify(r).slice(0, 300));
  return Buffer.from(p.inlineData.data, 'base64');
}
function call(parts, imageConfig) {
  return vfetch(publisherURL(STUDIO_MODEL, 'generateContent', 'global'), { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig } });
}

// → { path (PNG 1080×1920), rawPath, prompt, model, ms, cost_usd }
export async function makeStudio({ imagePath, plan, scene, workDir, attempt = 1 }) {
  const t0 = Date.now();
  checkAbort();
  await mkdir(workDir, { recursive: true });
  const prompt = studioPrompt({ plan, scene, strict: attempt > 1 });
  const ref = await sharp(imagePath).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
  const parts = [{ inlineData: { mimeType: 'image/jpeg', data: ref.toString('base64') } }, { text: prompt }];
  let buf;
  // 2K para que el video 1080×1920 no salga de una imagen ampliada; si el modelo no acepta el tamaño, 1K.
  try { buf = await generate(parts, { aspectRatio: '9:16', imageSize: '2K' }); }
  catch (e) { if (e.status !== 400) throw e; buf = await generate(parts, { aspectRatio: '9:16' }); }
  if (await hasBands(buf)) { const e = new Error('la imagen salió con franjas lisas arriba o abajo en vez de una foto completa'); e.cost_usd = imageCost(STUDIO_MODEL); throw e; }
  const rawPath = path.join(workDir, `estudio_${attempt}_raw.png`);
  const out = path.join(workDir, `estudio_${attempt}.png`);
  await writeFile(rawPath, buf);
  await sharp(buf).resize(STUDIO_W, STUDIO_H, { fit: 'cover' }).png({ compressionLevel: 3 }).toFile(out);
  return { path: out, rawPath, prompt, model: STUDIO_MODEL, attempt, ms: Date.now() - t0, cost_usd: imageCost(STUDIO_MODEL) };
}

// ¿El modelo devolvió la foto con franjas lisas (arriba o abajo) en vez de una foto a cuadro completo?
// Señal: un borde horizontal duro de lado a lado y, del lado de afuera, filas de un solo tono.
export async function hasBands(input) {
  const w = 54, h = 96;
  const d = await sharp(input).resize(w, h, { fit: 'fill' }).greyscale().raw().toBuffer();
  const flat = (y) => { let s = 0, s2 = 0; for (let x = 0; x < w; x++) { const v = d[y * w + x]; s += v; s2 += v * v; } return Math.sqrt(Math.max(0, s2 / w - (s / w) ** 2)) < 3; };
  const edge = (y) => { let c = 0; for (let x = 0; x < w; x++) if (Math.abs(d[y * w + x] - d[(y + 1) * w + x]) > 10) c++; return c > w * 0.85; };
  for (let y = Math.round(h * 0.06); y < h * 0.45; y++) if (edge(y)) { let ok = true; for (let k = 0; k <= y; k++) ok &&= flat(k); if (ok) return true; }
  for (let y = Math.round(h * 0.55); y < h * 0.94; y++) if (edge(y)) { let ok = true; for (let k = y + 1; k < h; k++) ok &&= flat(k); if (ok) return true; }
  return false;
}
