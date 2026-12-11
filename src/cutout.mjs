// Recorte del artículo con un modelo de código abierto (IMG.LY, ONNX local, $0).
// Los píxeles del artículo NO se regeneran: se copian de la foto original y solo
// se usa la máscara alfa. Por eso color, marca, forma y desgaste se conservan.
import sharp from 'sharp';
import { removeBackground } from '@imgly/background-removal-node';
import { readFile } from 'node:fs/promises';

// Caja y área de lo que quedó en la máscara (alfa > 128). → null si la máscara está vacía.
export function bboxOfMask(mask, width, height) {
  let minX = width, minY = height, maxX = -1, maxY = -1, area = 0;
  for (let p = 0; p < width * height; p++) {
    if (mask[p] > 128) {
      area++;
      const x = p % width, y = (p / width) | 0;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  return area ? { minX, minY, maxX, maxY, area } : null;
}

export async function cutout(imagePath, outPath, { maxSide = 2000 } = {}) {
  const t0 = Date.now();
  // Normaliza orientación EXIF y tamaño de trabajo.
  const base = await sharp(await readFile(imagePath)).rotate().resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  const { width, height } = await sharp(base).metadata();
  const blob = await removeBackground(new Blob([base], { type: 'image/png' }), { model: 'medium', output: { format: 'image/png', type: 'mask' } });
  const maskRaw = await sharp(Buffer.from(await blob.arrayBuffer())).ensureAlpha().resize(width, height).extractChannel(3).raw().toBuffer();

  // Limpia la máscara: elimina el velo débil del fondo y endurece un poco el borde.
  const mask = Buffer.from(maskRaw);
  for (let i = 0; i < mask.length; i++) mask[i] = Math.max(0, Math.min(255, Math.round((mask[i] - 40) * 255 / 180)));

  // Píxeles originales + alfa (fidelidad por construcción).
  const rgb = await sharp(base).removeAlpha().raw().toBuffer();
  const rgba = Buffer.alloc(width * height * 4);
  for (let p = 0, q = 0; p < width * height; p++, q += 3) { rgba[p * 4] = rgb[q]; rgba[p * 4 + 1] = rgb[q + 1]; rgba[p * 4 + 2] = rgb[q + 2]; rgba[p * 4 + 3] = mask[p]; }
  const box = bboxOfMask(mask, width, height);
  // Máscara vacía (el modelo no encontró nada que separar del fondo): error claro. Quien llama usa la foto original.
  if (!box) throw Object.assign(new Error('el recorte salió vacío: no pude separar el artículo del fondo'), { code: 'RECORTE_VACIO' });
  const { minX, minY, maxX, maxY, area } = box;
  const pad = Math.round(Math.max(width, height) * 0.01);
  const bbox = { x: Math.max(0, minX - pad), y: Math.max(0, minY - pad) };
  bbox.w = Math.min(width, maxX + pad) - bbox.x; bbox.h = Math.min(height, maxY + pad) - bbox.y;
  await sharp(rgba, { raw: { width, height, channels: 4 } }).extract({ left: bbox.x, top: bbox.y, width: bbox.w, height: bbox.h }).png().toFile(outPath);
  return {
    path: outPath,
    source: { width, height },
    bbox,
    coverage: +(area / (width * height)).toFixed(3),
    ms: Date.now() - t0,
    method: 'imgly-background-removal-node (medium, ONNX local)',
    cost_usd: 0,
  };
}
