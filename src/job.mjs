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
//   signal      AbortSignal para cancelar el trabajo (tiempo máximo del servidor).
//   onEvent     ({ type: 'paso', texto }) cuando arranca una etapa; ({ type: 'nota', ...entradaDeBitácora }) cuando un agente termina.
// Salida (también queda en workDir/result.json)
//   { entregable, template, video: { path, duration, width, height }, publicacion: { titulo, descripcion, whatsapp },
//     sugerencias: [{ tip, why, source? }], decisiones: [..], bitacora: [{ agente, rol, hizo, porque, ok?, ms? }],
//     costo_usd, ms_total, ...detalle interno (plan, facts, fact_check, fidelity, trace) }
import { readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { start, finish } from './pipeline.mjs';
import { withSignal } from './cancel.mjs';

const exists = (p) => access(p).then(() => true, () => false);

export function pickTemplate({ template = 'auto', imagePath }) {
  if (template !== 'auto') return template;
  return imagePath ? 'producto' : 'presentador';
}

// «Cambiar algo»: reusa el análisis guardado y ACUMULA los cambios (cambios.json). El segundo cambio no borra el primero:
// «ahora $450» y luego «hazlo más corto» sigue siendo $450. analysis.json conserva siempre el encargo original.
export async function stateWithChange(workDir, feedback) {
  const state = JSON.parse(await readFile(path.join(workDir, 'analysis.json'), 'utf8'));
  const file = path.join(workDir, 'cambios.json');
  const prev = (await exists(file)) ? JSON.parse(await readFile(file, 'utf8')) : [];
  const changes = [...(Array.isArray(prev) ? prev : []), String(feedback).trim()].filter(Boolean);
  await writeFile(file, JSON.stringify(changes, null, 2));
  state.bitacora = []; state.trace = [];
  // La carpeta de trabajo puede ser otra que la del análisis (el servidor usa una carpeta por intento): las rutas guardadas se reubican.
  if (state.cutout?.path) state.cutout.path = path.join(workDir, path.basename(state.cutout.path));
  state.workDir = workDir;
  state.changes = changes;
  state.sellerText = `${state.sellerText}\n\nCAMBIOS QUE PIDIÓ EL VENDEDOR DESPUÉS DE VER EL VIDEO (valen todos; si dos se contradicen, vale el más reciente):\n${changes.map((c, i) => `${i + 1}. ${c}`).join('\n')}`;
  return state;
}

// `signal` (AbortSignal, opcional): al abortarse, el trabajo deja de pedir, de esperar y mata sus procesos hijos (src/cancel.mjs).
export function runJob({ signal, ...args }) { return withSignal(signal, () => runJobInner(args)); }

async function runJobInner({ sellerText, imagePath, audioPath, workDir, template = 'auto', feedback, onEvent = () => {} }) {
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
    if (feedback && (await exists(path.join(workDir, 'analysis.json')))) {
      state = await stateWithChange(workDir, feedback);
      state.onNote = onNote;
    } else {
      state = await start({ imagePath, sellerText, audioPath, workDir, log, onNote });
    }
    r = await finish(state, { log });
  }
  const out = {
    ...r,
    template: tpl,
    video: r.video || null, // un rechazo es un resultado válido sin video
    publicacion: { titulo: r.plan.listing.marketplace_title, descripcion: r.plan.listing.marketplace_description, whatsapp: r.plan.listing.whatsapp_message },
    decisiones: r.plan.decisions || [],
    costo_usd: +(r.trace || []).reduce((a, t) => a + (t.cost_usd || 0), 0).toFixed(4),
    ms_total: Date.now() - t0,
  };
  await writeFile(path.join(workDir, 'result.json'), JSON.stringify(out, null, 2));
  return out;
}
