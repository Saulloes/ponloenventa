// Flujo completo: foto + lo que dijo el vendedor (texto o audio) → plan → MP4 + texto.
// Cada etapa es un agente con un rol y deja una línea en la bitácora: qué hizo y por qué.
//   oído → analista → director → verificador de hechos → fotógrafo de estudio ⇄ verificador «mismo artículo»
//        → camarógrafo (Veo anima la foto de estudio) ⇄ verificador → render
// Respaldo (PEV_STUDIO=off, o si la foto de estudio no pasa dos veces): revisión del recorte → escenógrafo → recorte + composición → medición.
// Tercer camino (si el recorte no sirve o el respaldo no pasa la medición): la foto ORIGINAL a cuadro completo + rótulos. Siempre fiel.
import { mkdir, writeFile, readFile, access, unlink } from 'node:fs/promises';
import path from 'node:path';
import { analyze, plan as plan0, addPostLine, checkFacts, secondPrices, factsWithChanges, checkClaims, stripClaims, unstatedTerms, checkUnstated, cutTerm, BRAND_TIP } from './agent.mjs';
import { askJSON } from './llm.mjs';
import { cutout } from './cutout.mjs';
import { render, renderStudio, renderOriginal } from './render.mjs';
import { checkCutout, checkFrame, checkSameItem, sameItemSummary, reviewCutout, SILHOUETTE } from './fidelity.mjs';
import { makeStudio } from './studio.mjs';
import { llmCost, veoCost } from './costs.mjs';
import { runProc, checkAbort, isAbort } from './cancel.mjs';
import ffmpegPath from 'ffmpeg-static';
import { transcribe } from './transcribe.mjs';
import { dichoConNegocio, nombresDe, tieneNombre, logoPathOf } from './negocio.mjs';
import { animate } from './veo.mjs';

export const AGENTES = {
  oido: 'Oído: convierte el audio del vendedor en texto, tal como lo dijo',
  analista: 'Analista: mira tu foto, lee lo que escribiste y aparta los datos que nos diste de lo que solo se ve',
  director: 'Director: decide el video (orden, encuadres, lugar, textos) y lo explica',
  estudio: 'Fotógrafo de estudio: rehace la foto casera como foto de anuncio, con el mismo artículo en el lugar que eligió el director',
  camarografo: 'Camarógrafo: anima la foto de estudio con un movimiento lento de cámara (el artículo no se mueve)',
  escenografo: 'Escenógrafo (respaldo): genera el lugar vacío donde se coloca el recorte del artículo (nunca toca el artículo)',
  hechos: 'Verificador de hechos: rechaza cualquier cifra, cualquier afirmación de estado o calidad y cualquier marca, modelo o especificación que el vendedor no dijo',
  render: 'Render: arma el video (imagen verificada + rótulos) con herramientas deterministas',
  negocio: 'Identidad del negocio: pone el nombre y el logo que dio el vendedor, tal cual',
  fidelidad: 'Verificador de fidelidad: compara contra tu foto original, con medición y con revisión de detalles, que sea el mismo artículo',
  // Plantillas con personaje (src/presenter.mjs): `ugc` (con foto) y `presentador` (sin foto).
  guionista: 'Guionista: escribe lo que dice el personaje (unos 8 segundos), solo con lo que el vendedor confirmó y sin hacerse pasar por él',
  casting: 'Casting: crea la imagen de la persona que presenta el anuncio; no existe, la hacemos con IA, y no sostiene ni muestra tu artículo',
  actor: 'Actuación: graba a esa persona diciendo el guion, con un modelo de video',
  escucha: 'Revisor del clip: transcribe lo que de verdad se dijo y mira los cuadros; si una cifra cambió o apareció algo que no debe, el clip no se usa',
};
export const MUSIC_TIP = { tip: 'Ponle música al subirlo a tus redes (Reels y TikTok te dejan elegir una canción gratis ahí mismo)',
  why: 'Según un estudio exploratorio publicado por Meta, los anuncios con voz y música juntas tienen 2.1 veces más probabilidad de estar entre los que más ganas de comprar provocan.',
  source: 'https://www.facebook.com/business/news/reels-creative-strategies' };
export const nota = (state, agente, hizo, porque, extra = {}) => { const n = { agente, rol: AGENTES[agente], hizo, porque, ...extra }; state.bitacora.push(n); state.onNote?.(n); };

// Paso 1: escuchar (si hay audio), ver la foto y entender lo dicho. Sin preguntas: lo que falta se sugiere.
// `analyzer` y `cutter` se pueden sustituir en pruebas (misma firma que analyze y cutout).
// `negocio`: { nombre, logo } ya preparado (src/negocio.mjs → prepareNegocio); se guarda con el análisis para que «Cambiar algo» lo conserve.
export async function start({ imagePath, sellerText, audioPath, workDir, log = () => {}, onNote, analyzer = analyze, cutter = cutout, negocio = null }) {
  await mkdir(workDir, { recursive: true });
  const state = { imagePath, sellerText, workDir, trace: [], bitacora: [], onNote, ...(negocio ? { negocio } : {}) };
  if (audioPath) {
    log('Escuchando tu audio…');
    const t = await transcribe(audioPath);
    state.sellerText = sellerText = t.text;
    state.trace.push({ label: 'oído', ms: t.ms, model: t.model, usage: t.usage, cost_usd: llmCost(t) });
    nota(state, 'oido', `Transcribí el audio: «${t.text.slice(0, 140)}${t.text.length > 140 ? '…' : ''}»`, 'El vendedor habla; no tiene que escribir ni saber pedirle cosas a una IA.', { ms: t.ms });
  }
  log('Viendo tu foto…');
  // Si el recorte falla o sale vacío, el anuncio NO se aborta: sin recorte se usa la foto original a cuadro completo.
  let cutError = null;
  const [a, cut] = await Promise.all([
    analyzer({ imagePath, sellerText: dichoConNegocio(sellerText, negocio) }),
    cutter(imagePath, path.join(workDir, 'cutout.png'), { maxSide: 3200 }).catch((e) => { if (isAbort(e)) throw e; cutError = e; return null; }),
  ]);
  Object.assign(state, { analysis: a.data, cutout: cut });
  state.trace.push({ ...a.meta, label: 'analista', cost_usd: llmCost(a.meta) }, { label: 'recorte', ms: cut?.ms || 0, method: cut ? cut.method : 'falló: se usará la foto original', cost_usd: 0 });
  const d = a.data;
  nota(state, 'analista', `Vi: ${d.item_name_guess}. El vendedor dijo ${d.seller_facts.length} hechos${d.seller_wishes?.length ? ` y pidió: ${d.seller_wishes.join('; ')}` : ''}.${d.tips?.length ? ` Sugerí: ${d.tips.map((t) => t.tip).join('; ')}.` : ''}`,
    'Solo lo que el vendedor dijo cuenta como dato de venta; lo que solo se ve sirve para encuadrar.', { ms: a.meta.ms });
  notaNegocio(state);
  // Primera revisión de fidelidad: ¿el recorte del artículo salió completo?
  if (!cut) {
    state.cutout_check = { ok: false, sin_recorte: true, problems: ['no pude separar el artículo del fondo'] };
    nota(state, 'fidelidad', 'No pude recortar el artículo de la foto: el video se hará con la foto original a cuadro completo.', `Motivo: ${String(cutError?.message || cutError).slice(0, 140)}`, { ok: false });
  } else {
    state.cutout_check = checkCutout(cut);
    nota(state, 'fidelidad', state.cutout_check.ok ? `El artículo cabe entero en la foto (ocupa ${Math.round(cut.coverage * 100)}% y no toca los bordes). Todavía no reviso si el contorno del recorte quedó parejo.` : `Recorte con problema: ${state.cutout_check.problems.join('; ')}.`,
      'Los píxeles del artículo se copian de la foto; si la foto lo corta, el video también.', { ok: state.cutout_check.ok });
  }
  if (!state.cutout_check.ok) state.analysis.tips = [...(state.analysis.tips || []), { tip: 'Toma la foto con el artículo completo y un poco de espacio alrededor', why: 'Así el video lo puede mostrar entero.' }].slice(0, 3);
  await writeFile(path.join(workDir, 'analysis.json'), JSON.stringify(state, null, 2));
  return state;
}

// Deja dicho en la bitácora qué se hará con la identidad del negocio (y si el logo no se pudo usar).
export function notaNegocio(state) {
  const n = state.negocio;
  if (!n) return;
  if (n.nombre || n.logo) nota(state, 'negocio', `El anuncio dice quién vende: ${n.nombre ? `«${n.nombre}»` : 'el logo del negocio'}${n.nombre && n.logo ? ', con su logo' : ''}.`, 'El nombre lo escribió el vendedor: cuenta como dato suyo. El logo se usa tal cual lo subió, solo reducido: ningún modelo lo redibuja.');
  for (const t of n.notas || []) nota(state, 'negocio', t, 'Un logo que no se puede abrir no detiene el video.', { ok: false });
}
// La publicación siempre nombra al negocio si el vendedor dio el nombre (sin modelo: se añade tal cual si el director lo omitió).
export function conNegocio(listing, negocio) {
  const n = negocio?.nombre;
  if (!n) return listing;
  const out = { ...listing };
  if (!tieneNombre(out.marketplace_description, n) && !tieneNombre(out.marketplace_title, n)) out.marketplace_description = addPostLine(out.marketplace_description, n, { sep: '\n\n', paragraph: true });
  if (String(out.whatsapp_message || '').trim() && !tieneNombre(out.whatsapp_message, n)) out.whatsapp_message = `${String(out.whatsapp_message || '').trim()}\n— ${n}`.trim();
  return out;
}
// Marca del negocio para los render: { nombre, logoPath } o undefined.
export const marcaDe = (state) => (state.negocio?.nombre || state.negocio?.logo ? { nombre: state.negocio.nombre || '', logoPath: logoPathOf(state.negocio, state.workDir) } : undefined);

// Paso 2: dirigir, verificar, renderizar y volver a verificar. Al final el vendedor solo aprueba o pide un cambio.
// `directed`: resultado de direct() ya calculado (lo usa src/presenter.mjs cuando el camino con personaje cae al respaldo): no se repite.
export async function finish(state, { log = () => {}, planOverride, reusePlate = false, ask, directed } = {}) {
  checkAbort();
  const { p, problems, claims, facts, omitidos } = directed || await direct(state, { log, planOverride, ask });
  // Si los hechos ya impiden entregar, no se gasta en imagen, Veo ni FFmpeg: el rechazo es un resultado válido, sin MP4.
  if (problems.length || !claims.ok) {
    nota(state, 'hechos', 'Detuve la entrega antes de hacer el video: los textos no pasaron la revisión.', 'Es mejor no entregar que entregar un anuncio con un dato que el vendedor no dijo. No se generó imagen ni video.', { ok: false });
    // Lo que hubiera de una versión anterior en la carpeta de trabajo ya no corresponde a este plan.
    for (const f of ['video.mp4', 'video.jpg', 'publicacion.txt']) await unlink(path.join(state.workDir, f)).catch(() => {});
    const result = { entregable: false, rechazo: 'hechos', ...(state.negocio ? { negocio: state.negocio } : {}), sugerencias: state.analysis.tips || [], facts, plan: p.data, fact_check: { ok: false, problems, claims }, cutout_check: state.cutout_check,
      fidelity: { ok: null, omitida: true }, video: null, trace: state.trace, bitacora: state.bitacora };
    await writeFile(path.join(state.workDir, 'result.json'), JSON.stringify(result, null, 2));
    return result;
  }
  // Camino principal: foto de estudio verificada. Si está apagado (PEV_STUDIO=off) o no pasa la revisión, respaldo.
  let out = null;
  // Sin recorte no hay con qué medir una foto de estudio ni qué componer: directo a la foto original (siempre fiel).
  if (!state.cutout) out = await originalPath(state, p, { log, motivo: 'no pude recortar el artículo de la foto' });
  else if (process.env.PEV_STUDIO === 'off') nota(state, 'estudio', 'Foto de estudio apagada: uso el respaldo (recorte de la foto real sobre el lugar).', 'PEV_STUDIO=off.');
  else {
    try { out = await studioPath(state, p, { log, reuse: reusePlate }); }
    catch (e) { if (isAbort(e)) throw e; nota(state, 'estudio', 'El camino de foto de estudio falló; uso el respaldo.', `Motivo: ${e.message.slice(0, 160)}`, { ok: false }); }
  }
  const respaldo = !out || !state.cutout;
  if (!out) out = await legacyPath(state, p, { log, reusePlate });
  const { video, fidelity } = out;
  fidelity.respaldo = respaldo;
  // Marca del negocio (si el vendedor la dio): se estampa al final, cuando el artículo ya se midió, en una esquina que no lo toca.
  const marca = marcaDe(state);
  if (marca && video?.path) {
    const { stampBrand } = await import('./ugc-render.mjs');
    if (await stampBrand(video.path, marca, path.join(state.workDir, 'render'))) { video.marca = { nombre: !!marca.nombre, logo: !!marca.logoPath }; nota(state, 'render', 'Puse la marca del negocio en una esquina del video.', 'El anuncio dice quién vende. El logo es el archivo del vendedor, solo reducido.'); }
  }

  // Los verificadores mandan: si quedaron cifras sin confirmar o el artículo cambió, el video NO se entrega.
  const entregable = problems.length === 0 && claims.ok && fidelity.ok === true;
  if (!entregable) nota(state, fidelity.ok ? 'hechos' : 'fidelidad', 'Detuve la entrega: el video no pasó la revisión.', 'Es mejor no entregar que entregar un anuncio con un dato o un artículo que no es el del vendedor.', { ok: false });
  // Sugerencias al entregar. Solo con fuente: nada de porcentajes inventados.
  const sugerencias = [
    ...(state.analysis.tips || []),
    ...(omitidos ? [BRAND_TIP] : []), // lo omitido se sugiere, sin nombrar la marca supuesta
    MUSIC_TIP,
  ];
  const result = { entregable, ...(state.negocio ? { negocio: state.negocio } : {}), sugerencias, facts, plan: p.data, fact_check: { ok: problems.length === 0 && claims.ok, problems, claims }, cutout_check: state.cutout_check, fidelity, video, trace: state.trace, bitacora: state.bitacora };
  await writeFile(path.join(state.workDir, 'result.json'), JSON.stringify(result, null, 2));
  await writeFile(path.join(state.workDir, 'bitacora.md'), '# Bitácora de los agentes\n\n' + state.bitacora.map((b, i) => `${i + 1}. **${b.rol.split(':')[0]}**${b.ok === false ? ' ⚠️' : ''} — ${b.hizo}\n   _Por qué:_ ${b.porque}`).join('\n') + '\n');
  await writeFile(path.join(state.workDir, 'publicacion.txt'), `${p.data.listing.marketplace_title}\n\n${p.data.listing.marketplace_description}${p.data.listing.whatsapp_message ? `\n\n— WhatsApp —\n${p.data.listing.whatsapp_message}` : ''}\n\n— Para que rinda más —\n${sugerencias.map((t) => `• ${t.tip}. ${t.why}`).join('\n')}\n`);
  return result;
}


// Director + verificadores de texto (cifras, afirmaciones, marca/modelo/especificación). Solo llamadas de texto: no genera imágenes
// ni video. Devuelve el plan ya corregido y lo que encontró cada verificador. Lo usa finish() y el lote de solo texto.
export async function direct(state, { log = () => {}, planOverride, ask = askJSON } = {}) {
  state.bitacora ||= []; state.trace ||= [];
  // Hechos = lo que dijo en el encargo + TODOS los cambios que ha pedido después (acumulados, no solo el último).
  const { facts, bannedPrices, price: precioVigente } = factsWithChanges(state.analysis.seller_facts, state.changes || [], state.negocio);
  const dicho = dichoConNegocio(state.sellerText, state.negocio); // para el director y los revisores, el nombre del negocio es algo que el vendedor dijo
  const makePlan = (a) => plan0({ ...a, ask });
  log('Decidiendo cómo presentarlo…');
  // Marca, modelo o especificación que el analista vio en la foto y el vendedor NO dijo: términos vetados, sin modelo.
  const vetados = unstatedTerms(state.analysis, dicho);
  const omitidos = vetados.some((x) => x.kind === 'marca' || x.kind === 'modelo'); // solo entonces se sugiere «escríbeme la marca o el modelo»
  let p = planOverride ? { data: planOverride, meta: { label: 'director (plan reusado)', ms: 0 } } : await makePlan({ sellerText: dicho, analysis: state.analysis, facts });
  // Dos precios para lo mismo («400 o lo menos 350»): se publica el primero; el segundo queda vetado para el verificador.
  const banned = secondPrices(state.sellerText);
  const numOpts = { banned, bannedPrices, sellerText: state.sellerText, names: nombresDe(state.negocio) };
  let problems = checkFacts(p.data, facts, numOpts);
  if (precioVigente) nota(state, 'hechos', `El vendedor cambió el precio: ahora vale $${precioVigente}${bannedPrices.length ? ` y el anterior (${bannedPrices.map((n) => '$' + n).join(', ')}) ya no puede aparecer` : ''}.`, 'Los cambios que pidió el vendedor se acumulan: uno nuevo no borra los anteriores.');
  state.trace.push({ ...p.meta, label: p.meta.label === 'plan' ? 'director' : p.meta.label, cost_usd: planOverride ? 0 : llmCost(p.meta) });
  let rechazos = 0;
  if (problems.length && !planOverride) {
    rechazos = problems.length;
    log('  cifras no confirmadas: ' + problems.map((x) => x.number).join(', '));
    nota(state, 'hechos', `Rechacé el plan: usaba cifras que el vendedor no dio (${problems.map((x) => x.number).join(', ')}). Se lo regresé al director.`, 'Un dato inventado en un anuncio es un reclamo seguro.', { ok: false, ver: { veredicto: 'rechazado', revisa: 'director' } });
    log('Revisando que no haya datos inventados…');
    p = await makePlan({ sellerText: dicho, analysis: state.analysis, facts: [...facts, `(NOTA INTERNA: no uses estas cifras, no fueron confirmadas: ${problems.map((x) => x.number).join(', ')})`] });
    problems = checkFacts(p.data, facts, numOpts);
    state.trace.push({ ...p.meta, label: 'director (2.º intento)', cost_usd: llmCost(p.meta) });
  }
  nota(state, 'director', `${p.data.scenes.length} escenas (${p.data.scenes.map((s) => s.type).join(' → ')})${p.data.scene ? `; lugar: ${p.data.scene.setting}` : ''}.`, p.data.decisions.join(' '), { ms: p.meta.ms });
  nota(state, 'hechos', problems.length ? `Quedaron cifras sin confirmar: ${problems.map((x) => x.number).join(', ')}.` : `Todas las cifras del video y de la publicación están en lo que dijo el vendedor${rechazos ? ' (después de 1 corrección)' : ''}.`,
    'Regla: ningún número sale si el vendedor no lo dijo.', { ok: problems.length === 0 });
  if (banned.length) nota(state, 'hechos', `El vendedor dio dos precios; se publica el primero y el otro (${banned.join(', ')}) no aparece en ningún lado.`, 'Regla del producto: con dos precios se publica el primero; no se adivina ni se promedia.', { ok: !problems.some((x) => banned.includes(x.number.replace(/[.,]$/, '').replace(/,/g, ''))) });

  // Afirmaciones de estado o calidad («sin desgaste», «impecable») y compromisos («hago envíos»): solo si el vendedor lo dijo. Un reintento del director con la
  // lista; si insiste, las frases se quitan sin modelo; si alguna no se pudo quitar, el video no se entrega.
  const claims = { ok: true, checked: false, unsupported: [], removed: [], left: [] };
  if (process.env.PEV_CLAIMS !== 'off') {
    const review = async (label) => {
      const c = await checkClaims({ planData: p.data, facts, sellerText: dicho, ask });
      state.trace.push({ ...c.meta, label, cost_usd: llmCost(c.meta) });
      const found = c.data.unsupported.map((x) => ({ phrase: x.phrase, field: x.field, kind: x.kind === 'dato' ? 'dato' : 'estado' }));
      // Revisión sin modelo: los términos vetados que sigan en lo que ve el comprador se rechazan aunque el revisor no los marque.
      for (const u of checkUnstated(p.data, vetados)) if (!found.some((x) => x.phrase === u.phrase && x.field === u.field)) found.push(u);
      return found;
    };
    const lista = (u) => u.map((x) => `«${x.phrase}»`).join(', ');
    try {
      log('Revisando que no diga nada que no dijiste…');
      let uns = await review('verificador de afirmaciones');
      claims.checked = true; claims.first = uns;
      if (uns.length && !planOverride) {
        nota(state, 'hechos', `Rechacé el plan: afirmaba cosas que el vendedor no dijo (estado, calidad, marca, modelo, especificación, envíos o entrega): ${lista(uns)}. Se lo regresé al director.`, 'Que algo se vea en la foto no lo vuelve un hecho: si el comprador recibe otra cosa, el reclamo es para el vendedor.', { ok: false, ver: { veredicto: 'rechazado', revisa: 'director' } });
        const p2 = await makePlan({ sellerText: dicho, analysis: state.analysis, facts: [...facts, `(NOTA INTERNA: el revisor rechazó esto porque el vendedor NO lo dijo; no lo uses ni nada parecido sobre estado, calidad, marca, modelo, especificaciones, envíos, entrega, pago o garantía: ${lista(uns)})`] });
        state.trace.push({ ...p2.meta, label: 'director (corrección de afirmaciones)', cost_usd: llmCost(p2.meta) });
        const numbers2 = checkFacts(p2.data, facts, numOpts);
        if (numbers2.length <= problems.length) { p = p2; problems = numbers2; uns = await review('verificador de afirmaciones (2.º intento)'); } // si el nuevo plan trae cifras inventadas, se conserva el anterior y se limpian sus frases
      }
      if (uns.length) {
        const s = stripClaims(p.data, uns, { fallbackHeadline: state.analysis.item_name_guess || '' });
        p.data = s.plan; claims.removed = s.removed; claims.left = s.left;
        problems = checkFacts(p.data, facts, numOpts);
      }
      for (const u of checkUnstated(p.data, vetados)) if (!claims.left.includes(u.phrase)) claims.left.push(u.phrase); // no debería quedar ninguno: si queda, no se entrega
      claims.unsupported = uns; claims.ok = claims.left.length === 0;
      nota(state, 'hechos', !claims.first.length ? 'Ningún rótulo ni la publicación afirma un estado, una calidad, una marca, un modelo, una especificación ni un compromiso (envíos, entrega, pago) que el vendedor no haya dicho.'
        : !uns.length ? `Después de 1 corrección del director, ya no queda ninguna afirmación ni dato sin respaldo (antes: ${lista(claims.first)}).`
        : claims.ok ? `El director insistió; quité yo mismo las frases sin respaldo: ${claims.removed.map((x) => `«${x}»`).join(', ')}.`
        : `No pude quitar estas afirmaciones sin respaldo: ${claims.left.map((x) => `«${x}»`).join(', ')}. El video no se entrega así.`,
        'Regla: estado, calidad, marca, modelo y especificaciones solo se publican si el vendedor los dijo. Lo que solo se ve en la foto se describe de forma neutra.', { ok: claims.ok });
      if (omitidos) nota(state, 'hechos', 'En la foto se alcanza a ver una marca, un modelo o una especificación que el vendedor no dijo: no se publica y se le sugiere escribirla.', 'Una marca mal leída en una foto es un dato falso en el anuncio.', { ok: true });
    } catch (e) {
      if (isAbort(e)) throw e;
      claims.error = e.message.slice(0, 160); claims.ok = false; claims.left = [...new Set([...claims.left, ...checkUnstated(p.data, vetados).map((u) => u.phrase)])]; // sin revisión no se entrega: los verificadores mandan
      nota(state, 'hechos', 'No pude revisar las afirmaciones de estado o calidad (falló el revisor): el video no se entrega sin esa revisión.', `Motivo: ${claims.error}`, { ok: false });
    }
  }

  // Con el revisor apagado, la revisión sin modelo de marca/modelo sigue activa.
  if (!claims.checked && !claims.error) {
    const u = checkUnstated(p.data, vetados);
    if (u.length) { const s = stripClaims(p.data, u, { fallbackHeadline: state.analysis.item_name_guess || '' }); p.data = s.plan; claims.removed = s.removed; claims.left = checkUnstated(p.data, vetados).map((x) => x.phrase); claims.ok = !claims.left.length; problems = checkFacts(p.data, facts, numOpts); }
  }
  // Las explicaciones al vendedor tampoco nombran la marca supuesta.
  if (vetados.length) p.data.decisions = (p.data.decisions || []).map((d) => vetados.filter((x) => x.kind === 'marca' || x.kind === 'modelo').reduce((t, x) => cutTerm(t, x.value), d)).filter(Boolean);

  // El precio que dio el vendedor nunca debe faltar en la publicación (una vez el director lo omitió).
  const precio = (p.data.price_label || '').match(/\d[\d,.]*/)?.[0];
  if (precio && !problems.length && !p.data.listing.marketplace_description.includes(precio.replace(/[.,]$/, ''))) {
    p.data.listing.marketplace_description = addPostLine(p.data.listing.marketplace_description, `Precio: ${p.data.price_label}.`);
    nota(state, 'hechos', `A la descripción le faltaba el precio; lo agregué (${p.data.price_label}).`, 'Una publicación sin precio recibe preguntas en vez de compradores.');
  }
  p.data.listing = conNegocio(p.data.listing, state.negocio);
  // Revisión final, sin modelo, de TODOS los textos (incluido el rótulo del precio) tal como quedaron después de cada corrección.
  problems = checkFacts(p.data, facts, numOpts);
  for (const u of checkUnstated(p.data, vetados)) if (!claims.left.includes(u.phrase)) { claims.left.push(u.phrase); claims.ok = false; }
  return { p, problems, claims, facts, omitidos };
}

// RESPALDO: el camino anterior. Escenógrafo (lugar vacío con Veo) + recorte del artículo compuesto encima + medición.
// Los píxeles del artículo son los de la foto; se ve menos integrado, pero no depende de que un modelo lo respete.
async function legacyPath(state, p, { log, reusePlate }) {
  checkAbort();
  // Antes de usar el recorte: ¿trae solo el artículo, entero y a buen tamaño? Si no, no se usa.
  if (process.env.PEV_CUTOUT_REVIEW !== 'off') {
    log('Revisando el recorte de tu artículo…');
    const rc = await reviewCutout({ originalPath: state.imagePath, cutout: state.cutout, workDir: path.join(state.workDir, 'render') });
    state.cutout_review = rc;
    state.trace.push({ label: 'fidelidad: revisión del recorte', ms: rc.ms, model: rc.model, method: 'Gemini: recorte sobre gris junto a la foto original', cost_usd: rc.cost_usd });
    if (!rc.ok) {
      nota(state, 'fidelidad', `El recorte del artículo NO sirve (${rc.problems.join('; ').slice(0, 220)}): no lo uso.`, 'Un recorte con objetos vecinos, mutilado o diminuto da un anuncio malo aunque la proporción «pase».', { ok: false, ms: rc.ms });
      return originalPath(state, p, { log, motivo: 'el recorte no sirve' });
    }
    nota(state, 'fidelidad', `Revisé el recorte junto a la foto: trae solo el artículo (${rc.main_item}), entero y a buen tamaño.`, 'El respaldo pega el recorte sobre un lugar: primero hay que saber que el recorte es el artículo y nada más.', { ok: true, ms: rc.ms });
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
      const v = cached ? { ms: 0 } : await animate({ tier: process.env.PEV_SCENE_TIER || 'lite', seconds: 4, outPath: platePath, loc: VEO_LOC,
        prompt: `${sc.veo_prompt} Locked-off static camera, no camera movement. The center of the surface is completely empty: no objects, no products, no text, no people, no hands.`,
        negative: 'objects on the surface, any product or item, text, letters, watermark, people, hands, camera movement, zoom' });
      plate = platePath;
      state.trace.push({ label: 'escenógrafo', ms: v.ms, method: cached ? 'lugar reusado' : 'Veo (solo fondo)', model: v.model, cost_usd: cached ? 0 : veoCost({ tier: process.env.PEV_SCENE_TIER || 'lite', seconds: 4 }) });
      nota(state, 'escenografo', `Preparé el lugar: ${sc.setting}${cached ? ' (reusado)' : ''}.`, 'El modelo de video solo hace el escenario vacío. El artículo no pasa por él, así que no lo puede cambiar.', { ms: v.ms });
    } catch (e) {
      // Si Veo pudo haber aceptado la generación (inicio ambiguo, o cancelada/vencida con la operación viva), el costo se anota como posible.
      state.trace.push({ label: 'escenógrafo', ms: 0, method: 'falló: fondo liso', ...(e.cobro === 'posible' ? { cost_usd: veoCost({ tier: process.env.PEV_SCENE_TIER || 'lite', seconds: 4 }), cobro: 'posible', operation: e.operation } : {}) });
      if (isAbort(e)) throw e; // trabajo cancelado: no se sigue con el respaldo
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
  catch (e) { if (isAbort(e)) throw e; fidelity = { ok: false, error: e.message.slice(0, 200) }; }
  state.trace.push({ label: 'fidelidad', ms: fidelity.ms || 0, method: 'recorte del cuadro + proporción', cost_usd: 0 });
  nota(state, 'fidelidad', fidelity.error ? `No pude medir: ${fidelity.error}` : `Proporción del artículo: foto ${fidelity.ref_ratio} → video ${fidelity.video_ratio} (${fidelity.change_pct > 0 ? '+' : ''}${fidelity.change_pct}%). ${fidelity.ok ? 'Es el mismo artículo.' : 'CAMBIÓ: este video no se entrega así.'}`,
    `Medición, no opinión: tolerancia ±${fidelity.tolerance_pct ?? 8}%. Un modelo de video ya nos alargó un vaso 22% y el juez visual no lo vio.`, { ok: fidelity.ok, ms: fidelity.ms });

  if (fidelity.ok !== true) {
    nota(state, 'fidelidad', 'El video con el recorte no pasó la medición: lo descarto.', 'Antes aquí se detenía la entrega; ahora queda un camino que no puede cambiar el artículo.', { ok: false });
    return originalPath(state, p, { log, motivo: 'el video con el recorte no pasó la medición', descartado: fidelity });
  }
  return { video, fidelity: { ...fidelity, mode: 'recorte', cutout_review: state.cutout_review } };
}

// TERCER CAMINO: la foto ORIGINAL a cuadro completo con los rótulos encima. No recorta ni redibuja nada: siempre es fiel.
async function originalPath(state, p, { log, motivo, descartado }) {
  checkAbort();
  log('Armando tu video con tu foto tal cual…');
  const video = await renderOriginal({ plan: p.data, imagePath: state.imagePath, workDir: path.join(state.workDir, 'render'), outPath: path.join(state.workDir, 'video.mp4') });
  state.trace.push({ label: 'render', ms: video.ms, method: 'sharp + ffmpeg (foto original a cuadro completo)', cost_usd: 0 });
  nota(state, 'render', `Como ${motivo}, armé el video con la foto ORIGINAL a cuadro completo (${video.duration.toFixed(1)} s, ${video.width}×${video.height}): la foto entera, con relleno desenfocado de ella misma para completar el formato vertical, y los rótulos encima.`,
    'Este camino no recorta ni redibuja nada: el artículo es exactamente el de la foto. Se ve menos producido, pero nunca muestra algo que no es.', { ms: video.ms });
  nota(state, 'fidelidad', 'Fidelidad por construcción: el video muestra la foto del vendedor completa y sin modificar.', 'Ningún modelo ni recortador tocó el artículo.', { ok: true });
  return { video, fidelity: { ok: true, mode: 'original', change_pct: 0, tolerance_pct: 8, motivo, cutout_review: state.cutout_review, descartado } };
}

const VEO_LOC = process.env.PEV_VEO_LOC || 'us-central1'; // región de Vertex para Veo
const frameAt = (videoPath, at, out) => runProc(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(at), '-i', videoPath, '-frames:v', '1', '-q:v', '2', out], { name: 'ffmpeg' }).then(() => out);
const exists = (f) => access(f).then(() => true, () => false);

// CAMINO PRINCIPAL: foto de estudio del MISMO artículo (verificada contra la foto original), animada por Veo (verificado otra vez).
// Devuelve null si la foto de estudio no pasó en dos intentos: entonces toca el respaldo.
async function studioPath(state, p, { log, reuse }) {
  checkAbort();
  const dir = path.join(state.workDir, 'estudio');
  const saved = path.join(dir, 'estudio.json');
  let st = reuse && (await exists(saved)) ? JSON.parse(await readFile(saved, 'utf8')) : null;
  if (st && !st.image) st = null; // una foto rechazada no se reusa: se vuelve a intentar
  if (st?.image) nota(state, 'estudio', `Reusé la foto de estudio ya verificada (${p.data.scene?.setting || 'lugar del director'}).`, 'Repetición determinista: no se vuelve a generar ni a cobrar.');
  else if (!st) {
    st = { attempts: [] };
    for (let attempt = 1; attempt <= 2 && !st.image; attempt++) {
      log(attempt === 1 ? 'Tomando la foto de estudio…' : 'Repitiendo la foto de estudio…');
      let img;
      try { img = await makeStudio({ imagePath: state.imagePath, plan: p.data, workDir: dir, attempt }); }
      catch (e) {
        if (isAbort(e)) throw e;
        state.trace.push({ label: `fotógrafo de estudio (${attempt}.º intento)`, ms: 0, method: 'falló', cost_usd: e.cost_usd || 0 });
        nota(state, 'estudio', `No pude hacer la foto de estudio (intento ${attempt}).`, `Motivo: ${e.message.slice(0, 140)}`, { ok: false });
        st.attempts.push({ attempt, error: e.message.slice(0, 200) });
        continue;
      }
      state.trace.push({ label: `fotógrafo de estudio${attempt > 1 ? ' (2.º intento)' : ''}`, ms: img.ms, model: img.model, cost_usd: img.cost_usd });
      nota(state, 'estudio', `Hice la foto de estudio${attempt > 1 ? ' otra vez, con instrucciones más estrictas' : ''}: ${p.data.scene?.setting || 'fondo limpio'}, mismo ángulo que la foto, con espacio arriba y abajo para los rótulos.`,
        'El recorte pegado sobre un fondo se ve pegado. Aquí el artículo queda con la luz y la sombra del lugar; por eso lo que sale se revisa contra la foto original antes de usarse.', { ms: img.ms });
      log('Revisando que sea tu mismo artículo…');
      const c = await checkSameItem({ originalPath: state.imagePath, candidatePath: img.path, workDir: dir, name: `revision_${attempt}`, originalCutout: state.cutout });
      state.trace.push({ label: `fidelidad: foto de estudio${attempt > 1 ? ' (2.º intento)' : ''}`, ms: c.ms, model: c.model, method: 'proporción + silueta + juez de detalles', cost_usd: c.cost_usd });
      nota(state, 'fidelidad', `Foto de estudio ${attempt}/2 contra la foto original: ${sameItemSummary(c)}. ${c.ok ? 'Es el mismo artículo: pasa.' : attempt === 1 ? 'NO pasa: pedí repetirla.' : 'NO pasa otra vez: se usa el respaldo (recorte de la foto real).'}`,
        'Dos revisiones independientes: la medición ve lo que el ojo perdona (un envase más alto) y el juez ve lo que la medición no (un logo o un texto cambiado). Rechazan la proporción fuera de tolerancia, una diferencia grave del juez o una silueta muy baja; una silueta solo dudosa no rechaza por sí sola.', { ok: c.ok, ms: c.ms });
      st.attempts.push({ attempt, path: img.path, ok: c.ok, numeric: c.numeric, visual: c.visual });
      if (c.ok) { st.image = img.path; st.raw = img.rawPath; st.check = { numeric: c.numeric, visual: c.visual }; }
    }
    await mkdir(dir, { recursive: true });
    await writeFile(saved, JSON.stringify(st, null, 2));
  }
  if (!st.image) return null;

  // Camarógrafo: Veo anima la foto verificada. El clip se revisa en varios momentos: un modelo de video puede girar o
  // deformar el artículo a la mitad y devolverlo a su lugar al final (pasó con una laptop), así que un solo cuadro no basta.
  const clipPath = path.join(dir, 'hero.mp4');
  let hero = null, clipCheck = null;
  const big = (st.check.numeric.candidate_box?.w || 0) > 0.72; // si el artículo ya llena el cuadro, acercarse lo cortaría
  // Los cuadros del clip no pasan por el juez: su silueta no puede caer más de 10 puntos respecto a la de la foto de estudio ya verificada.
  const clipSilMin = Math.min(SILHOUETTE.min, (st.check.numeric.silhouette_iou ?? SILHOUETTE.min) - 0.1);
  const verifyClip = async () => {
    log('Revisando que el movimiento no lo haya cambiado…');
    const t0 = Date.now(), mids = [];
    for (const at of [1.0, 2.0, 3.0]) {
      const f = await frameAt(clipPath, at, path.join(dir, `hero_${at.toFixed(1)}s.jpg`));
      const m = await checkSameItem({ originalPath: state.imagePath, candidatePath: f, workDir: dir, name: `revision_clip_${at.toFixed(1)}s`, originalCutout: state.cutout, onlyMeasure: true, silhouetteMin: clipSilMin });
      mids.push({ at, ok: m.ok, change_pct: m.numeric.change_pct, silhouette_iou: m.numeric.silhouette_iou, problems: m.numeric.problems });
      if (!m.ok) break; // con un cuadro malo basta
    }
    const bad = mids.find((m) => !m.ok);
    const medios = mids.map((m) => `${m.at} s: ${m.change_pct > 0 ? '+' : ''}${m.change_pct} % / silueta ${Math.round((m.silhouette_iou || 0) * 100)} %`).join(', ');
    if (bad) {
      state.trace.push({ label: 'fidelidad: clip', ms: Date.now() - t0, method: 'cuadros intermedios: proporción + silueta', cost_usd: 0 });
      nota(state, 'fidelidad', `Clip contra la foto original, cuadro por cuadro (${medios}). En el segundo ${bad.at} el artículo CAMBIÓ (${bad.problems.join('; ')}): descarté el clip y usé la foto de estudio fija con movimiento de cámara hecho sin modelo.`,
        'Los modelos de video a veces giran o deforman el artículo a la mitad del clip; por eso se mide en varios momentos, no solo al final.', { ok: false, ms: Date.now() - t0 });
      return { ok: false, frames: mids };
    }
    const frame = await frameAt(clipPath, 3.7, path.join(dir, 'hero_final.jpg'));
    const c = await checkSameItem({ originalPath: state.imagePath, candidatePath: frame, workDir: dir, name: 'revision_clip', effort: 'low', originalCutout: state.cutout });
    state.trace.push({ label: 'fidelidad: clip', ms: Date.now() - t0, model: c.model, method: '3 cuadros intermedios (proporción + silueta) + cuadro final (medición + juez de detalles)', cost_usd: c.cost_usd });
    nota(state, 'fidelidad', `Clip contra la foto original. Cuadros intermedios (${medios}): sin cambio. Cuadro final: ${sameItemSummary(c)}. ${c.ok ? 'El artículo no cambió: se usa el clip.' : 'CAMBIÓ: descarté el clip y usé la foto de estudio fija con movimiento de cámara hecho sin modelo.'}`,
      'Los modelos de video a veces giran o deforman el artículo a la mitad del clip; por eso se mide en varios momentos y el final además pasa por el juez de detalles.', { ok: c.ok, ms: Date.now() - t0 });
    return { ok: c.ok, frames: mids, numeric: c.numeric, visual: c.visual };
  };
  if (reuse && st.clip && (await exists(clipPath))) {
    nota(state, 'camarografo', 'Reusé el clip ya generado (no se vuelve a cobrar); se revisa otra vez.', 'Repetición determinista.');
    clipCheck = await verifyClip();
    if (clipCheck.ok) hero = clipPath;
  } else if (reuse && st.clip) { clipCheck = st.clip; nota(state, 'camarografo', 'Reusé la decisión anterior: imagen fija con movimiento de cámara.', 'Repetición determinista.'); }
  else if (process.env.PEV_STUDIO_CLIP === 'off') nota(state, 'camarografo', 'Clip generativo apagado: la foto de estudio lleva un acercamiento hecho sin modelo.', 'PEV_STUDIO_CLIP=off.');
  else {
    try {
      log('Dándole movimiento…');
      const v = await animate({ tier: 'fast', seconds: 4, imagePath: st.image, outPath: clipPath, loc: VEO_LOC,
        prompt: `${big ? 'Very slow, smooth, steady sideways camera drift of a few centimeters, with no zoom and no push-in; the whole product stays inside the frame.' : 'Very slow, smooth, steady camera push-in toward the product; the whole product stays inside the frame.'} The product is a rigid, completely static object, seen from the same side during the whole shot: it does not move, rotate, turn, fold, open, close, switch on, or change shape, proportions, color, markings or text. The camera does not orbit around it. Everything stays exactly as in the first frame; only soft ambient light in the background shimmers gently. Nothing is added to the scene. No text.`,
        negative: 'text, captions, logo, watermark, object morphing, product moving, product rotating, product turning, product folding, product changing, orbit shot, new objects, hands, people, fast camera, shaky camera, cuts, transitions' });
      state.trace.push({ label: 'camarógrafo', ms: v.ms, model: v.model, method: 'Veo 3.1 Fast, 4 s, sin audio', cost_usd: veoCost({ tier: 'fast', seconds: 4 }) });
      nota(state, 'camarografo', `Animé la foto de estudio: 4 s de ${big ? 'desplazamiento lateral lento (el artículo ya llena el cuadro)' : 'acercamiento lento'}, artículo quieto.`, 'Un video detiene más que una foto. El modelo de video parte de la imagen ya verificada y solo mueve la cámara.', { ms: v.ms });
      clipCheck = await verifyClip();
      if (clipCheck.ok) hero = clipPath;
    } catch (e) {
      state.trace.push({ label: 'camarógrafo', ms: 0, method: 'falló: imagen fija', cost_usd: e.cobro === 'posible' ? veoCost({ tier: 'fast', seconds: 4 }) : 0, ...(e.cobro === 'posible' ? { cobro: 'posible', operation: e.operation } : {}) });
      if (isAbort(e)) throw e; // trabajo cancelado: no se sigue con la imagen fija
      nota(state, 'camarografo', 'No pude animar la foto; usé la foto de estudio fija con movimiento de cámara hecho sin modelo.', `Motivo: ${e.message.slice(0, 140)}`, { ok: false });
      clipCheck = { ok: false, error: e.message.slice(0, 200) };
    }
  }
  if (clipCheck) { st.clip = clipCheck; await writeFile(saved, JSON.stringify(st, null, 2)); }

  log('Armando tu video…');
  const video = await renderStudio({ plan: p.data, studioPath: st.raw && (await exists(st.raw)) ? st.raw : st.image, heroClip: hero, itemBox: st.check.numeric.candidate_box, workDir: path.join(state.workDir, 'render'), outPath: path.join(state.workDir, 'video.mp4') });
  state.trace.push({ label: 'render', ms: video.ms, method: 'sharp + ffmpeg', cost_usd: 0 });
  nota(state, 'render', `Video de ${video.duration.toFixed(1)} s, ${video.width}×${video.height}: ${video.scenes.map((x) => x.type).join(' → ')}. Primera escena: ${hero ? 'clip verificado' : video.hero}.`,
    'Los rótulos van sobre la misma foto de estudio (desenfocada donde hay que leer): un solo ambiente de principio a fin, sin recortes flotando. Máximo 3 datos y el precio grande al cierre.', { ms: video.ms });
  const n = st.check.numeric;
  const fidelity = { ok: true, mode: 'estudio', ref_ratio: n.ref_ratio, video_ratio: (hero && clipCheck?.numeric?.cand_ratio) || n.cand_ratio, change_pct: (hero && clipCheck?.numeric?.change_pct) ?? n.change_pct, tolerance_pct: n.tolerance_pct,
    studio: { attempts: st.attempts?.length || 1, ...st.check }, clip: clipCheck, hero: hero ? 'clip' : 'imagen fija' };
  return { video, fidelity };
}
