// Prueba REAL de las plantillas con personaje (gasta: ~US$0.40 por clip de Veo con voz + una imagen + llamadas de texto).
//   node --env-file=.env scripts/ugc.mjs samples/licuadora                      → out/ugc/licuadora/   (plantilla ugc)
//   node --env-file=.env scripts/ugc.mjs --texto "Soy plomero…" --caso plomero  → out/ugc/plomero/     (plantilla presentador)
//   … --texto "…" --foto samples/velas/vela-9.jpg --caso vela   encargo libre con foto
//   PEV_UGC_HOLD=frame|ref|off  camino A (el personaje sostiene el artículo: primer cuadro verificado | imagen de referencia de Veo) o solo camino B
//   PEV_UGC_MAX_CLIPS=1         tope de clips con voz por video (control de gasto en pruebas)
//   … --negocio "Velas Luna" --logo ruta/logo.png   identidad del negocio (nombre dicho en el guion y la publicación; logo tal cual en el video)
//   … --cambio "que hable más despacio"   rehace sobre la misma carpeta («Cambiar algo»: reusa análisis y personaje)
// Al final deja out/ugc/<caso>/hoja.jpg (cuadros del video) para revisarlo de un vistazo.
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import { runJob } from '../src/job.mjs';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : undefined; };
const dir = args[0] && !args[0].startsWith('--') ? path.resolve(args[0]) : null;
const caso = dir ? JSON.parse(await readFile(path.join(dir, 'caso.json'), 'utf8')) : { seller_text: opt('texto') };
if (!caso.seller_text) { console.error('Falta la muestra o --texto "…"'); process.exit(1); }
const nombre = opt('caso') || (dir ? path.basename(dir) : 'servicio');
const workDir = path.resolve('out', 'ugc', nombre);
const imagePath = opt('foto') ? path.resolve(opt('foto')) : dir ? path.join(dir, caso.foto || 'foto.jpg') : undefined;
const t0 = Date.now();
const seg = () => ((Date.now() - t0) / 1000).toFixed(0).padStart(3) + ' s';

const negocio = opt('negocio') || opt('logo') ? { nombre: opt('negocio'), logoPath: opt('logo') && path.resolve(opt('logo')) } : undefined;
const r = await runJob({ sellerText: caso.seller_text, imagePath, workDir, negocio, template: opt('plantilla') || 'auto', feedback: opt('cambio'), onEvent: (e) => console.log(seg(), e.type === 'paso' ? '· ' + e.texto : `  [${String(e.rol).split(':')[0]}]${e.ok === false ? ' ⚠' : ''} ${e.hizo}`) });
console.log(`\nPLANTILLA: ${r.template} · ENTREGABLE: ${r.entregable} · ${(r.ms_total / 1000).toFixed(0)} s · COSTO ESTIMADO: US$${r.costo_usd}`);
console.log('COSTOS:', r.trace.filter((t) => t.cost_usd).map((t) => `${t.label} $${t.cost_usd}`).join(' · '));
console.log('CLIPS DE VEO CON VOZ:', r.trace.filter((t) => /actuación/.test(t.label) && t.cost_usd).length);
if (r.ugc?.ok) { console.log('CAMINO:', r.ugc.camino, r.ugc.camino_a_descartado ? `(A descartado: ${r.ugc.camino_a_descartado})` : ''); console.log('GUION:     ', r.ugc.guion); console.log('TRANSCRITO:', r.ugc.transcrito); console.log('COMPARACIÓN:', JSON.stringify(r.ugc.comparacion)); }
else if (r.ugc) console.log('PERSONAJE: no se usó →', r.ugc.motivo);
if (r.negocio) console.log('NEGOCIO:', r.negocio.nombre || '(sin nombre)', r.negocio.logo ? '+ logo' : 'sin logo', (r.negocio.notas || []).join(' '));
console.log('TÍTULO:', r.publicacion.titulo, '\nDECISIONES:', r.decisiones);
if (r.video?.path) {
  const hoja = path.join(workDir, 'hoja.jpg');
  spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', r.video.path, '-vf', `fps=8/${r.video.duration.toFixed(2)},scale=360:-2,tile=8x1`, '-frames:v', '1', '-q:v', '3', hoja]);
  console.log('VIDEO:', r.video.path, '\nHOJA:', hoja);
}
if (!r.entregable) process.exitCode = 2;
