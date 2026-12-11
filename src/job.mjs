// PUNTO DE ENTRADA ÚNICO del producto. La web, el lote de pruebas y los scripts llaman SOLO a runJob.
// Contrato estable: lo de adentro (plantillas, verificadores, modelos) puede cambiar sin romper a quien lo llama.
//
//   const r = await runJob({ sellerText, imagePath?, audioPath?, workDir, template?, feedback?, onEvent? })
//
// Entradas
//   sellerText  lo que el vendedor escribió (el encargo). Obligatorio salvo que venga audioPath.
//   imagePath   foto del artículo. Opcional: sin foto (un servicio) se usa la plantilla de presentador.
//   template    'auto' (default) | 'producto' | 'presentador'
//   feedback    texto de «Cambiar algo»: rehace el video reusando el análisis guardado en workDir.
//   onEvent     ({ type: 'paso', texto }) cuando arranca una etapa; ({ type: 'nota', ...entradaDeBitácora }) cuando un agente termina.
// Salida (también queda en workDir/result.json)
//   { entregable, template, video: { path, duration, width, height }, publicacion: { titulo, descripcion, whatsapp },
//     sugerencias: [{ tip, why, source? }], decisiones: [..], bitacora: [{ agente, rol, hizo, porque, ok?, ms? }],
//     costo_usd, ms_total, ...detalle interno (plan, facts, fact_check, fidelity, trace) }
import { readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { start, finish } from './pipeline.mjs';

const exists = (p) => access(p).then(() => true, () => false);

export function pickTemplate({ template = 'auto', imagePath }) {
  if (template !== 'auto') return template;
  return imagePath ? 'producto' : 'presentador';
}

export async function runJob({ sellerText, imagePath, audioPath, workDir, template = 'auto', feedback, onEvent = () => {} }) {
  const t0 = Date.now();
  const log = (texto) => onEvent({ type: 'paso', texto });
  const onNote = (n) => onEvent({ type: 'nota', ...n });
  const tpl = pickTemplate({ template, imagePath });
  let r;
  if (tpl === 'presentador') {
    // En pausa (decisión de Saúl, 11-dic): la plantilla de presentador no se construye esta noche.
    const mod = await import('./presenter.mjs').catch(() => null);
    if (!mod) throw new Error('Por ahora necesito una foto de lo que vendes. Los videos para servicios (sin foto) todavía no están listos.');
    const { runPresenter } = mod;
    r = await runPresenter({ sellerText, imagePath, audioPath, workDir, feedback, log, onNote });
  } else {
    let state;
    const saved = path.join(workDir, 'analysis.json');
    if (feedback && (await exists(saved))) {
      state = JSON.parse(await readFile(saved, 'utf8'));
      state.bitacora = []; state.trace = [];
      state.sellerText = `${state.sellerText}\n\nCAMBIO QUE PIDIÓ EL VENDEDOR DESPUÉS DE VER EL PRIMER VIDEO: ${feedback}`;
      state.onNote = onNote;
    } else {
      state = await start({ imagePath, sellerText, audioPath, workDir, log, onNote });
    }
    r = await finish(state, { log });
  }
  const out = {
    ...r,
    template: tpl,
    publicacion: { titulo: r.plan.listing.marketplace_title, descripcion: r.plan.listing.marketplace_description, whatsapp: r.plan.listing.whatsapp_message },
    decisiones: r.plan.decisions || [],
    costo_usd: +(r.trace || []).reduce((a, t) => a + (t.cost_usd || 0), 0).toFixed(4),
    ms_total: Date.now() - t0,
  };
  await writeFile(path.join(workDir, 'result.json'), JSON.stringify(out, null, 2));
  return out;
}
