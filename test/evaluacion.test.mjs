// Bloque 3.6 — La evaluación del lote (scripts/eval.mjs) juzga lo que el video DIBUJA, exige los dictámenes de los dos
// verificadores y termina con código distinto de cero si algo falla. Pruebas deterministas: sin modelos ni red.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';
import { planBase } from './_apoyo.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ev = await import('../scripts/eval.mjs');
const { drawnTexts } = await import('../src/render.mjs');

// El director puso el precio SOLO en una escena `detail` (y no en price_label).
const planDetalle = () => planBase({
  price_label: '',
  scenes: [
    { type: 'hero', duration: 2, motion: 'push_in', title: 'Velas de soya', subtitle: '', bullets: [], region_index: -1 },
    { type: 'detail', duration: 2, motion: 'still', title: 'Solo $500', subtitle: '', bullets: [], region_index: 0 },
    { type: 'cta', duration: 2, motion: 'pull_out', title: 'Mándame mensaje', subtitle: '', bullets: [], region_index: -1 },
  ],
});
const caso = { name: 'ficticio', seller_text: 'Vendo 3 velas en $500', espera: { precio: '500', cifras_permitidas: ['3'] } };
const resultado = (plan, mode, extra = {}) => ({ entregable: true, plan, fact_check: { ok: true, problems: [] }, fidelity: { ok: true, mode, change_pct: 0, tolerance_pct: 8 }, ...extra });

test('textos dibujados: el render de tres escenas no dibuja las escenas `detail`; el de recorte sí', () => {
  const p = planDetalle();
  assert.ok(!drawnTexts(p, 'estudio').some((t) => t.includes('500')));
  assert.ok(!drawnTexts(p, 'original').some((t) => t.includes('500')));
  assert.ok(drawnTexts(p, 'recorte').some((t) => t.includes('500')));
  assert.ok(drawnTexts(planBase(), 'estudio').includes('$500'), 'con price_label el precio sí se dibuja');
  const muchos = planBase(); muchos.scenes[1].bullets = ['uno', 'dos', 'tres', 'cuatro', 'cinco'];
  assert.equal(drawnTexts(muchos, 'estudio').includes('cuatro'), false, 'tres escenas: máximo 3 datos');
  assert.equal(drawnTexts(muchos, 'recorte').includes('cuatro'), true);
  assert.equal(drawnTexts(muchos, 'recorte').includes('cinco'), false, 'recorte: máximo 4 datos');
});

test('«precio en video» se decide con lo dibujado por el camino que se usó, no con lo planeado', () => {
  assert.equal(ev.check(resultado(planDetalle(), 'estudio'), caso).precio_video, false, 'precio solo en `detail` + camino estudio: NO está en el video');
  assert.equal(ev.check(resultado(planDetalle(), 'original'), caso).precio_video, false);
  assert.equal(ev.check(resultado(planDetalle(), 'recorte'), caso).precio_video, true);
  assert.equal(ev.check(resultado(planBase(), 'estudio'), caso).precio_video, true);
  // Sin saber el camino (resultado viejo), el precio debe estar en TODOS los renderers para darse por bueno.
  assert.equal(ev.check({ plan: planDetalle() }, caso).precio_video, false);
  assert.equal(ev.check({ plan: planBase() }, caso).precio_video, true);
});

test('una cifra inventada que SÍ se dibuja se sigue detectando; una en una escena que no se dibuja no cuenta para el video', () => {
  const p = planBase(); p.scenes[1].bullets = ['3 piezas', '12 horas de aroma'];
  assert.deepEqual(ev.check(resultado(p, 'estudio'), caso).cifras_no_permitidas_video, ['12']);
});

test('dictámenes: sin el del verificador de hechos o el de fidelidad, el caso NO pasa', () => {
  const ok = ev.fallasDe(resultado(planBase(), 'estudio'), caso);
  assert.deepEqual(ok, []);
  const sinHechos = resultado(planBase(), 'estudio'); delete sinHechos.fact_check;
  assert.ok(ev.fallasDe(sinHechos, caso).some((f) => /falta el dictamen del verificador de hechos/.test(f)));
  const sinFid = resultado(planBase(), 'estudio'); delete sinFid.fidelity;
  assert.ok(ev.fallasDe(sinFid, caso).some((f) => /falta el dictamen del verificador de fidelidad/.test(f)));
  const fidNula = resultado(planBase(), 'estudio', { fidelity: { ok: null, omitida: true } });
  assert.ok(ev.fallasDe(fidNula, caso).some((f) => /fidelidad/.test(f)), 'una fidelidad omitida no es un dictamen aprobatorio');
  const hechosSinOk = resultado(planBase(), 'estudio', { fact_check: { problems: [] } });
  assert.ok(ev.fallasDe(hechosSinOk, caso).some((f) => /hechos/.test(f)));
});

// Corrida completa simulada (PEV_EVAL_FAKE=1): un video diminuto hecho con FFmpeg y un result.json ficticio.
async function correr(resultadoFicticio) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pev-eval-'));
  const fake = path.join(dir, 'fake'), out = path.join(dir, 'out');
  spawnSync(process.execPath, ['-e', `require('fs').mkdirSync(${JSON.stringify(fake)})`]);
  const v = spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x334455:s=108x192:d=1', '-pix_fmt', 'yuv420p', path.join(fake, 'video.mp4')]);
  assert.equal(v.status, 0, 'ffmpeg hizo el video de prueba');
  await writeFile(path.join(fake, 'result.json'), JSON.stringify(resultadoFicticio));
  const env = { PATH: process.env.PATH, PEV_EVAL_FAKE: '1', PEV_EVAL_FAKE_DIR: fake, PEV_EVAL_OUT: out };
  const code = await new Promise((res) => spawn(process.execPath, [path.join(ROOT, 'scripts', 'eval.mjs'), '--tag', 'prueba', '--only', 'velas'], { env, stdio: 'ignore', cwd: dir }).on('exit', res));
  return { code, reporte: JSON.parse(await readFile(path.join(out, 'prueba', 'reporte.json'), 'utf8')) };
}
const planVelas = () => planBase({ price_label: '$380', scenes: planBase().scenes.map((s) => ({ ...s, bullets: [] })), listing: { marketplace_title: 'Vela de soya', marketplace_description: 'Vela de cera de soya. Precio: $380.', whatsapp_message: 'Vendo esta vela en $380.' } });

test('eval termina con código 0 cuando todo pasa y distinto de 0 cuando algo falla', async () => {
  const bien = await correr(resultado(planVelas(), 'original', { video: { duration: 1 }, trace: [] }));
  assert.deepEqual(bien.reporte.casos[0].fallas, []);
  assert.equal(bien.code, 0);
  const sinDictamen = resultado(planVelas(), 'original', { video: { duration: 1 }, trace: [] }); delete sinDictamen.fidelity;
  const mal = await correr(sinDictamen);
  assert.ok(mal.reporte.casos[0].fallas.some((f) => /fidelidad/.test(f)));
  assert.notEqual(mal.code, 0, 'un caso que no pasa hace fallar la corrida');
});
