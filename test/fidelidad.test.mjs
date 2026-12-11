// Extras del Bloque 3 — Fidelidad con conjuntos y recortes fallidos. PNG sintéticos hechos con sharp; sin modelos ni red.
//  - Un artículo de varias piezas: si a la candidata le falta una pieza separada, la medición lo ve (antes solo se medía la
//    mancha más grande y la silueta salía al 100 %).
//  - Si el recorte sale vacío o falla, el anuncio no se aborta: se hace con la foto ORIGINAL a cuadro completo.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, access, stat } from 'node:fs/promises';
import sharp from 'sharp';
import { planBase, analysisBase, askSimulado } from './_apoyo.mjs';

const { silhouetteOf, checkSameItem } = await import('../src/fidelity.mjs');
const { bboxOfMask } = await import('../src/cutout.mjs');
const { start, finish } = await import('../src/pipeline.mjs');

const dir = await mkdtemp(path.join(os.tmpdir(), 'pev-fid-'));
const W = 600, H = 600;
// Imagen RGBA transparente con rectángulos opacos: [x, y, w, h].
async function piezas(nombre, rects) {
  const out = path.join(dir, nombre);
  await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(rects.map(([left, top, width, height]) => ({ input: { create: { width, height, channels: 4, background: { r: 180, g: 90, b: 40, alpha: 1 } } }, left, top })))
    .png().toFile(out);
  return out;
}
const CUERPO = [150, 100, 220, 400];          // la pieza grande
const ACCESORIO = [430, 380, 90, 110];        // una pieza separada (≈ 11 % del área de la grande)
const MOTA = [40, 40, 12, 12];                // ruido del recortador (≈ 0.2 %)
const conjunto = await piezas('conjunto.png', [CUERPO, ACCESORIO]);
const sinAccesorio = await piezas('sin-accesorio.png', [CUERPO]);
const conMota = await piezas('con-mota.png', [CUERPO, ACCESORIO, MOTA]);

test('silueta: quitar una pieza separada del conjunto ya no da 100 % de coincidencia', async () => {
  const s = await silhouetteOf(conjunto, sinAccesorio);
  assert.deepEqual(s.pieces, [2, 1]);
  assert.ok(s.aligned < 0.9, `la silueta alineada baja (salió ${s.aligned})`);
  const igual = await silhouetteOf(conjunto, conjunto);
  assert.deepEqual(igual.pieces, [2, 2]);
  assert.equal(igual.aligned, 1);
  assert.deepEqual((await silhouetteOf(conjunto, conMota)).pieces, [2, 2], 'una mota del recortador no cuenta como pieza');
});

// Recortador simulado para checkSameItem: devuelve el PNG con alfa ya hecho (como lo dejaría cutout()).
const recortador = (mapa) => async (src, outPng) => ({ path: /original/.test(path.basename(outPng)) ? mapa.original : mapa.candidata, bbox: { x: 0, y: 0, w: W, h: H }, source: { width: W, height: H } });
const medir = (original, candidata) => checkSameItem({ originalPath: original, candidatePath: candidata, workDir: path.join(dir, 'm' + Math.random().toString(36).slice(2)), onlyMeasure: true, cutter: recortador({ original, candidata }) });

test('mismo artículo: a la candidata le falta una pieza del conjunto → NO pasa la medición', async () => {
  const c = await medir(conjunto, sinAccesorio);
  assert.equal(c.ok, false);
  assert.equal(c.numeric.pieces_original, 2);
  assert.equal(c.numeric.pieces_candidate, 1);
  assert.ok(c.numeric.problems.some((p) => /piezas/.test(p)), c.numeric.problems.join('; '));
});

test('mismo artículo: el conjunto completo sí pasa, con o sin ruido del recortador', async () => {
  for (const cand of [conjunto, conMota]) {
    const c = await medir(conjunto, cand);
    assert.equal(c.ok, true, c.numeric.problems.join('; '));
    assert.equal(c.numeric.pieces_candidate, 2);
  }
});

test('recorte: una máscara vacía se detecta (antes daba una caja negativa y sharp tronaba)', () => {
  assert.equal(bboxOfMask(Buffer.alloc(40 * 30), 40, 30), null);
  const m = Buffer.alloc(40 * 30); for (let y = 10; y < 20; y++) for (let x = 5; x < 25; x++) m[y * 40 + x] = 255;
  assert.deepEqual(bboxOfMask(m, 40, 30), { minX: 5, minY: 10, maxX: 24, maxY: 19, area: 200 });
});

const foto = path.join(dir, 'foto.jpg');
await sharp({ create: { width: 900, height: 700, channels: 3, background: '#b08050' } }).jpeg().toFile(foto);
const analizador = async () => ({ data: analysisBase(['Son 3 piezas', 'Precio: $500']), meta: { label: 'analyze', ms: 0, usage: {} } });
const sinRecorte = (nombre, cutter, notas = []) => start({ imagePath: foto, sellerText: 'Vendo 3 velas de soya en $500', workDir: path.join(dir, 'job-' + nombre), onNote: (n) => notas.push(n), analyzer: analizador, cutter });

test('si el recorte falla o sale vacío, el encargo NO se aborta: queda sin recorte y lo dice la bitácora', async () => {
  for (const [nombre, cutter] of [
    ['vacio', async () => { throw Object.assign(new Error('el recorte salió vacío'), { code: 'RECORTE_VACIO' }); }],
    ['falla', async () => { throw new Error('ONNX: modelo no disponible'); }],
  ]) {
    const notas = [];
    const state = await sinRecorte(nombre, cutter, notas);
    assert.equal(state.cutout, null, nombre);
    assert.equal(state.cutout_check.ok, false);
    assert.ok(notas.some((n) => n.agente === 'fidelidad' && n.ok === false && /recort/i.test(n.hizo)), 'la bitácora dice que el recorte no sirvió');
    assert.ok(state.analysis.tips.length, 'y se le sugiere al vendedor una foto mejor');
  }
});

// Un render completo de verdad (FFmpeg local, sin modelos): tarda cerca de un minuto. PEV_TEST_RENDER=off lo salta.
test('sin recorte, el anuncio se hace con la foto ORIGINAL y pasa por los mismos verificadores; el cuadro final trae el precio', { skip: process.env.PEV_TEST_RENDER === 'off' && 'PEV_TEST_RENDER=off' }, async () => {
  const state = await sinRecorte('render', async () => { throw Object.assign(new Error('el recorte salió vacío'), { code: 'RECORTE_VACIO' }); });
  const sim = askSimulado({ plan: planBase(), afirmaciones: { claims: [] } });
  const r = await finish(state, { ask: sim.ask });
  assert.equal(r.fidelity.mode, 'original', 'tercer camino');
  assert.equal(r.fidelity.ok, true);
  assert.equal(r.entregable, true);
  assert.equal(r.fact_check.ok, true);
  assert.ok((await stat(r.video.path)).size > 10000, 'hay un MP4 de verdad');
  assert.ok(!sim.llamadas.some((c) => !['plan', 'afirmaciones'].includes(c.label)), 'no se paga una revisión de un recorte que no existe');
  // Cuadro final del video terminado: tamaño correcto y rótulo blanco en la zona del precio, sobre el panel oscuro del cierre.
  const { cuadroFinal, zonaPrecio } = await import('../scripts/eval.mjs');
  const cuadro = await cuadroFinal(r.video.path, r.video.duration, path.join(dir, 'final.png'));
  assert.deepEqual([cuadro.width, cuadro.height], [1080, 1920]);
  const z = await zonaPrecio(cuadro.path);
  assert.ok(z.rotulo > 0.01, `hay trazo de rótulo en la zona del precio (${z.rotulo})`);
  assert.ok(z.fondo_oscuro > 0.5, `sobre el panel oscuro del cierre (${z.fondo_oscuro})`);
  // Y los textos que este renderer dibuja de verdad incluyen el precio.
  const { drawnTexts } = await import('../src/render.mjs');
  assert.ok(drawnTexts(r.plan, 'original').some((t) => t.includes('$500')));
});
