// Verificador de fidelidad: mide con números (no con opinión de un modelo) que el artículo
// del video sea el de la foto. Un juez visual ya nos falló una vez; la proporción no miente.
import path from 'node:path';
import { runProc } from './cancel.mjs';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';
import { mkdir, readFile } from 'node:fs/promises';
import { cutout } from './cutout.mjs';
import { vfetch, openapiURL } from './vertex.mjs';
import { llmCost } from './costs.mjs';
import { askJSON } from './llm.mjs';

const TOL = 0.08; // cambio máximo de proporción alto/ancho

// 1. ¿El recorte salió completo? (artículo cortado por el borde de la foto, o recorte vacío/gigante)
export function checkCutout(cut) {
  const { bbox: b, source: s, coverage } = cut;
  const edges = [];
  if (b.x <= 1) edges.push('izquierdo');
  if (b.y <= 1) edges.push('superior');
  if (b.x + b.w >= s.width - 1) edges.push('derecho');
  if (b.y + b.h >= s.height - 1) edges.push('inferior');
  const problems = [];
  if (edges.length) problems.push(`el artículo toca el borde ${edges.join(' y ')} de la foto: puede estar cortado`);
  if (coverage < 0.03) problems.push('el artículo ocupa muy poco de la foto');
  if (coverage > 0.85) problems.push('no se distingue el artículo del fondo');
  return { ok: problems.length === 0, coverage, ratio: +(b.h / b.w).toFixed(3), problems };
}

// 2. ¿El artículo conserva su forma en el video? Recorta el artículo en un cuadro y compara proporción.
export async function checkFrame({ videoPath, at, refRatio, workDir, name = 'fidelidad' }) {
  const t0 = Date.now();
  const frame = path.join(workDir, `${name}_cuadro.jpg`);
  await runProc(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(at), '-i', videoPath, '-frames:v', '1', '-q:v', '2', frame], { name: 'ffmpeg' });
  const c = await cutout(frame, path.join(workDir, `${name}_recorte.png`));
  const ratio = await mainBlobRatio(c.path); // solo el artículo: los textos del video quedan fuera
  const change = ratio / refRatio - 1;
  return { ok: Math.abs(change) <= TOL, ref_ratio: +refRatio.toFixed(3), video_ratio: +ratio.toFixed(3), change_pct: +(change * 100).toFixed(1), tolerance_pct: TOL * 100, at, ms: Date.now() - t0 };
}

// Proporción alto/ancho de la mancha más grande del recorte (el artículo), ignorando textos o botones sueltos.
// Aquí sí se usa SOLO la mancha mayor: el cuadro viene de un video ya con rótulos, y un rótulo no es una pieza del artículo.
async function mainBlobRatio(pngPath) { return (await mainBlob(pngPath, { pieces: 'main' })).ratio; }

// El artículo en el alfa del recorte: proporción, caja (0..1 sobre la imagen recortada) y su silueta normalizada a S×S.
// Un artículo puede ser un CONJUNTO (dos raquetas, una licuadora con su vaso aparte): se conservan todas las piezas
// significativas, es decir, cada mancha separada con al menos PIECE_MIN del área de la mayor. Lo más chico es ruido del
// recortador. Antes solo se medía la mancha mayor, y quitar una pieza separada no cambiaba nada en la medición.
// `pieces: 'main'` (o PEV_FIDELITY_PIECES=main) vuelve a medir solo la mancha mayor.
const S = 96;
const PIECE_MIN = 0.03;
async function mainBlob(pngPath, { pieces = process.env.PEV_FIDELITY_PIECES === 'main' ? 'main' : 'significant' } = {}) {
  const { data, info } = await sharp(pngPath).extractChannel(3).resize({ width: 240 }).raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, seen = new Int32Array(W * H);
  let best = null, id = 0;
  const comps = [];
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || data[i] < 128) continue;
    id++;
    let n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
    const stack = [i]; seen[i] = id;
    while (stack.length) {
      const p = stack.pop(), x = p % W, y = (p / W) | 0; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) if (q >= 0 && q < W * H && !seen[q] && data[q] >= 128) { seen[q] = id; stack.push(q); }
    }
    const comp = { n, id, x0, y0, x1, y1 };
    comps.push(comp);
    if (!best || n > best.n) best = comp;
  }
  if (!best) throw new Error('no encontré el artículo en el cuadro');
  const keep = pieces === 'main' ? [best] : comps.filter((c) => c.n >= best.n * PIECE_MIN);
  const ids = new Set(keep.map((c) => c.id));
  const u = { x0: Math.min(...keep.map((c) => c.x0)), y0: Math.min(...keep.map((c) => c.y0)), x1: Math.max(...keep.map((c) => c.x1)), y1: Math.max(...keep.map((c) => c.y1)) };
  best = { n: keep.reduce((a, c) => a + c.n, 0), x0: u.x0, y0: u.y0, w: u.x1 - u.x0 + 1, h: u.y1 - u.y0 + 1 };
  // Silueta ALINEADA: la mancha se recorta por su caja y se estira a un cuadro S×S, así las dos siluetas quedan centradas y al
  // mismo tamaño sin importar dónde ni qué tan grande salió el artículo en cada imagen. Se guardan dos versiones:
  //  - sil: el CONTORNO relleno (cada fila y cada columna se rellena entre sus extremos). Es la que decide: el recorte automático
  //    deja huecos distintos en cada imagen (rayos de una rueda, plástico transparente, zonas claras) y eso no es un cambio del artículo;
  //  - silRaw: la máscara tal cual, solo como dato.
  const m = Buffer.alloc(best.w * best.h);
  for (let y = 0; y < best.h; y++) for (let x = 0; x < best.w; x++) m[y * best.w + x] = ids.has(seen[(best.y0 + y) * W + best.x0 + x]) ? 255 : 0;
  const toS = (buf) => sharp(buf, { raw: { width: best.w, height: best.h, channels: 1 } }).resize(S, S, { fit: 'fill' }).toColourspace('b-w').raw().toBuffer();
  const env = envelope(m, best.w, best.h);
  let envArea = 0; for (const v of env) if (v) envArea++;
  const [silRaw, sil] = await Promise.all([toS(m), toS(env)]);
  const fill = envArea ? best.n / envArea : 0; // qué tanto del contorno está realmente cubierto por la máscara (1 = macizo)
  // Proporción con precisión de la imagen completa (no de la miniatura de 240 px).
  return { ratio: best.h / best.w, box: { x: best.x0 / W, y: best.y0 / H, w: best.w / W, h: best.h / H }, sil, silRaw, fill, pieces: keep.length, touches: best.x0 === 0 || best.y0 === 0 || best.x0 + best.w >= W || best.y0 + best.h >= H };
}
// Contorno relleno de una máscara: un píxel queda dentro si está entre los extremos de su fila Y entre los de su columna.
function envelope(m, w, h) {
  const row = Buffer.alloc(w * h), out = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (m[y * w + x]) { if (a < 0) a = x; b = x; }
    for (let x = a; a >= 0 && x <= b; x++) row[y * w + x] = 1;
  }
  for (let x = 0; x < w; x++) {
    let a = -1, b = -1;
    for (let y = 0; y < h; y++) if (m[y * w + x]) { if (a < 0) a = y; b = y; }
    for (let y = a; a >= 0 && y <= b; y++) if (row[y * w + x]) out[y * w + x] = 255;
  }
  return out;
}
// Coincidencia de dos siluetas S×S ya alineadas por su caja; se toleran unos píxeles de desfase (el borde del recorte nunca cae igual).
function iou(a, b, maxShift = 3) {
  let best = 0;
  for (let dy = -maxShift; dy <= maxShift; dy++) for (let dx = -maxShift; dx <= maxShift; dx++) {
    let inter = 0, uni = 0;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const p = a[y * S + x] > 127, yy = y + dy, xx = x + dx, q = yy >= 0 && yy < S && xx >= 0 && xx < S && b[yy * S + xx] > 127;
      if (p && q) inter++; if (p || q) uni++;
    }
    if (uni && inter / uni > best) best = inter / uni;
  }
  return best;
}
// Solo para pruebas y diagnóstico: silueta alineada entre dos recortes PNG ya guardados.
export async function silhouetteOf(pngA, pngB) {
  const [A, B] = await Promise.all([mainBlob(pngA), mainBlob(pngB)]);
  return { aligned: +iou(A.sil, B.sil).toFixed(3), raw: +iou(A.silRaw, B.silRaw, 0).toFixed(3), change_pct: +((B.ratio / A.ratio - 1) * 100).toFixed(1), fill: [+A.fill.toFixed(2), +B.fill.toFixed(2)], pieces: [A.pieces, B.pieces] };
}

// 3. ¿Es EL MISMO artículo? Para imágenes o cuadros hechos por un modelo (foto de estudio, clip de Veo).
// Dos revisiones independientes contra la foto ORIGINAL; las dos tienen que pasar:
//  (a) medición: se recorta el artículo en ambas y se compara proporción alto/ancho (±8 %) y silueta alineada (IoU del contorno);
//  (b) detalles: Gemini lista diferencias en forma, color, partes, marcas y texto, y da veredicto.
// La medición existe porque un juez visual ya dejó pasar un vaso 22 % más alto; el juez existe porque
// la medición no ve un logo cambiado.
// Silueta (contorno alineado, 0..1): ≥ SIL_MIN pasa sin más; < SIL_VETO rechaza sola; en medio es DUDOSA: el recorte
// automático no agarró lo mismo en las dos imágenes (objetos calados, varios artículos, fondo revuelto) y no prueba un cambio.
// Una silueta dudosa no veta: decide la proporción y el juez, pero entonces el juez no puede haber visto NINGUNA diferencia
// de forma o proporción, ni siquiera menor.
const SIL_MIN = 0.8, SIL_VETO = 0.35;
export const SILHOUETTE = { min: SIL_MIN, veto: SIL_VETO };
const JUDGE_MODEL = process.env.PEV_JUDGE_MODEL || 'gemini-4-hydrogen';
const gbox = { type: 'object', description: 'Caja que encierra SOLO el artículo (sin manos, personas ni utilería), enteros 0–1000 sobre la imagen completa', properties: { ymin: { type: 'integer' }, xmin: { type: 'integer' }, ymax: { type: 'integer' }, xmax: { type: 'integer' } }, required: ['ymin', 'xmin', 'ymax', 'xmax'] };
const SAME_SCHEMA = {
  type: 'object',
  properties: {
    item: { type: 'string', description: 'Qué es el artículo, en pocas palabras' },
    box_original: gbox,
    box_candidate: gbox,
    measurements: { type: 'string', description: 'Antes de opinar, mide a ojo en cada imagen y anota: alto/ancho total del artículo; y si es un envase o tiene partes, la altura de la pared o del cuerpo respecto al ancho de la boca o de la base, y el tamaño relativo de sus partes. Original vs candidata.' },
    differences: {
      type: 'array',
      description: 'Diferencias EN EL ARTÍCULO entre la foto original y la candidata. Vacío si no hay.',
      items: {
        type: 'object',
        properties: {
          aspect: { type: 'string', enum: ['forma', 'proporcion', 'color', 'partes', 'marcas', 'texto', 'material'] },
          description: { type: 'string', description: 'Qué cambió, concreto, en español' },
          severity: { type: 'string', enum: ['menor', 'grave'] },
        },
        required: ['aspect', 'description', 'severity'],
      },
    },
    same_item: { type: 'boolean', description: 'true solo si un comprador que recibe el artículo de la foto original diría que es exactamente el del anuncio' },
    verdict: { type: 'string', description: 'Una frase en español sencillo' },
  },
  required: ['item', 'box_original', 'box_candidate', 'measurements', 'differences', 'same_item', 'verdict'],
};
const SAME_SYSTEM = `Eres un inspector de fidelidad de anuncios. Recibes la FOTO ORIGINAL que tomó el vendedor y una imagen CANDIDATA hecha por un modelo generativo que debe mostrar EXACTAMENTE el mismo artículo en otro lugar.
Tu trabajo es encontrar cambios en el ARTÍCULO, no elogiar la imagen. Parte de que el modelo SÍ cambió algo y búscalo. Los modelos generativos suelen: alargar o enderezar envases (paredes más altas o más rectas), cambiar la proporción alto/ancho, cambiar el número o el orden de piezas, inventar o deformar logos y letras (letras que ya no dicen lo mismo), limpiar desgaste, cambiar el tono del color o el material.
Compara parte por parte: contorno y proporción (mide, no supongas), cada pieza o decoración y su posición, colores, marcas, textos y logos letra por letra cuando se leen en la original.
NO cuentan como diferencia: fondo, superficie, luz, sombras, reflejos del nuevo lugar, nitidez, tamaño en el cuadro, ni un cambio muy leve del punto de vista.
Gravedad: "grave" = el comprador diría «esto no es lo que vi en el anuncio» (forma o proporción distinta, pieza de más o de menos, color distinto, marca o texto que se leía y ahora dice otra cosa). "menor" = diferencia apenas perceptible que no cambia qué artículo es.
same_item es false si hay al menos una diferencia grave o si no puedes ver bien el artículo en la candidata. Ante la duda, false.`;

// Juez: Gemini en Vertex, JSON estricto. Llamada directa (no askJSON) para pedirle más razonamiento que al resto del pipeline.
async function judgeSame({ images, prompt, effort }) {
  const t0 = Date.now();
  const content = [];
  for (const img of images) content.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${(await readFile(img)).toString('base64')}` } });
  content.push({ type: 'text', text: prompt });
  const body = { model: 'google/' + JUDGE_MODEL, messages: [{ role: 'system', content: SAME_SYSTEM }, { role: 'user', content }],
    response_format: { type: 'json_schema', json_schema: { name: 'mismo_articulo', schema: SAME_SCHEMA } }, reasoning_effort: effort || process.env.PEV_JUDGE_EFFORT || 'medium' };
  const j = await vfetch(openapiURL('global'), body); // vfetch ya reintenta 429, 5xx y errores de red
  const text = j.choices?.[0]?.message?.content || '';
  const data = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] || 'null');
  if (!data) throw new Error('el juez no devolvió JSON');
  return { data, meta: { model: 'vertex/' + JUDGE_MODEL, usage: j.usage, ms: Date.now() - t0 } };
}

const pad = (b, k) => { const x = Math.max(0, b.x - k * b.w), y = Math.max(0, b.y - k * b.h); return { x, y, w: Math.min(1 - x, b.w * (1 + 2 * k)), h: Math.min(1 - y, b.h * (1 + 2 * k)) }; };
const px = (b, m) => ({ left: Math.round(b.x * m.width), top: Math.round(b.y * m.height), width: Math.max(8, Math.min(m.width - Math.round(b.x * m.width), Math.round(b.w * m.width))), height: Math.max(8, Math.min(m.height - Math.round(b.y * m.height), Math.round(b.h * m.height))) });
const fromG = (g) => { const x = Math.min(g.xmin, g.xmax) / 1000, y = Math.min(g.ymin, g.ymax) / 1000; return { x, y, w: Math.abs(g.xmax - g.xmin) / 1000, h: Math.abs(g.ymax - g.ymin) / 1000 }; };
function boxIoU(a, b) {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = ix * iy, u = a.w * a.h + b.w * b.h - i;
  return u > 0 ? i / u : 0;
}

// Mide el artículo en una imagen: recorte + mancha principal. Con `within` (caja 0..1) mide solo dentro de esa zona.
async function measure(imgPath, outPng, { within, cut, cutter = cutout } = {}) {
  const m = await sharp(imgPath).metadata();
  let src = imgPath, off = { x: 0, y: 0, w: 1, h: 1 };
  if (within) {
    off = pad(within, 0.12);
    const r = px(off, m);
    off = { x: r.left / m.width, y: r.top / m.height, w: r.width / m.width, h: r.height / m.height };
    src = outPng.replace(/\.png$/, '_zona.jpg');
    await sharp(imgPath).extract(r).jpeg({ quality: 92 }).toFile(src);
  }
  const c = cut || await cutter(src, outPng);
  const bl = await mainBlob(c.path);
  // Caja de la mancha sobre la imagen completa (0..1).
  const inC = { x: (c.bbox.x + bl.box.x * c.bbox.w) / c.source.width, y: (c.bbox.y + bl.box.y * c.bbox.h) / c.source.height, w: bl.box.w * c.bbox.w / c.source.width, h: bl.box.h * c.bbox.h / c.source.height };
  const box = { x: off.x + inC.x * off.w, y: off.y + inC.y * off.h, w: inC.w * off.w, h: inC.h * off.h };
  return { box, ratio: (box.h * m.height) / (box.w * m.width), sil: bl.sil, silRaw: bl.silRaw, touches: bl.touches, pieces: bl.pieces };
}

async function sideBySide(a, boxA, b, boxB, out) {
  const crop = async (img, box) => { const m = await sharp(img).metadata(); return sharp(img).extract(px(pad(box, 0.06), m)).resize({ height: 720 }).jpeg({ quality: 90 }).toBuffer({ resolveWithObject: true }); };
  const [pa, pb] = await Promise.all([crop(a, boxA), crop(b, boxB)]);
  await sharp({ create: { width: pa.info.width + pb.info.width + 24, height: 720, channels: 3, background: '#ffffff' } })
    .composite([{ input: pa.data, left: 0, top: 0 }, { input: pb.data, left: pa.info.width + 24, top: 0 }]).jpeg({ quality: 90 }).toFile(out);
  return out;
}

// originalCutout (opcional): el recorte de la foto original que ya hizo el pipeline (cutout()), para no repetirlo.
// → { ok, numeric: { ok, ref_ratio, cand_ratio, change_pct, silhouette_iou, candidate_box, problems }, visual: { ok, differences, verdict }, cost_usd, ms }
export async function checkSameItem({ originalPath, candidatePath, workDir, name = 'mismo', originalCutout, effort, judge = judgeSame, onlyMeasure = false, silhouetteMin, cutter = cutout }) {
  const t0 = Date.now();
  workDir ||= path.dirname(candidatePath);
  await mkdir(workDir, { recursive: true });
  const a = path.join(workDir, `${name}_original.jpg`), b = path.join(workDir, `${name}_candidata.jpg`);
  // La original se normaliza igual que en cutout() para que su recorte ya hecho siga valiendo (mismas proporciones).
  await Promise.all([
    sharp(originalPath).rotate().resize(1400, 1400, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toFile(a),
    sharp(candidatePath).rotate().resize(1400, 1400, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toFile(b),
  ]);
  const numeric = { ok: false, problems: [] }, calls = [];
  const cost = () => +calls.reduce((s, m) => s + llmCost(m), 0).toFixed(4);
  const rate = (mA, mB, method) => {
    const change = mB.ratio / mA.ratio - 1, sil = iou(mA.sil, mB.sil);
    Object.assign(numeric, { method, ref_ratio: +mA.ratio.toFixed(3), cand_ratio: +mB.ratio.toFixed(3), change_pct: +(change * 100).toFixed(1), tolerance_pct: TOL * 100, silhouette_iou: +sil.toFixed(3), silhouette_raw_iou: +iou(mA.silRaw, mB.silRaw, 0).toFixed(3), silhouette_min: SIL_MIN, silhouette_veto: SIL_VETO, silhouette_doubt: sil < SIL_MIN && sil >= SIL_VETO, candidate_box: mB.box, touches_edge: mB.touches, pieces_original: mA.pieces, pieces_candidate: mB.pieces, problems: [] });
    if (Math.abs(change) > TOL) numeric.problems.push(`proporción alto/ancho ${mA.ratio.toFixed(2)} → ${mB.ratio.toFixed(2)} (${change > 0 ? '+' : ''}${(change * 100).toFixed(1)} %)`);
    // Conjuntos: si en una imagen hay una pieza separada que en la otra no está (o sobra), no es el mismo conjunto. Se rechaza y
    // el pipeline cae a un camino que usa la foto del vendedor (recorte real o foto original completa).
    if (mA.pieces !== mB.pieces) numeric.problems.push(`número de piezas distinto (${mA.pieces} en la foto → ${mB.pieces} en la candidata)`);
    if (sil < SIL_VETO) numeric.problems.push(`silueta distinta (coincide ${Math.round(sil * 100)} %, mínimo ${Math.round(SIL_VETO * 100)} %)`);
    numeric.ok = numeric.problems.length === 0;
  };
  const ask = async (pair) => {
    const r = await judge({ effort, images: [a, b, ...(pair ? [pair] : [])],
      prompt: `Imagen 1: FOTO ORIGINAL del vendedor. Imagen 2: CANDIDATA.${pair ? ' Imagen 3: el artículo de cada una, recortado y puesto lado a lado A LA MISMA ALTURA (izquierda = original, derecha = candidata): si uno se ve más angosto o más ancho que el otro, la proporción cambió.' : ''}\nUbica el artículo en las imágenes 1 y 2 (cajas), mide, compara y devuelve el JSON.` });
    calls.push(r.meta);
    const d = r.data, graves = (d.differences || []).filter((x) => x.severity === 'grave');
    return { ok: d.same_item === true && graves.length === 0, same_item: d.same_item, item: d.item, measurements: d.measurements, differences: d.differences || [], verdict: d.verdict, boxes: { original: fromG(d.box_original), candidate: fromG(d.box_candidate) } };
  };
  // (a) medición sobre la imagen completa
  let mA, mB, pair;
  try {
    [mA, mB] = await Promise.all([
      measure(a, path.join(workDir, `${name}_original_recorte.png`), { cut: originalCutout?.path ? originalCutout : undefined, cutter }),
      measure(b, path.join(workDir, `${name}_candidata_recorte.png`), { cutter }),
    ]);
    rate(mA, mB, 'recorte de la imagen completa');
    pair = await sideBySide(a, mA.box, b, mB.box, path.join(workDir, `${name}_lado_a_lado.jpg`));
  } catch (e) { numeric.error = e.message.slice(0, 160); numeric.problems = ['no pude medir el artículo: ' + numeric.error]; }
  // (b) detalles (onlyMeasure: solo la medición, para revisar varios cuadros de un clip sin pagar un juez por cuadro)
  // Sin juez, la silueta sí decide: mínimo SIL_MIN, o el que pase quien llama (p. ej. la silueta de la foto de estudio ya verificada menos un margen).
  if (onlyMeasure) {
    const min = Math.max(SIL_VETO, Math.min(SIL_MIN, silhouetteMin ?? SIL_MIN));
    if (numeric.ok && numeric.silhouette_iou < min) { numeric.problems.push(`silueta distinta (coincide ${Math.round(numeric.silhouette_iou * 100)} %, mínimo ${Math.round(min * 100)} %)`); numeric.ok = false; }
  }
  if (onlyMeasure) return { ok: numeric.ok, numeric, visual: null, pair, calls: 0, cost_usd: 0, ms: Date.now() - t0 };
  let visual;
  try {
    visual = await ask(pair);
    // Si el recorte automático agarró algo más que el artículo (una mano, una persona, utilería), la medición no vale:
    // se repite dentro de la caja donde el juez ubicó el artículo, y el juez vuelve a comparar con ese acercamiento.
    const offA = mA && boxIoU(mA.box, visual.boxes.original) < 0.6, offB = mB && boxIoU(mB.box, visual.boxes.candidate) < 0.6;
    if (offA || offB) {
      if (offA) mA = await measure(a, path.join(workDir, `${name}_original_recorte2.png`), { within: visual.boxes.original, cutter });
      if (offB) mB = await measure(b, path.join(workDir, `${name}_candidata_recorte2.png`), { within: visual.boxes.candidate, cutter });
      rate(mA, mB, 'recorte dentro de la caja del artículo (había algo más en la imagen)');
      pair = await sideBySide(a, offA ? visual.boxes.original : mA.box, b, offB ? visual.boxes.candidate : mB.box, path.join(workDir, `${name}_lado_a_lado.jpg`));
      const first = visual;
      visual = await ask(pair);
      visual.ok &&= first.ok; // con que una de las dos pasadas vea un cambio grave, no pasa
      if (!first.ok) visual.differences = [...first.differences.filter((d) => d.severity === 'grave'), ...visual.differences];
    }
  } catch (e) { visual = { ok: false, error: e.message.slice(0, 160), differences: [], verdict: 'No pude comparar los detalles.' }; }
  // Silueta dudosa: pasa solo si el juez no vio ninguna diferencia de forma o proporción (ni menor).
  if (numeric.ok && numeric.silhouette_doubt && visual.ok) {
    const shape = visual.differences.filter((d) => d.aspect === 'forma' || d.aspect === 'proporcion');
    if (shape.length) { visual.ok = false; visual.doubt_veto = true; numeric.problems.push(`silueta dudosa (${Math.round(numeric.silhouette_iou * 100)} %) y el juez vio una diferencia de forma: ${shape[0].description.slice(0, 120)}`); numeric.ok = false; }
  }
  return { ok: numeric.ok && visual.ok, numeric, visual, pair, model: calls[0]?.model, calls: calls.length, usage: calls.map((c) => c.usage), cost_usd: cost(), ms: Date.now() - t0 };
}

// Resumen de una línea para la bitácora.
export function sameItemSummary(c) {
  const n = c.numeric, v = c.visual || { differences: [], error: 'sin juez' };
  const med = n.error ? `medición: ${n.problems[0]}` : `proporción ${n.ref_ratio} → ${n.cand_ratio} (${n.change_pct > 0 ? '+' : ''}${n.change_pct} %, tolerancia ±${n.tolerance_pct} %), silueta ${Math.round(n.silhouette_iou * 100)} %${n.silhouette_iou >= n.silhouette_min ? '' : n.silhouette_iou < (n.silhouette_veto ?? n.silhouette_min) ? ' (muy baja: rechaza)' : ' (dudosa: el recorte automático no agarró lo mismo en las dos imágenes; no veta sola, deciden la proporción y el juez)'}`;
  const g = v.differences.filter((d) => d.severity === 'grave'), m = v.differences.length - g.length;
  const det = v.error ? `detalles: ${v.error}` : `detalles: ${g.length} diferencia${g.length === 1 ? '' : 's'} grave${g.length === 1 ? '' : 's'}${m ? ` y ${m} menor${m === 1 ? '' : 'es'}` : ''}${g.length ? ` (${g.map((d) => d.description).join('; ').slice(0, 220)})` : ''}`;
  return `${med}; ${det}`;
}

// 4. ¿El recorte sirve para armar el video? El respaldo pega el recorte sobre un fondo: si el recorte trae objetos vecinos,
// le falta un pedazo al artículo o dejó solo una parte diminuta, el video sale mal aunque la proporción «pase».
// Gemini mira la foto original junto al recorte puesto sobre gris neutro EN SU MISMO LUGAR Y TAMAÑO dentro de la foto.
const CUT_SCHEMA = {
  type: 'object',
  properties: {
    main_item: { type: 'string', description: 'Qué es el artículo principal que se vende, en pocas palabras' },
    only_main_item: { type: 'boolean', description: 'true si lo que quedó en el recorte es SOLO el artículo principal (sin objetos vecinos, muebles, manos, personas ni pedazos de fondo)' },
    complete: { type: 'boolean', description: 'true si el recorte conserva TODO lo que la foto muestra del artículo (no le faltan partes, no tiene huecos ni mordidas, no quedó solo un fragmento)' },
    reasonable_size: { type: 'boolean', description: 'true si lo recortado es el artículo a un tamaño útil (no una parte diminuta ni manchas sueltas)' },
    problems: { type: 'array', items: { type: 'string' }, description: 'Qué está mal, concreto y corto, en español. Vacío si todo está bien.' },
  },
  required: ['main_item', 'only_main_item', 'complete', 'reasonable_size', 'problems'],
  additionalProperties: false,
};
const CUT_SYSTEM = `Eres el revisor de recortes de un anuncio. Imagen 1: la FOTO ORIGINAL del vendedor. Imagen 2: lo que un recortador automático conservó de esa foto, sobre fondo gris liso, en el mismo lugar y tamaño que tenía en la foto (todo lo gris se eliminó).
El recorte se va a pegar sobre otro fondo para el anuncio. Decide si sirve:
- only_main_item: lo conservado es solo el artículo que se vende (si son varias piezas del mismo artículo o lote, cuentan todas). Falla si quedaron objetos vecinos, el mueble o soporte donde está apoyado, manos, o pedazos grandes de fondo.
- complete: no le falta nada de lo que la foto sí muestra del artículo. Falla si se comió una parte, si dejó huecos donde hay artículo, o si solo quedó un fragmento. Huecos reales del objeto (entre los rayos de una rueda, el asa de una taza) no cuentan como falla.
- reasonable_size: lo conservado es el artículo a un tamaño útil, no un pedacito ni manchas sueltas.
Lo que NO es falla: defectos pequeños del contorno que nadie notaría en un anuncio visto en el celular (un resto fino de fondo pegado al borde, un borde algo irregular, un huequito, una sombra pegada). Falla solo lo que un comprador notaría a simple vista: otro objeto reconocible, el soporte o mueble, una parte del artículo que falta, o que quedó solo un fragmento.
Si dudas entre un defecto pequeño y uno notorio, mira qué fracción de lo conservado ocupa: menos de una vigésima parte es pequeño. Si la imagen 2 está casi toda gris o casi nada gris, falla.`;

// → { ok, main_item, only_main_item, complete, reasonable_size, problems, preview, cost_usd, ms }
export async function reviewCutout({ originalPath, cutout: cut, workDir, name = 'revision_recorte', ask = askJSON }) {
  const t0 = Date.now();
  await mkdir(workDir, { recursive: true });
  const a = path.join(workDir, `${name}_original.jpg`), b = path.join(workDir, `${name}_recorte.jpg`);
  const k = Math.min(1, 1200 / Math.max(cut.source.width, cut.source.height));
  const sw = Math.round(cut.source.width * k), sh = Math.round(cut.source.height * k);
  const piece = await sharp(cut.path).resize(Math.max(1, Math.round(cut.bbox.w * k)), Math.max(1, Math.round(cut.bbox.h * k)), { fit: 'fill' }).png().toBuffer({ resolveWithObject: true });
  const left = Math.max(0, Math.min(sw - piece.info.width, Math.round(cut.bbox.x * k))), top = Math.max(0, Math.min(sh - piece.info.height, Math.round(cut.bbox.y * k)));
  await Promise.all([
    sharp(originalPath).rotate().resize(sw, sh, { fit: 'fill' }).jpeg({ quality: 88 }).toFile(a),
    sharp({ create: { width: sw, height: sh, channels: 3, background: '#808080' } }).composite([{ input: piece.data, left, top }]).jpeg({ quality: 88 }).toFile(b),
  ]);
  try {
    const r = await ask({ label: 'revisión del recorte', system: CUT_SYSTEM, schema: CUT_SCHEMA, images: [a, b], prompt: 'Imagen 1: foto original. Imagen 2: el recorte sobre gris. Revisa y devuelve el JSON.' });
    const d = r.data, ok = d.only_main_item === true && d.complete === true && d.reasonable_size === true;
    const problems = (d.problems || []).filter(Boolean);
    if (!ok && !problems.length) problems.push(!d.only_main_item ? 'el recorte trae algo más que el artículo' : !d.complete ? 'al artículo le falta una parte' : 'el artículo quedó muy pequeño');
    return { ok, main_item: d.main_item, only_main_item: d.only_main_item, complete: d.complete, reasonable_size: d.reasonable_size, problems, preview: b, model: r.meta.model, cost_usd: llmCost(r.meta), ms: Date.now() - t0 };
  } catch (e) {
    // Sin revisión no se confía en el recorte: quien llama usa la foto original a cuadro completo.
    return { ok: false, error: e.message.slice(0, 160), problems: ['no pude revisar el recorte'], preview: b, cost_usd: 0, ms: Date.now() - t0 };
  }
}
