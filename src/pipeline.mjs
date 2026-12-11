// Flujo completo: foto + lo que dijo el vendedor (texto o audio) → plan → MP4 + texto.
// Cada etapa es un agente con un rol y deja una línea en la bitácora: qué hizo y por qué.
//   oído → analista → director → verificador de hechos → escenógrafo → render → verificador de fidelidad
import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { analyze, plan as makePlan, checkFacts } from './agent.mjs';
import { cutout } from './cutout.mjs';
import { render } from './render.mjs';
import { checkCutout, checkFrame } from './fidelity.mjs';
import { transcribe } from './transcribe.mjs';
import { animate } from './veo.mjs';

export const AGENTES = {
  oido: 'Oído: convierte el audio del vendedor en texto, tal como lo dijo',
  analista: 'Analista: mira la foto y separa lo que SE VE de lo que el vendedor DIJO',
  director: 'Director: decide el video (orden, encuadres, lugar, textos) y lo explica',
  escenografo: 'Escenógrafo: genera el lugar vacío donde se verá el artículo (nunca toca el artículo)',
  hechos: 'Verificador de hechos: rechaza cualquier cifra que el vendedor no confirmó',
  render: 'Render: arma el video con los píxeles reales del artículo',
  fidelidad: 'Verificador de fidelidad: mide que el artículo del video sea el de la foto',
};
const nota = (state, agente, hizo, porque, extra = {}) => state.bitacora.push({ agente, rol: AGENTES[agente], hizo, porque, ...extra });

// Paso 1: escuchar (si hay audio), ver la foto y entender lo dicho. Sin preguntas: lo que falta se sugiere.
export async function start({ imagePath, sellerText, audioPath, workDir, log = () => {} }) {
  await mkdir(workDir, { recursive: true });
  const state = { imagePath, sellerText, workDir, trace: [], bitacora: [] };
  if (audioPath) {
    log('Escuchando tu audio…');
    const t = await transcribe(audioPath);
    state.sellerText = sellerText = t.text;
    state.trace.push({ label: 'oído', ms: t.ms, model: t.model, usage: t.usage });
    nota(state, 'oido', `Transcribí el audio: «${t.text.slice(0, 140)}${t.text.length > 140 ? '…' : ''}»`, 'El vendedor habla; no tiene que escribir ni saber pedirle cosas a una IA.', { ms: t.ms });
  }
  log('Viendo tu foto…');
  const [a, cut] = await Promise.all([
    analyze({ imagePath, sellerText }),
    cutout(imagePath, path.join(workDir, 'cutout.png'), { maxSide: 3200 }),
  ]);
  Object.assign(state, { analysis: a.data, cutout: cut });
  state.trace.push({ ...a.meta, label: 'analista' }, { label: 'recorte', ms: cut.ms, method: cut.method, cost_usd: 0 });
  const d = a.data;
  nota(state, 'analista', `Vi: ${d.item_name_guess}. El vendedor dijo ${d.seller_facts.length} hechos${d.seller_wishes?.length ? ` y pidió: ${d.seller_wishes.join('; ')}` : ''}.${d.tips?.length ? ` Sugerí: ${d.tips.map((t) => t.tip).join('; ')}.` : ''}`,
    'Solo lo que el vendedor dijo cuenta como dato de venta; lo que solo se ve sirve para encuadrar.', { ms: a.meta.ms });
  // Primera revisión de fidelidad: ¿el recorte del artículo salió completo?
  state.cutout_check = checkCutout(cut);
  nota(state, 'fidelidad', state.cutout_check.ok ? `El artículo cabe entero en la foto (ocupa ${Math.round(cut.coverage * 100)}% y no toca los bordes). Todavía no reviso si el contorno del recorte quedó parejo.` : `Recorte con problema: ${state.cutout_check.problems.join('; ')}.`,
    'Los píxeles del artículo se copian de la foto; si la foto lo corta, el video también.', { ok: state.cutout_check.ok });
  if (!state.cutout_check.ok) state.analysis.tips = [...(state.analysis.tips || []), { tip: 'Toma la foto con el artículo completo y un poco de espacio alrededor', why: 'Así el video lo puede mostrar entero.' }].slice(0, 3);
  await writeFile(path.join(workDir, 'analysis.json'), JSON.stringify(state, null, 2));
  return state;
}

// Paso 2: dirigir, verificar, renderizar y volver a verificar. Al final el vendedor solo aprueba o pide un cambio.
export async function finish(state, { log = () => {}, planOverride, reusePlate = false } = {}) {
  state.bitacora ||= [];
  const facts = [...state.analysis.seller_facts];
  log('Decidiendo cómo presentarlo…');
  let p = planOverride ? { data: planOverride, meta: { label: 'director (plan reusado)', ms: 0 } } : await makePlan({ sellerText: state.sellerText, analysis: state.analysis, facts });
  let problems = checkFacts(p.data, facts);
  state.trace.push({ ...p.meta, label: p.meta.label === 'plan' ? 'director' : p.meta.label });
  let rechazos = 0;
  if (problems.length && !planOverride) {
    rechazos = problems.length;
    log('  cifras no confirmadas: ' + problems.map((x) => x.number).join(', '));
    nota(state, 'hechos', `Rechacé el plan: usaba cifras que el vendedor no dio (${problems.map((x) => x.number).join(', ')}). Se lo regresé al director.`, 'Un dato inventado en un anuncio es un reclamo seguro.', { ok: false });
    log('Revisando que no haya datos inventados…');
    p = await makePlan({ sellerText: state.sellerText, analysis: state.analysis, facts: [...facts, `(NOTA INTERNA: no uses estas cifras, no fueron confirmadas: ${problems.map((x) => x.number).join(', ')})`] });
    problems = checkFacts(p.data, facts);
    state.trace.push({ ...p.meta, label: 'director (2.º intento)' });
  }
  nota(state, 'director', `${p.data.scenes.length} escenas (${p.data.scenes.map((s) => s.type).join(' → ')})${p.data.scene ? `; lugar: ${p.data.scene.setting}` : ''}.`, p.data.decisions.join(' '), { ms: p.meta.ms });
  nota(state, 'hechos', problems.length ? `Quedaron cifras sin confirmar: ${problems.map((x) => x.number).join(', ')}.` : `Todas las cifras del video y de la publicación están en lo que dijo el vendedor${rechazos ? ' (después de 1 corrección)' : ''}.`,
    'Regla: ningún número sale si el vendedor no lo dijo.', { ok: problems.length === 0 });

  // El precio que dio el vendedor nunca debe faltar en la publicación (una vez el director lo omitió).
  const precio = (p.data.price_label || '').match(/\d[\d,.]*/)?.[0];
  if (precio && !p.data.listing.marketplace_description.includes(precio.replace(/[.,]$/, ''))) {
    p.data.listing.marketplace_description = p.data.listing.marketplace_description.trim() + ` Precio: ${p.data.price_label}.`;
    nota(state, 'hechos', `A la descripción le faltaba el precio; lo agregué (${p.data.price_label}).`, 'Una publicación sin precio recibe preguntas en vez de compradores.');
  }

  // Escenógrafo: el lugar que eligió el director, generado VACÍO. El artículo real se coloca encima en el render.
  // Si falla o está apagado (PEV_SCENE=off), se usa el fondo liso.
  let plate;
  const sc = p.data.scene;
  if (sc?.veo_prompt && process.env.PEV_SCENE !== 'off') {
    const platePath = path.join(state.workDir, 'lugar.mp4');
    const cached = reusePlate && (await access(platePath).then(() => true, () => false));
    try {
      log('Preparando el lugar…');
      const v = cached ? { ms: 0 } : await animate({ tier: process.env.PEV_SCENE_TIER || 'lite', seconds: 4, outPath: platePath,
        prompt: `${sc.veo_prompt} Locked-off static camera, no camera movement. The center of the surface is completely empty: no objects, no products, no text, no people, no hands.`,
        negative: 'objects on the surface, any product or item, text, letters, watermark, people, hands, camera movement, zoom' });
      plate = platePath;
      state.trace.push({ label: 'escenógrafo', ms: v.ms, method: cached ? 'lugar reusado' : 'Veo (solo fondo)' });
      nota(state, 'escenografo', `Preparé el lugar: ${sc.setting}${cached ? ' (reusado)' : ''}.`, 'El modelo de video solo hace el escenario vacío. El artículo no pasa por él, así que no lo puede cambiar.', { ms: v.ms });
    } catch (e) {
      state.trace.push({ label: 'escenógrafo', ms: 0, method: 'falló: fondo liso' });
      nota(state, 'escenografo', 'No pude preparar el lugar; usé el fondo liso de respaldo.', `Motivo: ${e.message.slice(0, 120)}`, { ok: false });
    }
  }

  log('Armando tu video…');
  const video = await render({ plan: p.data, analysis: state.analysis, cutoutInfo: state.cutout, workDir: path.join(state.workDir, 'render'), outPath: path.join(state.workDir, 'video.mp4'), plate });
  state.trace.push({ label: 'render', ms: video.ms, method: 'sharp + ffmpeg', cost_usd: 0 });
  nota(state, 'render', `Video de ${video.duration.toFixed(1)} s, ${video.width}×${video.height}.`, 'El artículo no se redibuja: se recorta de la foto y se mueve la cámara, no el objeto.', { ms: video.ms });

  // Segunda revisión de fidelidad: medir el artículo en el video terminado contra la foto.
  log('Midiendo que tu artículo se vea igual que en la foto…');
  const last = p.data.scenes.length - 1;
  const at = p.data.scenes.slice(0, last).reduce((a, s) => a + s.duration, 0) + p.data.scenes[last].duration * 0.6;
  let fidelity;
  try { fidelity = await checkFrame({ videoPath: video.path, at, refRatio: state.cutout.bbox.h / state.cutout.bbox.w, workDir: path.join(state.workDir, 'render') }); }
  catch (e) { fidelity = { ok: false, error: e.message.slice(0, 200) }; }
  state.trace.push({ label: 'fidelidad', ms: fidelity.ms || 0, method: 'recorte del cuadro + proporción', cost_usd: 0 });
  nota(state, 'fidelidad', fidelity.error ? `No pude medir: ${fidelity.error}` : `Proporción del artículo: foto ${fidelity.ref_ratio} → video ${fidelity.video_ratio} (${fidelity.change_pct > 0 ? '+' : ''}${fidelity.change_pct}%). ${fidelity.ok ? 'Es el mismo artículo.' : 'CAMBIÓ: este video no se entrega así.'}`,
    `Medición, no opinión: tolerancia ±${fidelity.tolerance_pct ?? 8}%. Un modelo de video ya nos alargó un vaso 22% y el juez visual no lo vio.`, { ok: fidelity.ok, ms: fidelity.ms });

  // Los verificadores mandan: si quedaron cifras sin confirmar o el artículo cambió, el video NO se entrega.
  const entregable = problems.length === 0 && fidelity.ok === true;
  if (!entregable) nota(state, fidelity.ok ? 'hechos' : 'fidelidad', 'Detuve la entrega: el video no pasó la revisión.', 'Es mejor no entregar que entregar un anuncio con un dato o un artículo que no es el del vendedor.', { ok: false });
  // Sugerencias al entregar. Solo con fuente: nada de porcentajes inventados.
  const sugerencias = [
    ...(state.analysis.tips || []),
    { tip: 'Ponle música al subirlo (Reels, TikTok y los estados de WhatsApp te dejan elegir una canción gratis ahí mismo)',
      why: 'Según un estudio exploratorio publicado por Meta, los anuncios con voz y música juntas tienen 2.1 veces más probabilidad de estar entre los que más ganas de comprar provocan.',
      source: 'https://www.facebook.com/business/news/reels-creative-strategies' },
  ];
  const result = { entregable, sugerencias, facts, plan: p.data, fact_check: { ok: problems.length === 0, problems }, cutout_check: state.cutout_check, fidelity, video, trace: state.trace, bitacora: state.bitacora };
  await writeFile(path.join(state.workDir, 'result.json'), JSON.stringify(result, null, 2));
  await writeFile(path.join(state.workDir, 'bitacora.md'), '# Bitácora de los agentes\n\n' + state.bitacora.map((b, i) => `${i + 1}. **${b.rol.split(':')[0]}**${b.ok === false ? ' ⚠️' : ''} — ${b.hizo}\n   _Por qué:_ ${b.porque}`).join('\n') + '\n');
  await writeFile(path.join(state.workDir, 'publicacion.txt'), `${p.data.listing.marketplace_title}\n\n${p.data.listing.marketplace_description}\n\n— WhatsApp —\n${p.data.listing.whatsapp_message}\n\n— Para que rinda más —\n${sugerencias.map((t) => `• ${t.tip}. ${t.why}`).join('\n')}\n`);
  return result;
}
