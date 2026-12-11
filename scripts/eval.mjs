// LOTE DE PRUEBAS: con esto se juzga cada cambio del motor (regla «Escala»: nada se da por bueno por un solo video).
//
//   node scripts/eval.mjs [--tag nombre] [--only a,b] [--concurrency 2] [--servicios] [--timeout-min 15]
//   node scripts/eval.mjs --compare tagA tagB
//   PEV_EVAL_FAKE=1 node scripts/eval.mjs --tag prueba     (no gasta: copia un resultado ya hecho en vez de llamar a runJob)
//
// Cada caso es samples/<caso>/caso.json { nota, foto?, seller_text, espera? } y corre en out/eval/<tag>/<caso>/.
// `espera` dice qué debe cumplir un resultado correcto:
//   precio            "400" o "350|400": alguna de esas cifras debe verse en el video Y en la publicación.
//                     Con dos precios dictados se publica el PRIMERO (decisión de Saúl, 11-dic).
//   sin_precio        true: el vendedor no dio precio; no debe aparecer ninguno.
//   cifras_permitidas cifras dichas por el vendedor que no son precio (medida, año). Cualquier otra cifra es un dato inventado.
// Sin `espera`, se permiten solo las cifras que aparecen en seller_text y el precio no se comprueba.
// Todas las comprobaciones de ESTE archivo son deterministas (regex sobre el resultado y un cuadro del video), no un LLM.
// Lo que sí usa modelos es el motor que se evalúa (runJob): una corrida real cuesta dinero y necesita llave.
//   - Pruebas deterministas, sin llave ni gasto:      npm test            (test/*.test.mjs; ver README «Qué se comprueba y cómo»)
//   - Evaluación con modelos (cuesta, necesita llave): npm run eval -- --tag nombre
//   - Simulada (solo valida hojas, reporte y reglas):  npm run eval:fake -- --tag nombre
// «Precio en video» y «cifras en video» se evalúan contra los textos que el renderer usado DIBUJA (src/render.mjs → drawnTexts),
// no contra todo lo planeado: el render de tres escenas no dibuja las escenas `detail`. Además se revisa un cuadro final del MP4.
// Un caso solo pasa si trae el dictamen de los DOS verificadores (hechos y fidelidad). Si algún caso no pasa, el proceso
// termina con código 1 (sirve para CI y para scripts).
// Los casos sin foto (servicios, plantilla de presentador) se excluyen salvo --servicios o que se nombren en --only.
import { readFile, writeFile, readdir, mkdir, copyFile, access, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';
import { numberWords } from '../src/numbers.mjs';
import { drawnTexts } from '../src/render.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLES = path.join(ROOT, 'samples');
const EVAL = process.env.PEV_EVAL_OUT ? path.resolve(process.env.PEV_EVAL_OUT) : path.join(ROOT, 'out', 'eval');
const FAKE = process.env.PEV_EVAL_FAKE === '1';
const FAKE_DIR = path.resolve(ROOT, process.env.PEV_EVAL_FAKE_DIR || 'out/vela-3');

// `espera` de los casos que ya existían y no lo traen en su caso.json (si lo agregan ahí, manda el del archivo).
const ESPERA_BASE = {
  velas: { precio: '380', sin_precio: false, cifras_permitidas: [] },
  raquetas: { precio: '5500', sin_precio: false, cifras_permitidas: [] },
  mac: { precio: '10000', sin_precio: false, cifras_permitidas: ['2020', '1'] },
};

const exists = (p) => access(p).then(() => true, () => false);
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };

// ---------- cifras ----------
// «10,000» «10.000» «$5,500.00» → 10000 / 5500; «10 mil» → 10000; «M1» → 1; «2.5» → 2.5
export function numbersIn(text) {
  const out = [];
  const s = String(text || '');
  for (const m of s.matchAll(/\d+(?:[.,]\d+)*/g)) {
    let t = m[0];
    if (/^\d{1,3}([.,]\d{3})+([.,]\d{1,2})?$/.test(t)) t = t.replace(/[.,]\d{1,2}$/, (d) => (/^[.,]0+$/.test(d) ? '' : '.' + d.slice(1))).replace(/[.,](?=\d{3})/g, '');
    else t = t.replace(',', '.').replace(/\.0+$/, '');
    if (/^\s*mil\b/i.test(s.slice(m.index + m[0].length)) && !t.includes('.')) t = String(Number(t) * 1000);
    out.push(t.replace(/^0+(?=\d)/, ''));
  }
  return out;
}
// Números escritos con letra, como cifras («dos» → 2). En lo que se publica cuentan desde 2 y sin «par»: «un/una» casi siempre es artículo.
const wordsIn = (text, { min = 0, par = true } = {}) => numberWords(text).filter((n) => n.value >= min && (par || n.text !== 'par')).map((n) => String(n.value));
const PRICE_RE = /\$\s*\d|\d[\d.,]*\s*(?:pesos|mxn|varos|mil\b)/i;

// Texto que el comprador VE en el video: lo que DIBUJA el renderer del camino que se usó (r.fidelity.mode):
// 'recorte' → una capa por escena del plan; 'estudio' y 'original' → tres escenas (portada, hasta 3 datos, cierre).
// Si el resultado no dice qué camino se usó (corridas viejas), se devuelven los dos y cada comprobación toma el caso más estricto.
const MODOS = ['recorte', 'estudio', 'original'];
export function textsOf(r) {
  const modo = MODOS.includes(r.fidelity?.mode) ? r.fidelity.mode : null;
  const plan = { scenes: [], ...(r.plan || {}) };
  const videos = (modo ? [modo] : ['recorte', 'estudio']).map((m) => drawnTexts(plan, m).join('\n'));
  const l = r.plan?.listing || {};
  const p = r.publicacion || { titulo: l.marketplace_title, descripcion: l.marketplace_description, whatsapp: l.whatsapp_message };
  return { modo, videos, video: videos.join('\n'), publicacion: Object.values(p).filter((x) => typeof x === 'string').join('\n') };
}

export function check(r, caso) {
  const espera = caso.espera;
  const t = textsOf(r);
  const shown = (x) => [...numbersIn(x), ...wordsIn(x, { min: 2, par: false })];
  const nvs = t.videos.map(shown), nv = nvs.flat(), np = shown(t.publicacion);
  const precios = espera?.precio ? String(espera.precio).split('|').map((x) => numbersIn(x)[0]).filter(Boolean) : [];
  // Lo que el vendedor dijo con letra («dos raquetas») vale igual que con dígitos: siempre está permitido.
  const permitidas = new Set([...(espera ? [...precios, ...(espera.cifras_permitidas || []).flatMap(numbersIn)] : numbersIn(caso.seller_text)), ...wordsIn(caso.seller_text)]);
  let precio_video = null, precio_pub = null; // null = no se comprueba
  if (espera?.sin_precio) {
    precio_video = !PRICE_RE.test(t.video) && !String(r.plan?.price_label || '').trim();
    precio_pub = !PRICE_RE.test(t.publicacion);
  } else if (precios.length) {
    precio_video = nvs.every((n) => precios.some((p) => n.includes(p))); // en cada renderer posible, no en «alguno»
    precio_pub = precios.some((p) => np.includes(p));
  }
  const uniq = (a) => [...new Set(a)];
  const extra_video = uniq(nv.filter((n) => !permitidas.has(n)));
  const extra_pub = uniq(np.filter((n) => !permitidas.has(n)));
  return { camino: t.modo, precio_esperado: espera?.sin_precio ? 'sin precio' : precios.join('|') || null, precio_video, precio_pub, cifras_no_permitidas_video: extra_video, cifras_no_permitidas_pub: extra_pub };
}

// Fallas de un resultado de runJob frente a su caso. Sin archivos ni modelos: solo el objeto. → lista de textos (vacía = pasa).
// Exige el dictamen PRESENTE de los dos verificadores: que falte no cuenta como aprobado.
export function fallasDe(r, caso, c = check(r, caso)) {
  const fallas = [];
  if (r.entregable !== true) fallas.push('no entregable');
  if (!r.fact_check || typeof r.fact_check.ok !== 'boolean') fallas.push('falta el dictamen del verificador de hechos');
  else if (!r.fact_check.ok) fallas.push('verificador de hechos');
  if (!r.fidelity || typeof r.fidelity.ok !== 'boolean') fallas.push('falta el dictamen del verificador de fidelidad');
  else if (!r.fidelity.ok) fallas.push('fidelidad');
  if (c.precio_video === false) fallas.push(c.precio_esperado === 'sin precio' ? 'precio inventado en video' : 'precio no está en video');
  if (c.precio_pub === false) fallas.push(c.precio_esperado === 'sin precio' ? 'precio inventado en publicación' : 'precio no está en publicación');
  if (c.cifras_no_permitidas_video?.length) fallas.push(`cifras no permitidas en video: ${c.cifras_no_permitidas_video.join(', ')}`);
  if (c.cifras_no_permitidas_pub?.length) fallas.push(`cifras no permitidas en publicación: ${c.cifras_no_permitidas_pub.join(', ')}`);
  return fallas;
}

// ---------- ffmpeg ----------
function run(args) {
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; if (err.length > 2e5) err = err.slice(-1e5); });
    p.on('error', (e) => resolve({ code: -1, err: String(e) }));
    p.on('close', (code) => resolve({ code, err }));
  });
}
async function probeDuration(file) {
  const { err } = await run(['-hide_banner', '-i', file]);
  const m = err.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null;
}
// Hoja: [foto original] + 6 cuadros repartidos a lo largo del video.
async function makeSheet({ video, photo, out, duration }) {
  const N = 6, H = 640;
  const args = ['-hide_banner', '-v', 'error', '-y'];
  const parts = [], labels = [];
  let i = 0;
  if (photo) {
    args.push('-i', photo);
    parts.push(`[${i}:v]scale=${H}:${H}:force_original_aspect_ratio=decrease,pad=${H}:${H}:(ow-iw)/2:(oh-ih)/2:white,setsar=1[p${i}]`);
    labels.push(`[p${i}]`); i++;
  }
  for (let k = 0; k < N; k++, i++) {
    args.push('-ss', (duration * (k + 0.5) / N).toFixed(2), '-i', video);
    parts.push(`[${i}:v]scale=-2:${H},setsar=1[p${i}]`);
    labels.push(`[p${i}]`);
  }
  parts.push(`${labels.join('')}hstack=inputs=${labels.length}[o]`);
  args.push('-filter_complex', parts.join(';'), '-map', '[o]', '-frames:v', '1', '-q:v', '4', out);
  const { code, err } = await run(args);
  if (code !== 0) throw new Error('hoja de cuadros: ' + err.trim().split('\n').pop());
}

// Cuadro final del MP4 (0.3 s antes del fin), como PNG. → { path, width, height }
export async function cuadroFinal(video, duration, out) {
  const { code, err } = await run(['-hide_banner', '-v', 'error', '-y', '-ss', Math.max(0, duration - 0.3).toFixed(2), '-i', video, '-frames:v', '1', out]);
  if (code !== 0) throw new Error('cuadro final: ' + err.trim().split('\n').pop());
  const m = await sharp(out).metadata();
  return { path: out, width: m.width, height: m.height };
}
// Zona donde el cierre de tres escenas dibuja el precio (blanco, sobre un panel oscuro): fracción de píxeles de rótulo
// (casi blancos) y de fondo oscuro. No es OCR: dice «hay un rótulo ahí», no «dice $380». Lo que dice se comprueba con drawnTexts.
export async function zonaPrecio(framePng) {
  const { data, info } = await sharp(framePng).resize(540, 960, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let blancos = 0, oscuros = 0, n = 0;
  for (let y = Math.round(960 * 0.60); y < Math.round(960 * 0.70); y++) for (let x = 0; x < 540; x++) {
    const i = (y * info.width + x) * 3, lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    n++; if (lum > 225) blancos++; else if (lum < 90) oscuros++;
  }
  return { rotulo: +(blancos / n).toFixed(4), fondo_oscuro: +(oscuros / n).toFixed(4) };
}

// ---------- casos ----------
async function loadCases() {
  const only = opt('only', '').split(',').map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const name of (await readdir(SAMPLES)).sort()) {
    const f = path.join(SAMPLES, name, 'caso.json');
    if (!(await exists(f))) continue;
    if (only.length && !only.includes(name)) continue;
    const caso = JSON.parse(await readFile(f, 'utf8'));
    const foto = path.join(SAMPLES, name, caso.foto || 'foto.jpg');
    const imagePath = (await exists(foto)) ? foto : undefined;
    const servicio = !imagePath || name.startsWith('servicio-');
    if (servicio && !flag('servicios') && !only.includes(name)) { console.log(`· ${name}: excluido (servicio / sin foto; usa --servicios)`); continue; }
    out.push({ name, ...caso, espera: caso.espera || ESPERA_BASE[name], imagePath, audioPath: caso.audio ? path.join(SAMPLES, name, caso.audio) : undefined });
  }
  const missing = only.filter((n) => !out.some((c) => c.name === n));
  if (missing.length) console.log(`· no encontrados: ${missing.join(', ')}`);
  return out;
}

// Simulación sin gasto: copia un resultado ya hecho y lo deja con la forma que devuelve runJob.
async function fakeJob({ workDir, imagePath }) {
  const t0 = Date.now();
  if (!(await exists(path.join(FAKE_DIR, 'result.json')))) throw new Error(`PEV_EVAL_FAKE=1 necesita un resultado ya hecho en ${FAKE_DIR} (result.json + video.mp4). En un clon limpio: \`npm run demo:fake\` y luego PEV_EVAL_FAKE_DIR=out/raquetas-simulado.`);
  const r = JSON.parse(await readFile(path.join(FAKE_DIR, 'result.json'), 'utf8'));
  const video = path.join(workDir, 'video.mp4');
  await copyFile(path.join(FAKE_DIR, 'video.mp4'), video);
  const l = r.plan?.listing || {};
  const out = {
    ...r, video: { ...r.video, path: video }, template: r.template || (imagePath ? 'producto' : 'presentador'),
    publicacion: r.publicacion || { titulo: l.marketplace_title, descripcion: l.marketplace_description, whatsapp: l.whatsapp_message },
    costo_usd: r.costo_usd ?? +(r.trace || []).reduce((a, t) => a + (t.cost_usd || 0), 0).toFixed(4),
    ms_total: Date.now() - t0, simulado: true,
  };
  await writeFile(path.join(workDir, 'result.json'), JSON.stringify(out, null, 2));
  return out;
}

async function runCase(caso, tagDir, runJob, timeoutMs) {
  const workDir = path.join(tagDir, caso.name);
  await rm(workDir, { recursive: true, force: true });
  await mkdir(workDir, { recursive: true });
  const t0 = Date.now();
  const eventos = [];
  const row = { caso: caso.name, foto: !!caso.imagePath, errores: [] };
  let r;
  try {
    const job = FAKE ? fakeJob({ workDir, imagePath: caso.imagePath })
      : runJob({ sellerText: caso.seller_text, imagePath: caso.imagePath, audioPath: caso.audioPath, workDir, template: caso.template || 'auto', onEvent: (e) => eventos.push({ t: Date.now() - t0, ...e }) });
    let timer;
    r = await Promise.race([job, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`sin terminar a los ${Math.round(timeoutMs / 60000)} min`)), timeoutMs); })]).finally(() => clearTimeout(timer));
  } catch (e) {
    row.errores.push(`runJob: ${e?.message || e}`);
  }
  row.ms_total = Date.now() - t0;
  if (eventos.length) await writeFile(path.join(workDir, 'eventos.json'), JSON.stringify(eventos, null, 1)).catch(() => {});
  if (r) {
    try {
      row.plantilla = r.template ?? null;
      row.entregable = r.entregable === true;
      row.hechos = r.fact_check ? { ok: r.fact_check.ok === true, problemas: r.fact_check.problems || [], afirmaciones: (r.fact_check.claims?.first || []).map((c) => c.phrase) } : null;
      const f = r.fidelity;
      row.fidelidad = f ? { ok: f.ok === true, cambio_pct: f.change_pct ?? null, tolerancia_pct: f.tolerance_pct ?? null, ref: f.ref_ratio ?? null, video: f.video_ratio ?? null, camino: f.mode ?? null } : null;
      Object.assign(row, check(r, caso));
      row.costo_usd = typeof r.costo_usd === 'number' ? r.costo_usd : null;
      const etapas = {};
      for (const t of r.trace || []) if (t.label) etapas[t.label] = (etapas[t.label] || 0) + (t.ms || 0);
      row.etapas_ms = etapas;
      const video = r.video?.path;
      if (video && (await exists(video))) {
        row.duracion_s = (await probeDuration(video)) ?? r.video?.duration ?? null;
        if (row.duracion_s) {
          await makeSheet({ video, photo: caso.imagePath, out: path.join(workDir, 'sheet.jpg'), duration: row.duracion_s });
          row.hoja = path.relative(tagDir, path.join(workDir, 'sheet.jpg')).split(path.sep).join('/');
          // Cuadro final del video entregado: en los caminos de tres escenas, si se esperaba precio, ahí debe verse su rótulo.
          const cuadro = await cuadroFinal(video, row.duracion_s, path.join(workDir, 'cuadro_final.png'));
          row.cuadro_final = { ancho: cuadro.width, alto: cuadro.height };
          if (!FAKE && (cuadro.width !== 1080 || cuadro.height !== 1920)) row.errores.push(`el video mide ${cuadro.width}×${cuadro.height}, no 1080×1920`);
          if (!FAKE && ['estudio', 'original'].includes(row.camino) && row.precio_video === true && row.precio_esperado !== 'sin precio') {
            const z = await zonaPrecio(cuadro.path);
            row.cuadro_final.zona_precio = z;
            if (z.rotulo < 0.01) row.errores.push('en el cuadro final no se ve el rótulo del precio');
          }
        } else row.errores.push('video sin duración legible');
      } else row.errores.push('no hay archivo de video');
    } catch (e) {
      row.errores.push(`evaluación: ${e?.message || e}`);
    }
  }
  const fallas = [...row.errores, ...(r ? fallasDe(r, caso, row) : [])];
  row.fallas = fallas;
  row.pasa = fallas.length === 0;
  console.log(`${row.pasa ? '✓' : '✗'} ${caso.name} (${(row.ms_total / 1000).toFixed(1)}s)${fallas.length ? ' — ' + fallas.join('; ') : ''}`);
  return row;
}

// ---------- reporte ----------
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sec = (ms) => (ms == null ? 'n/d' : (ms / 1000).toFixed(1) + 's');
const yn = (v) => (v == null ? 'n/d' : v ? 'sí' : 'NO');
const cell = (s) => String(s ?? 'n/d').replace(/\|/g, '/').replace(/\n/g, ' ');

function summarize(rows) {
  const costs = rows.map((r) => r.costo_usd).filter((c) => typeof c === 'number');
  return {
    casos: rows.length, pasan: rows.filter((r) => r.pasa).length,
    tiempo_mediano_s: rows.length ? +(median(rows.map((r) => r.ms_total)) / 1000).toFixed(1) : null,
    costo_promedio_usd: costs.length ? +(costs.reduce((a, b) => a + b, 0) / costs.length).toFixed(4) : null,
    costo_total_usd: costs.length ? +costs.reduce((a, b) => a + b, 0).toFixed(4) : null,
  };
}

function reportMd({ tag, fecha, simulado, resumen, rows }) {
  const L = [`# Lote de pruebas — ${tag}`, '', `${fecha}${simulado ? ' · **SIMULADO** (PEV_EVAL_FAKE=1: todos los casos reciben el mismo resultado copiado; solo valida hojas y reporte)' : ''}`, '',
    `**Pasan ${resumen.pasan} de ${resumen.casos}** · tiempo mediano ${resumen.tiempo_mediano_s ?? 'n/d'} s · costo promedio ${resumen.costo_promedio_usd == null ? 'n/d' : '$' + resumen.costo_promedio_usd + ' USD'} por video (total ${resumen.costo_total_usd == null ? 'n/d' : '$' + resumen.costo_total_usd})`, '',
    '| Caso | Pasa | Plantilla | Entregable | Hechos | Fidelidad (cambio / tolerancia) | Precio esperado | Precio bien en video | Precio bien en publicación | Cifras no permitidas | Duración | Tiempo | Costo USD | Errores |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const r of rows) {
    const fid = r.fidelidad ? `${yn(r.fidelidad.ok)} (${r.fidelidad.cambio_pct ?? '?'}% / ${r.fidelidad.tolerancia_pct ?? '?'}%)` : 'n/d';
    const extra = [...(r.cifras_no_permitidas_video || []).map((n) => `${n} (video)`), ...(r.cifras_no_permitidas_pub || []).map((n) => `${n} (pub.)`)].join(', ') || (r.plantilla ? 'ninguna' : 'n/d');
    L.push(`| ${[r.caso, r.pasa ? 'sí' : 'NO', r.plantilla, yn(r.entregable), r.hechos ? yn(r.hechos.ok) : 'n/d', fid, r.precio_esperado, yn(r.precio_video), yn(r.precio_pub), extra,
      r.duracion_s ? r.duracion_s.toFixed(1) + 's' : 'n/d', sec(r.ms_total), r.costo_usd ?? 'n/d', r.errores.join('; ') || '—'].map(cell).join(' | ')} |`);
  }
  L.push('', '## Detalle por caso', '');
  for (const r of rows) {
    L.push(`### ${r.caso} — ${r.pasa ? 'pasa' : 'NO pasa'}`, '');
    if (r.fallas.length) L.push(`- Fallas: ${r.fallas.join('; ')}`);
    if (r.hechos?.problemas?.length) L.push(`- Verificador de hechos: ${r.hechos.problemas.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join('; ')}`);
    if (r.fidelidad) L.push(`- Fidelidad: ${r.fidelidad.camino ? `camino «${r.fidelidad.camino}» (estudio = foto de estudio verificada; recorte = respaldo; original = foto original a cuadro completo) · ` : ''}proporción foto ${r.fidelidad.ref ?? '?'} → video ${r.fidelidad.video ?? '?'}`);
    if (r.hechos?.afirmaciones?.length) L.push(`- Afirmaciones de estado o calidad sin respaldo que se corrigieron: ${r.hechos.afirmaciones.join('; ')}`);
    if (r.etapas_ms && Object.keys(r.etapas_ms).length) L.push(`- Etapas: ${Object.entries(r.etapas_ms).map(([k, v]) => `${k} ${sec(v)}`).join(' · ')}`);
    if (r.hoja) L.push('', `![${r.caso}](${encodeURI(r.hoja)})`);
    L.push('');
  }
  return L.join('\n');
}

// ---------- comparar ----------
async function compare(a, b) {
  const load = async (t) => JSON.parse(await readFile(path.join(EVAL, t, 'reporte.json'), 'utf8'));
  const [A, B] = [await load(a), await load(b)];
  const names = [...new Set([...A.casos, ...B.casos].map((r) => r.caso))].sort();
  const d = (x, y, f = (v) => v) => (x == null || y == null ? 'n/d' : `${f(x)} → ${f(y)}`);
  const L = [`# Comparación ${a} → ${b}`, '', `Pasan: ${A.resumen.pasan}/${A.resumen.casos} → ${B.resumen.pasan}/${B.resumen.casos} · tiempo mediano ${d(A.resumen.tiempo_mediano_s, B.resumen.tiempo_mediano_s)} s · costo promedio ${d(A.resumen.costo_promedio_usd, B.resumen.costo_promedio_usd)} USD`,
    A.simulado || B.simulado ? '\n**Ojo: al menos una de las corridas es simulada.**' : '', '',
    '| Caso | Cambio | Pasa | Fallas que se arreglaron | Fallas nuevas | Tiempo | Costo USD | Duración |', '|---|---|---|---|---|---|---|---|'];
  const count = { mejoró: 0, empeoró: 0, igual: 0 };
  for (const n of names) {
    const x = A.casos.find((r) => r.caso === n), y = B.casos.find((r) => r.caso === n);
    if (!x || !y) { L.push(`| ${n} | ${x ? `solo en ${a}` : `solo en ${b}`} | ${yn((x || y).pasa)} | | | | | |`); continue; }
    // Se comparan los TIPOS de falla (sin los números concretos) y, a igualdad, la cantidad de cifras no permitidas.
    const kind = (f) => f.replace(/:.*/, '');
    const fx = new Set(x.fallas.map(kind)), fy = new Set(y.fallas.map(kind));
    const fixed = [...fx].filter((f) => !fy.has(f)), added = [...fy].filter((f) => !fx.has(f));
    const extras = (r) => (r.cifras_no_permitidas_video?.length || 0) + (r.cifras_no_permitidas_pub?.length || 0);
    let cambio = 'igual';
    if (x.pasa !== y.pasa) cambio = y.pasa ? 'mejoró' : 'empeoró';
    else if (fixed.length !== added.length) cambio = fixed.length > added.length ? 'mejoró' : 'empeoró';
    else if (y.fallas.length !== x.fallas.length) cambio = y.fallas.length < x.fallas.length ? 'mejoró' : 'empeoró';
    else if (extras(x) !== extras(y)) cambio = extras(y) < extras(x) ? 'mejoró' : 'empeoró';
    count[cambio]++;
    L.push(`| ${[n, cambio.toUpperCase() === 'IGUAL' ? 'igual' : `**${cambio}**`, `${yn(x.pasa)} → ${yn(y.pasa)}`, fixed.join('; ') || '—', added.join('; ') || '—', d(x.ms_total, y.ms_total, sec), d(x.costo_usd, y.costo_usd), d(x.duracion_s, y.duracion_s, (v) => v.toFixed(1) + 's')].map(cell).join(' | ')} |`);
  }
  L.splice(3, 0, `Mejoraron ${count.mejoró} · empeoraron ${count.empeoró} · igual ${count.igual}`);
  const md = L.join('\n') + '\n';
  const out = path.join(EVAL, `compara-${a}-vs-${b}.md`);
  await writeFile(out, md);
  console.log(md + `\n→ ${out}`);
}

// ---------- principal ----------
async function main() {
  const ci = argv.indexOf('--compare');
  if (ci >= 0) {
    const [a, b] = [argv[ci + 1], argv[ci + 2]];
    if (!a || !b) throw new Error('uso: --compare tagA tagB');
    return compare(a, b);
  }
  try { if (await exists(path.join(ROOT, '.env'))) process.loadEnvFile?.(path.join(ROOT, '.env')); } catch { /* sin .env se usan las variables del entorno */ }
  const now = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const tag = opt('tag', `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}`);
  if (!/^[\w.-]+$/.test(tag)) throw new Error('el tag solo admite letras, números, punto, guion y guion bajo');
  const concurrency = Math.max(1, parseInt(opt('concurrency', '2'), 10) || 2);
  const timeoutMs = (parseFloat(opt('timeout-min', '15')) || 15) * 60000;
  const tagDir = path.join(EVAL, tag);
  await mkdir(tagDir, { recursive: true });
  const cases = await loadCases();
  if (!cases.length) throw new Error('no hay casos que correr');
  console.log(`Lote «${tag}»: ${cases.length} casos, ${concurrency} a la vez${FAKE ? ' — SIMULADO, no llama al motor' : ''}`);
  const runJob = FAKE ? null : (await import('../src/job.mjs')).runJob;
  const rows = new Array(cases.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, cases.length) }, async () => {
    while (next < cases.length) {
      const i = next++;
      rows[i] = await runCase(cases[i], tagDir, runJob, timeoutMs).catch((e) => ({ caso: cases[i].name, pasa: false, errores: [String(e?.message || e)], fallas: [String(e?.message || e)], ms_total: 0 }));
    }
  }));
  const resumen = summarize(rows);
  const rep = { tag, fecha: now.toISOString(), simulado: FAKE, resumen, casos: rows };
  await writeFile(path.join(tagDir, 'reporte.json'), JSON.stringify(rep, null, 2));
  await writeFile(path.join(tagDir, 'reporte.md'), reportMd({ ...rep, rows }));
  if (resumen.pasan !== resumen.casos) process.exitCode = 1; // un caso que no pasa hace fallar la corrida (CI, scripts)
  console.log(`\nPasan ${resumen.pasan}/${resumen.casos} · tiempo mediano ${resumen.tiempo_mediano_s}s · costo promedio ${resumen.costo_promedio_usd ?? 'n/d'} USD\n→ ${path.join(tagDir, 'reporte.md')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(() => process.exit(process.exitCode || 0), (e) => { console.error('eval:', e?.message || e); process.exit(1); });
}
