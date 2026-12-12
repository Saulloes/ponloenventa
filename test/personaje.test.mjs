// Plantillas con personaje (`ugc` con foto, `presentador` sin foto): selección, verificación del guion, honestidad del
// personaje, respaldo a `producto`, error claro sin foto y «Cambiar algo» reusando al personaje.
// Proveedores simulados (sin red, sin llaves, sin gasto). La foto y el «clip» son ficticios y se hacen aquí con sharp y FFmpeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, copyFile, access, readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { planBase, analysisBase, askSimulado } from './_apoyo.mjs';

const { runJob, pickTemplate } = await import('../src/job.mjs');
const { personaClaims, wantsNoPerson, compareSpoken, sellerAskedFirstPerson, clipPrompt, holdClipPrompt, holdRefPrompt, CLIP_NEGATIVE, HOLD_NEGATIVE, spokenUnsaid, commitments } = await import('../src/presenter.mjs');
const { checkFacts } = await import('../src/agent.mjs');
const { cleanNombre, prepareNegocio } = await import('../src/negocio.mjs');
const { subtitleGroups, renderUgc, pickVariant, variantSeed, VARIANTS } = await import('../src/ugc-render.mjs');
const { default: sharp } = await import('sharp');
const { default: ffmpegPath } = await import('ffmpeg-static');
const exists = (p) => access(p).then(() => true, () => false);
process.env.PEV_UGC_VARIANT = 'tarjeta'; // el montaje tiene variantes (se eligen por trabajo): aquí se fija una; las demás tienen sus pruebas al final
process.env.PEV_UGC_HOLD = 'off'; // estas pruebas ejercitan el camino B (tarjeta); el camino A (artículo en manos) tiene las suyas al final

const TEXTO = 'Vendo 3 velas de soya en $500';
const HECHOS = ['3 velas de soya', 'Precio: $500'];
const GUION = 'Mira estas velas de soya. Son 3 piezas por 500 pesos. Manda mensaje y pregunta por ellas.';
const guion = (over = {}) => ({ guion: GUION, personaje: 'A Mexican woman in her forties with short dark hair, wearing a plain green sweater, friendly smile.', lugar: 'a living room with plants',
  decisiones: ['La presenta una señora en su sala.', 'Es un personaje creado con IA y no se hace pasar por ti.'], sin_persona: false, cambiar_personaje: false, personaje_es_vendedor: false, cita_vendedor: '', ...over });

let dir, foto, clip;
before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'pev-personaje-'));
  foto = path.join(dir, 'foto.jpg');
  clip = path.join(dir, 'clip.mp4');
  await sharp({ create: { width: 800, height: 600, channels: 3, background: '#b9c4d0' } }).composite([{ input: { create: { width: 260, height: 320, channels: 3, background: '#7a3b12' } }, left: 270, top: 140 }]).jpeg().toFile(foto);
  const r = spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x667788:s=360x640:r=24:d=3', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
  assert.equal(r.status, 0, String(r.stderr));
});
after(() => rm(dir, { recursive: true, force: true }));

// Proveedores simulados. `over`: respuestas por etiqueta del LLM; `animate`/`heard`: comportamiento del video y de lo que «se oye».
function simulados({ over = {}, animate, heard = () => GUION, sameItem } = {}) {
  const cuenta = { image: 0, animate: 0, transcribe: 0, finish: 0, prompts: [] };
  const sim = askSimulado({
    plan: planBase(), afirmaciones: { claims: [] }, guion: guion(),
    'analista (sin foto)': { item_name_guess: 'Plomería a domicilio', seller_facts: ['Plomero a domicilio', 'Visita: $300'], seller_wishes: [], tips: [] },
    'revisión del personaje': { adulto: true, una_persona: true, objeto_en_manos: false, texto_o_interfaz: false, franjas_o_collage: false, cabeza_arriba: 0.38, nota: '' },
    'revisión del clip': { misma_persona: true, texto_en_pantalla: false, objeto_en_manos: false, otra_persona: false, articulo_duplicado: false, articulo_en_uso: false, utileria_que_implica_hechos: false, nota: '' },
    ...over,
  });
  const deps = {
    ask: sim.ask,
    analyzer: async () => ({ data: analysisBase(HECHOS), meta: { label: 'analyze', model: 'simulado', ms: 0, usage: {} } }),
    cutter: async () => null, // sin recorte: el respaldo usa la foto original a cuadro completo (solo FFmpeg, sin ONNX)
    image: async ({ outPath }) => { cuenta.image++; await sharp({ create: { width: 270, height: 480, channels: 3, background: '#998877' } }).png().toFile(outPath); return { path: outPath, model: 'simulado', ms: 0, cost_usd: 0 }; },
    animate: async (a) => { cuenta.animate++; cuenta.prompts.push(a.prompt); if (animate) await animate(a, cuenta.animate); await copyFile(clip, a.outPath); return { path: a.outPath, model: 'simulado', seconds: 8, ms: 0 }; },
    transcribe: async () => { cuenta.transcribe++; return { text: heard(cuenta.transcribe), model: 'simulado', ms: 0, usage: {} }; },
  };
  deps.sameItem = async () => { cuenta.sameItem = (cuenta.sameItem || 0) + 1; const ok = sameItem ? sameItem(cuenta.sameItem) : true; return { ok, numeric: { ok, ref_ratio: 1.2, cand_ratio: ok ? 1.21 : 1.5, change_pct: ok ? 0.8 : 25, tolerance_pct: 8, silhouette_iou: 0.9, silhouette_min: 0.8, problems: ok ? [] : ['proporción 1.20 → 1.50 (+25 %)'] }, visual: { ok, differences: [], verdict: '' }, cost_usd: 0.02, ms: 0 }; };
  return { deps, cuenta, sim };
}
const finishFalso = (cuenta) => async (state, { directed }) => { cuenta.finish++; return { entregable: true, plan: directed.p.data, video: { path: 'x', duration: 1 }, trace: state.trace, bitacora: state.bitacora, fidelity: { ok: true, mode: 'original' }, fact_check: { ok: true } }; };
const job = (nombre, extra) => runJob({ sellerText: TEXTO, imagePath: foto, workDir: path.join(dir, nombre), ...extra });

test('selección de plantilla: con foto → ugc; sin foto → presentador; PEV_UGC=off y el pedido explícito regresan a producto', () => {
  assert.equal(pickTemplate({ imagePath: 'f.jpg' }), 'ugc');
  assert.equal(pickTemplate({ template: 'auto', imagePath: undefined }), 'presentador');
  assert.equal(pickTemplate({ template: 'producto', imagePath: 'f.jpg' }), 'producto');
  assert.equal(pickTemplate({ template: 'presentador', imagePath: 'f.jpg' }), 'ugc', 'con foto, el personaje va siempre con la foto real');
  assert.equal(pickTemplate({ template: 'ugc' }), 'presentador', 'sin foto no hay tarjeta que mostrar');
  process.env.PEV_UGC = 'off';
  try { assert.equal(pickTemplate({ imagePath: 'f.jpg' }), 'producto'); assert.equal(pickTemplate({}), 'presentador'); } finally { delete process.env.PEV_UGC; }
  assert.ok(wantsNoPerson('vendo mi bici en 900, sin persona por favor'));
  assert.ok(wantsNoPerson('no quiero que salga nadie, solo el producto'));
  assert.ok(wantsNoPerson('que no salga ninguna persona'));
  assert.ok(!wantsNoPerson('vendo tamales, pedido mínimo 6, para personas con buen diente'));
});

test('honestidad del personaje: la primera persona se detecta sin modelo; solo se permite con cita real del vendedor', () => {
  for (const t of ['Yo la hice con mucho cariño.', 'Los hago en mi casa.', 'La compré y me encantó.', 'Soy abogada, te asesoro.', 'Mándame mensaje.', 'Escríbenos hoy.', 'Tenemos entrega.', 'Te lo recomiendo.'])
    assert.ok(personaClaims(t).length, `debe marcar: ${t}`);
  for (const t of [GUION, '¿Problemas con tu contrato de renta? Este despacho te asesora. Manda mensaje y pide informes.', 'Mira estos tenis, casi sin uso. Cuestan menos de lo que crees: llama ya.'])
    assert.deepEqual(personaClaims(t), [], `no debe marcar: ${t}`);
  assert.equal(sellerAskedFirstPerson({ personaje_es_vendedor: true, cita_vendedor: 'que diga que yo los hago' }, 'vendo tamales, que diga que yo los hago'), true);
  assert.equal(sellerAskedFirstPerson({ personaje_es_vendedor: true, cita_vendedor: 'que diga que yo los hago' }, 'vendo tamales a 25'), false, 'una cita que el vendedor no escribió no vale');
});

test('lo dicho contra el guion: mismas cifras con dígitos o con letra; otra cifra u otro texto no pasan', () => {
  assert.equal(compareSpoken(GUION, 'Mira estas velas de soya. Son tres piezas por quinientos pesos. Manda mensaje y pregunta por ellas.').ok, true);
  assert.equal(compareSpoken(GUION, 'Mira estas velas de soya. Son 3 piezas por 550 pesos. Manda mensaje y pregunta por ellas.').numbersOk, false);
  assert.equal(compareSpoken(GUION, 'Mira estas velas de soya. Manda mensaje y pregunta por ellas.').numbersOk, false, 'omitir el precio tampoco es «exactamente las del guion»');
  assert.equal(compareSpoken(GUION, 'Hola, bienvenidos a mi canal de cocina, hoy 3 recetas por 500 pesos.').ok, false);
  const g = subtitleGroups(GUION, { from: 0.2, to: 7.4 });
  assert.ok(g.length >= 3 && g.length <= 6 && g.every((x) => x.text.split(' ').length <= 7));
  assert.equal(g.map((x) => x.text).join(' '), GUION, 'los subtítulos son el guion revisado, palabra por palabra');
  assert.ok(g.every((x, i) => x.to > x.from && (i === 0 || x.from === g[i - 1].to)));
});

test('ugc de punta a punta: video con audio, guion revisado, costo por llamada y personaje que no sostiene nada', async () => {
  const { deps, cuenta } = simulados();
  const notas = [];
  const r = await job('ok', { deps, onEvent: (e) => e.type === 'nota' && notas.push(e) });
  assert.equal(r.template, 'ugc');
  assert.equal(r.entregable, true);
  assert.equal(r.fidelity.mode, 'ugc');
  assert.ok(await exists(r.video.path));
  assert.equal(r.video.width, 1080); assert.equal(r.video.height, 1920);
  assert.ok(r.video.duration > 5, 'clip + cierre');
  assert.equal(r.ugc.guion, GUION);
  assert.match(cuenta.prompts[0], /does not hold, pick up or show any object/);
  assert.ok(cuenta.prompts[0].includes(GUION));
  assert.equal(r.publicacion.titulo, 'Velas de soya');
  assert.ok(r.decisiones.some((d) => /IA/.test(d)));
  assert.ok(r.trace.every((t) => typeof t.cost_usd === 'number'), 'cada llamada lleva su costo');
  assert.ok(r.trace.some((t) => /actuación/.test(t.label) && t.cost_usd > 0.3), 'el clip con voz es lo caro y queda anotado');
  for (const a of ['guionista', 'casting', 'actor', 'escucha', 'render', 'fidelidad']) assert.ok(notas.some((n) => n.agente === a && n.rol), `falta la nota de ${a}`);
  assert.ok(await exists(path.join(dir, 'ok', 'personaje.png')));
  assert.match(await readFile(path.join(dir, 'ok', 'publicacion.txt'), 'utf8'), /\$500/);
});

test('guion con precio inventado: se rechaza y se regresa al guionista; si insiste, no hay clip y se entrega con producto', async () => {
  const malo = guion({ guion: 'Mira estas velas de soya. Son 3 piezas por 450 pesos. Manda mensaje y pregunta por ellas.' });
  // 1) El guionista corrige al segundo intento.
  let s = simulados({ over: { guion: (req, n) => (n === 1 ? malo : guion()) } });
  s.deps.finish = finishFalso(s.cuenta);
  let r = await job('precio-1', { deps: s.deps });
  assert.equal(r.template, 'ugc');
  assert.equal(r.ugc.guion, GUION);
  assert.ok(r.bitacora.some((b) => b.agente === 'hechos' && b.ok === false && /450/.test(b.hizo)), 'el rechazo queda en la bitácora');
  assert.match(s.sim.llamadas.filter((c) => c.label === 'guion')[1].prompt, /NOTA INTERNA[\s\S]*450/);
  assert.ok(!s.cuenta.prompts.some((p) => p.includes('450')), 'el precio inventado nunca llega al modelo de video');
  // 2) Insiste: una cifra inventada no se puede «quitar»; no se genera imagen ni clip.
  s = simulados({ over: { guion: malo } });
  s.deps.finish = finishFalso(s.cuenta);
  r = await job('precio-2', { deps: s.deps });
  assert.equal(r.template, 'producto');
  assert.equal(s.cuenta.image, 0); assert.equal(s.cuenta.animate, 0); assert.equal(s.cuenta.finish, 1);
  assert.match(r.ugc.motivo, /guion/);
});

test('«yo las hice» sin que el vendedor lo pida: se rechaza y, si el guionista insiste, la frase se quita antes de grabar', async () => {
  const malo = guion({ guion: 'Mira estas velas de soya. Yo las hice con mucho cariño. Son 3 piezas por 500 pesos. Manda mensaje y pregunta por ellas.', personaje_es_vendedor: true, cita_vendedor: 'que diga que yo las hago' });
  const { deps, cuenta } = simulados({ over: { guion: malo }, heard: () => GUION });
  const r = await job('yo', { deps });
  assert.equal(r.template, 'ugc');
  assert.ok(!/yo las hice/i.test(r.ugc.guion));
  assert.deepEqual(personaClaims(r.ugc.guion), []);
  assert.ok(!cuenta.prompts.some((p) => /Yo las hice/i.test(p)), 'la frase nunca llega al modelo de video');
  assert.ok(r.bitacora.some((b) => b.agente === 'hechos' && b.ok === false && /como si fuera el vendedor/.test(b.hizo)));
  assert.equal(r.fact_check.guion.primera_persona_pedida, false, 'la cita no está en lo que escribió el vendedor');
});

test('afirmación o compromiso sin respaldo en el guion («hacemos envíos»): el revisor lo marca y se quita', async () => {
  const malo = guion({ guion: 'Mira estas velas de soya, con envío gratis. Son 3 piezas por 500 pesos. Manda mensaje y pregunta por ellas.' });
  const marca = (req) => (/envío gratis/.test(req.prompt) ? { claims: [{ phrase: 'con envío gratis', kind: 'compromiso', field: 'scenes[0].title', seller_support: '', supported: false }] } : { claims: [] });
  const { deps, cuenta } = simulados({ over: { guion: malo, afirmaciones: marca } });
  const r = await job('envio', { deps });
  assert.equal(r.template, 'ugc');
  assert.ok(!/env[ií]o/i.test(r.ugc.guion));
  assert.ok(!cuenta.prompts.some((p) => /envío/i.test(p)));
});

test('Veo falla con foto: se entrega con la plantilla de producto (foto original, sin modelo) y queda anotado', async () => {
  const { deps, cuenta } = simulados({ animate: async () => { throw new Error('Veo sin video: {"raiMediaFilteredCount":1}'); } });
  const r = await job('veo-falla', { deps });
  assert.equal(r.template, 'producto');
  assert.equal(r.entregable, true);
  assert.ok(await exists(r.video.path), 'hay video de respaldo');
  assert.equal(r.fidelity.mode, 'original');
  assert.equal(cuenta.animate, 1, 'un error del modelo de video no se reintenta a ciegas');
  assert.ok(r.bitacora.some((b) => b.ok === false && /plantilla de producto/.test(b.hizo)));
  assert.match(r.ugc.motivo, /modelo de video/);
});

test('el clip dice otra cifra: un reintento y, si vuelve a fallar, respaldo; los dos clips quedan cobrados en la traza', async () => {
  const { deps, cuenta } = simulados({ heard: () => 'Mira estas velas de soya. Son 3 piezas por 550 pesos. Manda mensaje y pregunta por ellas.' });
  deps.finish = finishFalso(cuenta);
  const r = await job('otra-cifra', { deps });
  assert.equal(r.template, 'producto');
  assert.equal(cuenta.animate, 2);
  assert.equal(r.trace.filter((t) => /actuación/.test(t.label) && t.cost_usd > 0.3).length, 2);
  assert.ok(r.bitacora.some((b) => b.agente === 'escucha' && b.ok === false && /550/.test(b.hizo)));
  // Si el segundo clip sí dice lo del guion, se usa.
  const s2 = simulados({ heard: (n) => (n === 1 ? 'Mira estas velas de soya. Son 3 piezas por 550 pesos. Manda mensaje y pregunta por ellas.' : GUION) });
  const r2 = await job('otra-cifra-2', { deps: s2.deps });
  assert.equal(r2.template, 'ugc'); assert.equal(s2.cuenta.animate, 2); assert.equal(r2.ugc.intentos_clip, 2);
});

test('el clip trae texto quemado o un objeto en la mano: no se usa', async () => {
  const { deps, cuenta } = simulados({ over: { 'revisión del clip': { misma_persona: true, texto_en_pantalla: false, objeto_en_manos: true, otra_persona: false, nota: 'sostiene una vela' } } });
  deps.finish = finishFalso(cuenta);
  const r = await job('objeto', { deps });
  assert.equal(r.template, 'producto');
  assert.match(r.ugc.motivo, /sostiene o muestra un objeto/);
});

test('sin foto (servicio): plantilla presentador; si el personaje falla, error claro y sin video', async () => {
  const servicio = { plan: planBase({ headline: 'Plomero a domicilio', price_label: '$300 la visita', scenes: [{ type: 'hero', duration: 2, motion: 'still', title: 'Plomero a domicilio', subtitle: '', bullets: [], region_index: -1 }, { type: 'cta', duration: 2, motion: 'still', title: 'Mándame mensaje', subtitle: '', bullets: [], region_index: -1 }, { type: 'cta', duration: 2, motion: 'still', title: '', subtitle: '', bullets: [], region_index: -1 }],
    listing: { marketplace_title: 'Plomero a domicilio', marketplace_description: 'Visita en $300. Escríbeme.', whatsapp_message: 'Plomero a domicilio, visita $300.' } }),
    guion: guion({ guion: '¿Fuga en casa? Este plomero va a domicilio. La visita cuesta 300 pesos. Manda mensaje y pide la tuya.' }) };
  const texto = 'Soy plomero a domicilio, la visita cuesta $300';
  const s = simulados({ over: servicio, heard: () => '¿Fuga en casa? Este plomero va a domicilio. La visita cuesta 300 pesos. Manda mensaje y pide la tuya.' });
  const r = await runJob({ sellerText: texto, workDir: path.join(dir, 'servicio'), deps: s.deps });
  assert.equal(r.template, 'presentador');
  assert.equal(r.entregable, true);
  assert.equal(r.fidelity.mode, 'presentador');
  assert.ok(await exists(r.video.path));
  assert.equal(r.publicacion.titulo, 'Plomero a domicilio');
  // Falla el video y no hay foto: error claro, sin entregar nada a medias.
  const f = simulados({ over: servicio, animate: async () => { throw new Error('Veo: {"code":13}'); } });
  await assert.rejects(runJob({ sellerText: texto, workDir: path.join(dir, 'servicio-falla'), deps: f.deps }), (e) => e.code === 'PRESENTADOR_FALLO' && /^No pudimos hacer el video.*Sin foto no tenemos otra forma/.test(e.message) && !/Veo|code/.test(e.message));
  assert.ok(!(await exists(path.join(dir, 'servicio-falla', 'video.mp4'))));
});

test('«Cambiar algo»: reusa el análisis y el MISMO personaje; rehace guion y clip; otro personaje solo si se pide', async () => {
  const { deps, cuenta, sim } = simulados();
  const w = path.join(dir, 'cambio');
  await runJob({ sellerText: TEXTO, imagePath: foto, workDir: w, deps });
  assert.equal(cuenta.image, 1); assert.equal(cuenta.animate, 1);
  const r = await runJob({ sellerText: TEXTO, imagePath: foto, workDir: w, feedback: 'que suene más alegre', deps });
  assert.equal(r.template, 'ugc');
  assert.equal(cuenta.image, 1, 'la imagen del personaje no se vuelve a generar ni a cobrar');
  assert.equal(cuenta.animate, 2, 'el clip sí se rehace');
  assert.equal(r.ugc.personaje.reusado, true);
  const ultimo = sim.llamadas.filter((c) => c.label === 'guion').at(-1).prompt;
  assert.match(ultimo, /que suene más alegre/); assert.match(ultimo, /GUION DEL VIDEO ANTERIOR/);
  assert.ok(r.bitacora.some((b) => b.agente === 'casting' && /Reusé/.test(b.hizo)));
  // El vendedor pide otra persona: ahí sí se hace una imagen nueva.
  const s2 = simulados({ over: { guion: guion({ cambiar_personaje: true }) } });
  const r2 = await runJob({ sellerText: TEXTO, imagePath: foto, workDir: w, feedback: 'mejor que sea un señor', deps: s2.deps });
  assert.equal(s2.cuenta.image, 1); assert.equal(r2.ugc.personaje.reusado, false);
});

test('pedido explícito «sin persona»: producto, sin gastar en guion, imagen ni clip', async () => {
  const { deps, cuenta, sim } = simulados();
  deps.finish = async (state) => { cuenta.finish++; return { entregable: true, plan: planBase(), video: { path: 'x', duration: 1 }, trace: state.trace, bitacora: state.bitacora, fidelity: { ok: true }, fact_check: { ok: true } }; };
  const r = await runJob({ sellerText: TEXTO + '. Sin persona, solo el producto.', imagePath: foto, workDir: path.join(dir, 'sin-persona'), deps });
  assert.equal(r.template, 'producto');
  assert.equal(cuenta.image + cuenta.animate, 0);
  assert.equal(sim.llamadas.filter((c) => c.label === 'guion').length, 0);
  assert.match(clipPrompt('x'), /No on-screen text/);
});

// ---------- Camino A: el personaje sostiene el artículo, solo si el verificador confirma que es el mismo ----------
const conA = async (fn) => { process.env.PEV_UGC_HOLD = 'frame'; try { return await fn(); } finally { process.env.PEV_UGC_HOLD = 'off'; } };

test('camino A: primer cuadro con la foto como referencia, verificado antes del video y otra vez en 3 momentos del clip', async () => {
  const { deps, cuenta } = simulados();
  const refs = [];
  const img = deps.image; deps.image = async (a) => { refs.push(a.reference); return img(a); };
  const r = await conA(() => job('a-ok', { deps }));
  assert.equal(r.template, 'ugc');
  assert.match(r.ugc.camino, /^A/);
  assert.equal(r.fidelity.articulo, 'sostenido');
  assert.ok(refs[0] && /referencia\.jpg$/.test(refs[0]), 'el modelo de imagen recibe la foto del vendedor');
  assert.equal(cuenta.sameItem, 4, '1 revisión del primer cuadro + 3 cuadros del clip');
  assert.equal(cuenta.animate, 1);
  assert.match(cuenta.prompts[0], /do not rotate it, tilt it, open it, light it/);
  assert.deepEqual(r.video.data, ['3 piezas', '$500'], 'los datos en pantalla son los del plan verificado, dibujados por el render');
  assert.equal(r.video.card, null, 'sin tarjeta: el artículo ya está en sus manos');
  assert.ok(r.bitacora.some((b) => b.agente === 'fidelidad' && /3 momentos/.test(b.hizo) && b.ok));
});

test('camino A: si el primer cuadro cambia el artículo dos veces, NO se paga video con ese cuadro y se usa el camino B (foto real en tarjeta)', async () => {
  const { deps, cuenta } = simulados({ sameItem: () => false });
  const r = await conA(() => job('a-cuadro-malo', { deps }));
  assert.equal(r.template, 'ugc');
  assert.match(r.ugc.camino, /^B/);
  assert.equal(cuenta.image, 3, '2 intentos del primer cuadro + 1 personaje con manos vacías');
  assert.equal(cuenta.animate, 1, 'solo se graba el clip del camino B');
  assert.match(cuenta.prompts[0], /hands stay empty/);
  assert.equal(r.fidelity.por_construccion, true);
  assert.match(r.fidelity.sostenido_descartado, /fidelidad/);
  assert.ok(r.video.card, 'la foto real va en la tarjeta');
});

test('camino A: el artículo cambia a medio clip (o sale encendido / con una caja de regalo): un reintento estricto y luego camino B; tope de clips por video', async () => {
  // El primer cuadro pasa (llamada 1); en el clip, un cuadro no pasa.
  let s = simulados({ sameItem: (n) => n === 1 });
  let r = await conA(() => job('a-clip-malo', { deps: s.deps }));
  assert.match(r.ugc.camino, /^B/);
  assert.equal(s.cuenta.animate, 3, '2 clips del camino A + 1 del camino B = tope de 3 por video');
  assert.match(s.cuenta.prompts[1], /IMPORTANT: the product must not change/);
  assert.ok(r.bitacora.some((b) => b.agente === 'fidelidad' && b.ok === false && /NO pasa/.test(b.hizo)));
  assert.equal(r.trace.filter((t) => /^actuación/.test(t.label) && t.cost_usd).length, 3, 'los tres clips quedan en la traza con su costo');
  // Vela encendida y caja de regalo: lo marca el revisor de cuadros aunque la medición pase.
  s = simulados({ over: { 'revisión del clip': (req) => (/SOSTENIENDO/.test(req.system) ? { misma_persona: true, texto_en_pantalla: false, objeto_en_manos: false, otra_persona: false, articulo_duplicado: true, articulo_en_uso: true, utileria_que_implica_hechos: true, nota: '' } : { misma_persona: true, texto_en_pantalla: false, objeto_en_manos: false, otra_persona: false, nota: '' }) } });
  r = await conA(() => job('a-encendida', { deps: s.deps }));
  assert.match(r.ugc.camino, /^B/);
  assert.match(r.ugc.camino_a_descartado, /encendido|segunda unidad|utilería/);
});

test('el transcriptor contesta que «no hay audio»: se escucha otra vez antes de tirar un clip ya pagado', async () => {
  const { deps, cuenta } = simulados({ heard: (n) => (n === 1 ? 'No se ha adjuntado ningún archivo de audio para transcribir.' : GUION) });
  const r = await job('segunda-escucha', { deps });
  assert.equal(r.template, 'ugc');
  assert.equal(cuenta.animate, 1, 'no se graba otro clip');
  assert.ok(r.trace.some((t) => /2\.ª escucha/.test(t.label)));
});

// ---------- Lo DICHO contra los hechos del vendedor (el modelo de video puede añadir cosas al guion) ----------
const analizador = (hechos) => async () => ({ data: analysisBase(hechos), meta: { label: 'analyze', model: 'simulado', ms: 0, usage: {} } });

test('lo dicho contra los hechos, sin modelo: solo se marca lo AÑADIDO que el vendedor no dio; lo del guion aprobado y lo que sí dijo pasan', () => {
  const base = { guion: GUION, facts: HECHOS, sellerText: TEXTO };
  assert.equal(spokenUnsaid({ ...base, heard: GUION }).ok, true);
  const g = spokenUnsaid({ ...base, heard: GUION + ' Con garantía de un año.' });
  assert.equal(g.ok, false); assert.deepEqual(g.compromisos.map((c) => c.tipo), ['garantía']); assert.match(g.citas[0], /garantía/);
  assert.deepEqual(spokenUnsaid({ ...base, heard: GUION + ' Aceptan tarjeta y hay descuento.' }).compromisos.map((c) => c.tipo), ['formas de pago', 'ofertas']);
  assert.deepEqual(spokenUnsaid({ ...base, heard: GUION + ' Yo las hice.' }).persona, ['yo', 'hice']);
  assert.deepEqual(spokenUnsaid({ ...base, heard: GUION.replace('500', '550') }).cifras, ['550']);
  assert.equal(spokenUnsaid({ ...base, heard: 'Envía mensaje y pregunta por estas velas de soya. Son tres piezas por quinientos pesos.' }).ok, true, '«envía mensaje» no es un envío; las cifras con letra valen');
  // El transcriptor cambia una terminación de una palabra del guion ya aprobado: no es un compromiso nuevo.
  const centro = { guion: 'Mira estas velas de soya por 500 pesos. Hay entrega en el centro. Manda mensaje.', facts: [...HECHOS, 'Entrega en el centro'], sellerText: TEXTO + ', entrego en el centro' };
  assert.equal(spokenUnsaid({ ...centro, heard: 'Mira estas velas de soya por 500 pesos. Hay entregan el centro. Manda mensaje.' }).ok, true);
  assert.equal(spokenUnsaid({ ...centro, heard: centro.guion.replace('en el centro', 'a domicilio') }).ok, false, 'otra entrega distinta de la dicha sí se marca');
  // Que el vendedor lo haya NEGADO no lo autoriza; que lo haya dicho, sí (aunque el guion no lo trajera).
  assert.equal(spokenUnsaid({ ...base, sellerText: TEXTO + '. No hago envíos', heard: GUION + ' Hay envíos.' }).ok, false);
  assert.equal(spokenUnsaid({ ...base, sellerText: TEXTO + '. Hago envíos', heard: GUION + ' Hay envíos.' }).ok, true);
  assert.equal(spokenUnsaid({ ...base, sellerText: TEXTO + '. Hago envíos', heard: GUION + ' Hay envíos a todo México.' }).ok, false, '«envíos» no es «a todo México»');
  // El nombre del negocio no dispara nada, ni por su cifra dicha de otra forma ni por sus palabras.
  assert.equal(spokenUnsaid({ guion: GUION_NEG, facts: HECHOS, sellerText: TEXTO, names: [NEGOCIO], heard: GUION_NEG.replace('1910', 'diecinueve diez') }).ok, true);
  assert.equal(spokenUnsaid({ guion: 'En Envíos Luna hay velas de soya por 500 pesos. Manda mensaje.', facts: HECHOS, sellerText: TEXTO, names: ['Envíos Luna'], heard: 'En Envíos Luna hay velas de soya por 500 pesos. Manda mensaje.' }).ok, true);
  assert.equal(commitments('Manda mensaje y pregunta por ellas.').length, 0);
});

test('(a) el personaje dice bien el guion pero AÑADE una garantía: la toma se rechaza con nota en llano; un reintento y, si insiste, respaldo', async () => {
  const conGarantia = GUION + ' Tienen garantía de por vida.';
  const { deps, cuenta } = simulados({ heard: () => conGarantia });
  deps.finish = finishFalso(cuenta);
  const r = await job('dicho-garantia', { deps });
  assert.equal(compareSpoken(GUION, conGarantia).ok, true, 'contra el guion solo, esta toma pasaba');
  assert.equal(r.template, 'producto'); assert.equal(cuenta.animate, 2);
  const n = r.bitacora.find((b) => b.agente === 'escucha' && b.ok === false);
  assert.match(n.hizo, /^El personaje dijo algo que tú no dijiste: “Tienen garantía de por vida\.”; descartamos esa toma\./);
  assert.deepEqual(n.ver, { veredicto: 'rechazado', revisa: 'actor' });
  assert.match(r.ugc.motivo, /compromiso que el vendedor no dijo \(garantía/);
  // Si la segunda toma dice solo el guion, se usa.
  const s2 = simulados({ heard: (k) => (k === 1 ? conGarantia : GUION) });
  const r2 = await job('dicho-garantia-2', { deps: s2.deps });
  assert.equal(r2.template, 'ugc'); assert.equal(s2.cuenta.animate, 2);
});

test('el personaje se traba o deforma una palabra («velalas» por «velas»): la toma se rechaza con nota en llano y se graba otra', async () => {
  const trabado = GUION.replace('velas', 'velalas');
  assert.deepEqual(compareSpoken(GUION, trabado).stutter, ['velalas']);
  const { deps, cuenta } = simulados({ heard: (k) => (k === 1 ? trabado : GUION) });
  const r = await job('dicho-trabado', { deps });
  assert.equal(r.template, 'ugc'); assert.equal(cuenta.animate, 2);
  const n = r.bitacora.find((b) => b.agente === 'escucha' && b.ok === false);
  assert.match(n.hizo, /^El personaje se trabó al decir “velalas”; descartamos esa toma\./);
  assert.deepEqual(n.ver, { veredicto: 'rechazado', revisa: 'actor' });
});

test('(b) el personaje añade «envíos a todo México» sin que el vendedor lo dijera: la toma se rechaza', async () => {
  const { deps, cuenta } = simulados({ heard: () => 'Mira estas velas de soya. Son 3 piezas por 500 pesos, con envíos a todo México. Manda mensaje y pregunta por ellas.' });
  deps.finish = finishFalso(cuenta);
  const r = await job('dicho-envios', { deps });
  assert.equal(r.template, 'producto'); assert.equal(cuenta.animate, 2);
  assert.ok(r.bitacora.some((b) => b.agente === 'escucha' && b.ok === false && /tú no dijiste: “Son 3 piezas por 500 pesos, con envíos a todo México\.”/.test(b.hizo) && b.ver?.veredicto === 'rechazado'));
});

test('(c) transcripción fiel con diferencias pequeñas del transcriptor: la toma pasa', async () => {
  const { deps, cuenta } = simulados({ heard: () => 'mira estas velas de soya, son tres piezas por quinientos pesos. Manda un mensaje y pregunta por ella' });
  const r = await job('dicho-fiel', { deps });
  assert.equal(r.template, 'ugc'); assert.equal(cuenta.animate, 1);
  assert.ok(r.bitacora.some((b) => b.agente === 'escucha' && b.ok !== false && !/tú no dijiste/.test(b.hizo) && b.ver?.veredicto === 'pasa'));
  // Una palabra del guion aprobado que el transcriptor oye con otra terminación («entregan el centro») tampoco rechaza.
  const texto = 'Vendo 3 velas de soya en $500, entrego en el centro', g2 = 'Mira estas velas de soya. Son 3 piezas por 500 pesos y hay entrega en el centro. Manda mensaje.';
  const s2 = simulados({ over: { guion: guion({ guion: g2 }) }, heard: () => 'Mira estas velas de soya. Son 3 piezas por 500 pesos y hay entregan el centro. Manda mensaje.' });
  s2.deps.analyzer = analizador([...HECHOS, 'Entrega en el centro']);
  const r2 = await job('dicho-fiel-2', { deps: s2.deps, sellerText: texto });
  assert.equal(r2.template, 'ugc'); assert.equal(s2.cuenta.animate, 1);
});

test('(d) el vendedor SÍ dijo que hace envíos y el personaje lo dice: la toma pasa', async () => {
  const texto = 'Vendo 3 velas de soya en $500, hago envíos a todo México', g2 = 'Mira estas velas de soya. Son 3 piezas por 500 pesos y hacen envíos a todo México. Manda mensaje.';
  const { deps, cuenta } = simulados({ over: { guion: guion({ guion: g2 }) }, heard: () => g2 });
  deps.analyzer = analizador([...HECHOS, 'Hace envíos a todo México']);
  const r = await job('dicho-envios-si', { deps, sellerText: texto });
  assert.equal(r.template, 'ugc'); assert.equal(cuenta.animate, 1);
  assert.equal(r.ugc.transcrito, g2);
});

// ---------- Identidad del negocio (nombre y logo, opcionales) ----------
const NEGOCIO = 'Café 1910';
const GUION_NEG = 'En Café 1910 hay velas de soya. Son 3 piezas por 500 pesos. Manda mensaje y pregunta por ellas.';
const logoDePrueba = async (nombre = 'logo.png') => { const f = path.join(dir, nombre); await sharp({ create: { width: 300, height: 200, channels: 4, background: { r: 120, g: 40, b: 140, alpha: 0.8 } } }).png().toFile(f); return f; };

test('negocio sin modelo: el nombre se sanea; sus cifras y palabras no disparan «cifra inventada» ni primera persona, y no autorizan nada más', () => {
  assert.equal(cleanNombre('  Velas\n "Luna" \u0000{x}  '), 'Velas Luna x');
  assert.equal(cleanNombre('x'.repeat(200)).length, 60);
  const solo = (t, price = '') => planBase({ headline: t, price_label: price, scenes: [], listing: { marketplace_title: '', marketplace_description: '', whatsapp_message: '' } });
  const nums = (p) => p.map((x) => x.number);
  const hechos = ['Nombre del negocio (lo escribió el vendedor): Café 1910', 'Café de olla a $45'];
  assert.deepEqual(nums(checkFacts(solo('Café 1910: café de olla', '$45'), hechos)), [], 'el nombre es un hecho dicho');
  assert.deepEqual(nums(checkFacts(solo('Café 1910: café de olla', '$45'), ['Café de olla a $45'], { names: [NEGOCIO] })), [], 'con el nombre declarado no hace falta que el analista lo anote');
  assert.deepEqual(nums(checkFacts(solo('CAFE 1910, desde 1910', '$45'), hechos, { names: [NEGOCIO] })), ['1910'], 'el 1910 del nombre no autoriza «desde 1910»');
  assert.deepEqual(nums(checkFacts(solo('Café 1910', '$1910'), hechos, { names: [NEGOCIO] })), ['1910'], 'ni un precio de 1910');
  assert.deepEqual(nums(checkFacts(solo('Tres Marías: tamales a 25 pesos'), ['Tamales a 25 pesos'], { names: ['Tres Marías'] })), []);
  assert.deepEqual(nums(checkFacts(solo('Tres Marías: tres tamales a 25 pesos'), ['Tamales a 25 pesos'], { names: ['Tres Marías'] })), ['tres'], 'el «tres» fuera del nombre sí se revisa');
  assert.ok(personaClaims('En Mi Tiendita hay velas de soya.').length);
  assert.deepEqual(personaClaims('En Mi Tiendita hay velas de soya.', ['Mi Tiendita']), []);
  assert.ok(personaClaims('En Mi Tiendita tenemos velas.', ['Mi Tiendita']).includes('tenemos'), 'nombrar el negocio no permite hablar por él');
  assert.equal(compareSpoken(GUION_NEG, 'En Café diecinueve diez hay velas de soya. Son 3 piezas por 500 pesos. Manda mensaje y pregunta por ellas.', { names: [NEGOCIO] }).ok, true, 'la cifra del nombre puede oírse de otra forma');
  assert.equal(compareSpoken(GUION_NEG, 'En Café 1910 hay velas de soya. Son 3 piezas por 550 pesos. Manda mensaje y pregunta por ellas.', { names: [NEGOCIO] }).numbersOk, false);
});

test('negocio de punta a punta: el nombre llega al guionista, se dice sin rechazo, sale en el video (con el logo tal cual) y en la publicación; «Cambiar algo» lo conserva', async () => {
  const { deps, sim } = simulados({ over: { guion: guion({ guion: GUION_NEG }) }, heard: () => GUION_NEG });
  const w = path.join(dir, 'negocio'), notas = [];
  const r = await runJob({ sellerText: TEXTO, imagePath: foto, workDir: w, negocio: { nombre: `  ${NEGOCIO}  `, logoPath: await logoDePrueba() }, deps, onEvent: (e) => e.type === 'nota' && notas.push(e) });
  assert.equal(r.entregable, true); assert.equal(r.template, 'ugc');
  const pedido = sim.llamadas.find((c) => c.label === 'guion').prompt;
  assert.match(pedido, /Nombre del negocio \(lo escribió el vendedor\): Café 1910/);
  assert.equal(r.ugc.guion, GUION_NEG, 'el guion con el nombre pasa tal cual');
  assert.equal(sim.llamadas.filter((c) => c.label === 'guion').length, 1, 'sin rechazo ni segundo intento');
  assert.ok(!notas.some((n) => n.agente === 'hechos' && n.ok === false), 'ningún verificador lo rechazó');
  assert.match(sim.llamadas.find((c) => c.label === 'afirmaciones').prompt, /El nombre de mi negocio es: Café 1910/, 'el revisor de afirmaciones sabe que el vendedor lo dijo');
  assert.match(sim.llamadas.find((c) => c.label === 'plan').prompt, /Nombre del negocio/);
  assert.deepEqual(r.video.marca, { nombre: true, logo: true });
  assert.deepEqual(r.negocio, { nombre: NEGOCIO, logo: 'negocio-logo.png', notas: [] });
  const logo = await sharp(path.join(w, 'negocio-logo.png')).metadata();
  assert.equal(logo.width, 300); assert.equal(logo.hasAlpha, true, 'el logo se guarda tal cual (sin agrandar, con su transparencia)');
  for (const f of ['u_marca.png', 'u_c_marca.png']) assert.ok(await exists(path.join(w, 'render', f)), f);
  assert.match(r.publicacion.descripcion, /Café 1910/); assert.match(r.publicacion.whatsapp, /Café 1910/);
  assert.match(await readFile(path.join(w, 'publicacion.txt'), 'utf8'), /Café 1910/);
  assert.ok(notas.some((n) => n.agente === 'negocio' && /Café 1910/.test(n.hizo)));
  assert.equal(JSON.parse(await readFile(path.join(w, 'analysis.json'), 'utf8')).negocio.nombre, NEGOCIO);
  // «Cambiar algo» en OTRA carpeta (como el servidor: copia el estado del motor) y sin volver a mandar el negocio.
  const w2 = path.join(dir, 'negocio-cambio');
  await mkdir(w2, { recursive: true });
  for (const f of ['analysis.json', 'ugc.json', 'personaje.png', 'negocio-logo.png']) await copyFile(path.join(w, f), path.join(w2, f));
  const r2 = await runJob({ sellerText: TEXTO, imagePath: foto, workDir: w2, feedback: 'que suene más alegre', deps });
  assert.equal(r2.entregable, true);
  assert.match(sim.llamadas.filter((c) => c.label === 'guion').at(-1).prompt, /Nombre del negocio \(lo escribió el vendedor\): Café 1910/);
  assert.deepEqual(r2.video.marca, { nombre: true, logo: true });
  assert.equal(r2.negocio.nombre, NEGOCIO);
  assert.match(r2.publicacion.whatsapp, /Café 1910/);
});

test('negocio: un logo inválido o enorme se ignora con una nota y el video sale con el nombre; solo logo también vale', async () => {
  const malo = path.join(dir, 'no-es-imagen.png');
  await writeFile(malo, 'esto no es una imagen');
  const s = simulados();
  const r = await runJob({ sellerText: TEXTO, imagePath: foto, workDir: path.join(dir, 'logo-malo'), negocio: { nombre: 'Velas Luna', logoPath: malo }, deps: s.deps });
  assert.equal(r.entregable, true);
  assert.equal(r.negocio.logo, null); assert.equal(r.negocio.notas.length, 1);
  assert.deepEqual(r.video.marca, { nombre: true, logo: false });
  assert.ok(r.bitacora.some((b) => b.agente === 'negocio' && b.ok === false && /No usé el logo/.test(b.hizo)));
  assert.ok(!(await exists(path.join(dir, 'logo-malo', 'negocio-logo.png'))));
  const enorme = path.join(dir, 'enorme.png');
  await sharp({ create: { width: 6000, height: 5000, channels: 3, background: '#ffffff' } }).png().toFile(enorme);
  const gif = path.join(dir, 'logo.gif');
  await sharp({ create: { width: 64, height: 64, channels: 3, background: '#123456' } }).gif().toFile(gif);
  for (const f of [enorme, gif, path.join(dir, 'no-existe.png')]) { const n = await prepareNegocio({ nombre: 'Velas Luna', logoPath: f }, dir); assert.equal(n.logo, null, f); assert.equal(n.notas.length, 1); }
  assert.equal(await prepareNegocio({ nombre: '  ', logoPath: undefined }, dir), null, 'sin nombre ni logo no hay negocio');
  // Solo logo, sin nombre, y sin foto (presentador): el cierre lleva el logo.
  const servicio = { guion: guion({ guion: '¿Fuga en casa? Este plomero va a domicilio. La visita cuesta 300 pesos. Manda mensaje y pide la tuya.' }),
    plan: planBase({ headline: 'Plomero a domicilio', price_label: '$300 la visita', scenes: [{ type: 'hero', duration: 2, motion: 'still', title: 'Plomero a domicilio', subtitle: '', bullets: [], region_index: -1 }, { type: 'cta', duration: 2, motion: 'still', title: 'Mándame mensaje', subtitle: '', bullets: [], region_index: -1 }],
      listing: { marketplace_title: 'Plomero a domicilio', marketplace_description: 'Visita en $300. Escríbeme.', whatsapp_message: 'Plomero a domicilio, visita $300.' } }) };
  const p = simulados({ over: servicio, heard: () => servicio.guion.guion });
  const r3 = await runJob({ sellerText: 'Soy plomero a domicilio, la visita cuesta $300', workDir: path.join(dir, 'solo-logo'), negocio: { logoPath: await logoDePrueba('logo2.png') }, deps: p.deps });
  assert.equal(r3.template, 'presentador'); assert.equal(r3.entregable, true);
  assert.deepEqual(r3.video.marca, { nombre: false, logo: true });
  assert.equal(r3.publicacion.whatsapp, 'Plomero a domicilio, visita $300.', 'sin nombre, la publicación no cambia');
});

// ---------- Variantes de montaje (que no todos los anuncios con personaje se vean iguales) ----------
test('variantes: la elección es determinista, cubre todas y no depende del guion (un «Cambiar algo» no cambia de variante)', async () => {
  assert.deepEqual(VARIANTS, ['tarjeta', 'dividida', 'momento']);
  const vistas = new Set();
  for (let i = 0; i < 60; i++) { const v = pickVariant(`negocio ${i}|foto`); assert.equal(pickVariant(`negocio ${i}|foto`), v); assert.ok(VARIANTS.includes(v)); vistas.add(v); }
  assert.equal(vistas.size, VARIANTS.length, 'todas las variantes salen');
  const base = { negocio: { nombre: 'Velas  Luna' }, photoPath: foto, title: 'Velas de soya', script: GUION };
  const s1 = await variantSeed(base);
  assert.equal(await variantSeed({ ...base, script: 'Otro guion distinto.', title: 'Otro título', negocio: { nombre: ' velas luna ' } }), s1, 'mismo negocio y misma foto: misma semilla aunque cambien guion y título');
  const copia = path.join(dir, 'foto-copia.jpg');
  await copyFile(foto, copia);
  assert.equal(await variantSeed({ ...base, photoPath: copia }), s1, 'la foto cuenta por su contenido, no por su ruta');
  assert.notEqual(await variantSeed({ ...base, negocio: { nombre: 'Horno Nube' } }), s1);
  assert.equal(await variantSeed({ title: 'Plomero a domicilio', script: 'a' }), await variantSeed({ title: 'Plomero a  domicilio', script: 'b' }), 'sin negocio ni foto manda el título');
  assert.ok(await variantSeed({ script: GUION }), 'y sin título, el guion');
});

test('variantes: cada una se arma con y sin foto, precio y marca; sin precio no hay pastilla, sin marca no hay marca y la marca no va siempre en la esquina', async () => {
  const largo = path.join(dir, 'clip6.mp4');
  const r0 = spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x667788:s=360x640:r=24:d=6', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', largo]);
  assert.equal(r0.status, 0, String(r0.stderr));
  const logo = await logoDePrueba('logo-var.png');
  const titulo = 'Velas de soya hechas a mano con aromas de temporada y envoltura de regalo para toda ocasión especial del año';
  const casos = {
    completo: { photoPath: foto, price: '$500 las 3 piezas', negocio: { nombre: 'Velas Luna', logoPath: logo }, title: 'Velas de soya' },
    pelon: { photoPath: foto, price: '', negocio: null, title: 'Velas de soya' },
    servicio: { photoPath: null, price: '$500', negocio: { nombre: 'Un nombre de negocio larguísimo que no cabe en ningún renglón del video' }, title: titulo },
  };
  const esta = (w, f) => exists(path.join(w, f));
  for (const v of VARIANTS) {
    for (const [nombre, c] of Object.entries(casos)) { // de uno en uno: un solo FFmpeg a la vez
      const w = path.join(dir, `var-${v}-${nombre}`), id = `${v}/${nombre}`;
      const r = await renderUgc({ clipPath: largo, script: GUION, call: 'Manda mensaje', sub: 'Pedidos con anticipación', accent: '#C89B3C', faceTop: 0.3, variant: v, workDir: w, outPath: path.join(w, 'video.mp4'), ...c });
      assert.equal(r.variant, v, id);
      assert.ok(await exists(r.path) && await exists(r.poster), id);
      assert.equal(r.width, 1080); assert.equal(r.height, 1920);
      assert.ok(r.duration > 8, id);
      assert.equal(r.subtitles.map((x) => x.text).join(' '), GUION, `${id}: los subtítulos son el guion, palabra por palabra`);
      assert.ok(await esta(w, 'u_ia.png'), `${id}: etiqueta «Personaje creado con IA»`);
      assert.equal(await esta(w, 'u_precio.png'), !!c.price && (!!c.photoPath || v !== 'tarjeta'), `${id}: precio durante el clip solo si hay precio (en «tarjeta» sin foto va solo en el cierre)`);
      assert.equal(!!r.card, !!c.photoPath, `${id}: la foto real sale durante el clip solo si hay foto`);
      assert.equal(await esta(w, 'u_c_foto.png') || (v === 'dividida' && !!c.photoPath), !!c.photoPath, `${id}: foto en el cierre`);
      if (r.card) assert.ok(r.card.y + 36 >= 124 && r.card.x >= 0 && r.card.x + r.card.w <= 1080 && r.card.y + r.card.h <= 1920, `${id}: la foto queda dentro de la pantalla y debajo de la etiqueta de IA (la tarjeta trae 36 px de margen transparente para la sombra)`);
      assert.equal(await esta(w, 'u_c_marca.png'), !!c.negocio, `${id}: la marca sale en el cierre si la hay`);
      assert.equal(await esta(w, 'u_marca.png'), !!c.negocio && v === 'tarjeta', `${id}: marca fija en la esquina solo en «tarjeta»`);
      assert.equal(await esta(w, 'u_firma.png'), !!c.negocio && v === 'momento', `${id}: firma al inicio solo en «momento»`);
      assert.equal(r.marcaEn ?? null, c.negocio ? { tarjeta: 'esquina y cierre', dividida: 'cierre', momento: 'firma al inicio y cierre' }[v] : null, id);
      assert.equal(r.marca?.logo ?? false, !!c.negocio?.logoPath, id);
    }
  }
  // Sin `variant` (y sin la variable de entorno) se elige sola con la semilla del trabajo, y un re-render con otro guion la conserva.
  delete process.env.PEV_UGC_VARIANT;
  try {
    const c = casos.completo, esperada = pickVariant(await variantSeed({ negocio: c.negocio, photoPath: c.photoPath }));
    let w = path.join(dir, 'var-auto');
    assert.equal((await renderUgc({ clipPath: clip, script: GUION, accent: '#C89B3C', workDir: w, outPath: path.join(w, 'video.mp4'), ...c })).variant, esperada);
    w = path.join(dir, 'var-inventada');
    assert.equal((await renderUgc({ clipPath: clip, script: 'Mira estas velas. Cuestan 500 pesos. Manda mensaje.', variant: 'no-existe', workDir: w, outPath: path.join(w, 'video.mp4'), ...c })).variant, esperada, 'otro guion no cambia la variante, y una variante desconocida no rompe: se elige sola');
  } finally { process.env.PEV_UGC_VARIANT = 'tarjeta'; }
});

test('el clip se pide SOLO con voz: sin música, efectos ni ambiente, en el prompt y en el negativo', async () => {
  const prompts = [clipPrompt(GUION), holdClipPrompt(GUION, false), holdClipPrompt(GUION, true), holdRefPrompt('A woman.', 'a kitchen', GUION, false)];
  for (const p of prompts) {
    for (const frase of ['only the voice', 'No background music', 'no soundtrack', 'no sound effects', 'no ambient noise', 'quiet room tone only']) assert.ok(p.includes(frase), `falta «${frase}»`);
    assert.ok(p.includes(`"${GUION}"`), 'el guion sigue completo y entre comillas');
  }
  for (const n of [CLIP_NEGATIVE, HOLD_NEGATIVE]) for (const frase of ['background music', 'soundtrack', 'sound effects', 'ambient noise']) assert.ok(n.includes(frase), `el negativo no trae «${frase}»`);
  // Y eso es lo que de verdad se le manda al modelo de video (prompt y negativePrompt).
  const enviados = [];
  const { deps } = simulados({ animate: async (a) => { enviados.push(a); await copyFile(clip, a.outPath); return { ms: 1, model: 'simulado' }; } });
  await runJob({ sellerText: TEXTO, imagePath: foto, workDir: path.join(dir, 'solo-voz'), deps });
  assert.ok(enviados.length >= 1);
  for (const a of enviados) { assert.equal(a.audio, true); assert.match(a.prompt, /No background music, no soundtrack/); assert.match(a.negative, /background music/); }
});
