// Servidor de «Ponlo en venta»: recibe el encargo, lo pone en cola, llama al motor (src/job.mjs → runJob)
// y sirve la web (web/) y los archivos terminados. Solo node:http + sharp. Corre igual en Linux (Railway) que en la Mac.
//
//   POST /api/jobs               multipart o JSON { texto, foto?, plantilla?, negocio?, logo? }  → { id, token }  (token = llave privada del dueño)
//                                negocio: nombre del negocio (texto, máx. 60). logo: archivo (multipart) o data URL (JSON); PNG, JPG o WebP, máx. 2 MB.
//   GET  /api/jobs/:id           → { status, pasos, equipo?, resultado? }   (el cliente consulta cada ~2 s)
//                                equipo (mientras se trabaja): [{ agente, nombre, tipo }], tipo = 'ia' | 'regla' | 'programa' (ver tipoDe)
//   POST /api/jobs/:id/cambio    { texto, token? } (o cabecera X-Owner-Token) → rehace el video con ese cambio
//   GET  /files/:id/video.mp4    (con Range) · /files/:id/publicacion.txt · /files/:id/video.jpg
//        Solo la versión APROBADA vigente (carpeta aprobado/); nunca archivos de trabajo, ni un video rechazado o a medio rehacer.
//        Si un «Cambiar algo» falla (error, vencido o no entregable), la versión aprobada anterior se conserva y vuelve a
//        servirse; el resultado lleva `cambio_fallido: { aviso, motivo }`. Ver changeJob() y restaurar().
//   GET  /files/:id/vista/<pieza>.jpg   piezas intermedias para la pantalla de espera (la cara del personaje, una comparación
//        rechazada), disponibles mientras el trabajo corre. Solo copias reducidas de archivos en lista blanca; ver publicarPieza().
//   GET  /api/health             → estado, fila, cuota del día y de qué depende su duración
// Cada corrida del motor trabaja en data/<id>/intentos/<n>/ con una señal de cancelación; solo al terminar pasa a ser la
// carpeta de trabajo vigente (trabajo-<n>/) y sus salidas aprobadas se publican en aprobado/. Ver work().
import http from 'node:http';
import path from 'node:path';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile, stat, readdir, rm, copyFile, unlink, rename, cp, rmdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { cleanNombre } from '../src/negocio.mjs'; // solo texto: no carga el motor
import { crearGuardador, crearCuota } from './almacen.mjs';
import { registrarTrabajo, registrarEvento, registroActivo } from './registro.mjs';
import { repararVideos } from './reparar.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_DIR = path.join(ROOT, 'web');
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data/jobs');
const PORT = +(process.env.PORT || 8787);
const FAKE = process.env.PEV_FAKE === '1';
// Modo simulado: por defecto reproduce un ejemplo de la plantilla con personaje (piezas en server/simulado/, video en web/ejemplos/).
// PEV_FAKE_DIR = carpeta de un resultado guardado (result.json, video.mp4…) para reproducir ese en su lugar.
const FAKE_DIR = process.env.PEV_FAKE_DIR ? path.resolve(process.env.PEV_FAKE_DIR) : null;
const SIM_DIR = path.join(ROOT, 'server', 'simulado');
const FAKE_MS = +(process.env.PEV_FAKE_MS || 12000);
const CONCURRENCY = Math.max(1, +(process.env.PEV_CONCURRENCY || 1));
const MAX_PER_DAY = +(process.env.PEV_MAX_JOBS_PER_DAY || 40);
const ACCESS_CODE = (process.env.PEV_ACCESS_CODE || '').trim();
// Llave del dueño para «Cambiar algo». 'required': sin ella no se puede editar (la liga de lectura no basta).
// Por defecto es compatible con clientes que aún no la mandan: si llega, debe ser la correcta; si no llega, se acepta.
const OWNER_REQUIRED = process.env.PEV_OWNER_TOKEN === 'required';
// Plantilla sin foto (servicios / presentador): encendida; se apaga con PEV_SERVICIOS=off.
const SERVICIOS = process.env.PEV_SERVICIOS !== 'off';
const JOB_TIMEOUT_MS = +(process.env.PEV_JOB_TIMEOUT_MS || 10 * 60 * 1000);
// Tras vencer, cuánto se espera a que el trabajo cancelado termine de parar antes de soltar su cupo de todos modos.
const ABORT_GRACE_MS = +(process.env.PEV_ABORT_GRACE_MS || 60 * 1000);
// Límites de entrada, antes de decodificar nada: píxeles de la foto y subidas que se leen/normalizan a la vez.
const MAX_PIXELS = +(process.env.PEV_MAX_PIXELS || 50e6);
const MAX_UPLOADS = Math.max(1, +(process.env.PEV_MAX_UPLOADS || 4));
const MAX_PHOTO = 12 * 1024 * 1024;
const MAX_TEXT = 2000;
const MAX_LOGO = 2 * 1024 * 1024, MAX_LOGO_PIXELS = 16e6; // el logo es chico: la web lo manda ya reducido a 512 px
const MAX_CHANGES = 5;
const KEEP_MS = 24 * 60 * 60 * 1000;

// ---------- utilidades ----------
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Access-Code, X-Owner-Token, Range',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
  'Access-Control-Max-Age': '86400',
};
const json = (res, status, body) => {
  const buf = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-store' });
  res.end(buf);
};
const vacio = (res) => { res.writeHead(204, CORS); res.end(); };
const exists = (p) => stat(p).then(() => true, () => false);
const isId = (s) => /^[a-f0-9]{24}$/.test(s);

// Cuerpo JSON de una petición: debe ser un objeto (`null`, un número o una lista no lo son).
function leerObjeto(body) {
  let j; try { j = JSON.parse(body.toString('utf8')); } catch { j = null; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new HttpError(400, 'No pudimos leer lo que enviaste. Inténtalo otra vez.');
  return j;
}

function readBody(req, limit, muyGrande = 'La foto pesa demasiado. El máximo es 12 MB; prueba con una foto más ligera.') {
  return new Promise((resolve, reject) => {
    const declared = +req.headers['content-length'] || 0;
    if (declared > limit) { req.resume(); return reject(new HttpError(413, muyGrande)); }
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, muyGrande)); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
    req.on('close', () => { if (!req.complete) reject(new HttpError(400, 'Se cortó el envío. Inténtalo otra vez.')); });
  });
}

// multipart/form-data mínimo: devuelve { campos: {nombre: texto}, archivos: {nombre: {data, type, filename}} }
function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  if (!m) throw new HttpError(400, 'No pudimos leer lo que enviaste. Inténtalo otra vez.');
  const delim = Buffer.from('--' + (m[1] || m[2]).trim());
  const campos = {}, archivos = {};
  let pos = buf.indexOf(delim);
  while (pos !== -1) {
    const start = pos + delim.length;
    if (buf.slice(start, start + 2).toString() === '--') break;
    const next = buf.indexOf(delim, start);
    if (next === -1) break;
    const part = buf.slice(start + 2, next - 2); // quita CRLF inicial y final
    const sep = part.indexOf('\r\n\r\n');
    if (sep !== -1) {
      const head = part.slice(0, sep).toString('utf8');
      const data = part.slice(sep + 4);
      const name = /name="([^"]*)"/i.exec(head)?.[1];
      const filename = /filename="([^"]*)"/i.exec(head)?.[1];
      const type = /content-type:\s*([^\r\n;]+)/i.exec(head)?.[1]?.trim().toLowerCase();
      if (name) { if (filename !== undefined) { if (data.length) archivos[name] = { data, type, filename }; } else campos[name] = data.toString('utf8'); }
    }
    pos = next;
  }
  return { campos, archivos };
}

// Foto → JPEG derecho (respeta la orientación del celular), máx. 2400 px. sharp decide si de verdad es una imagen.
async function normalizePhoto(data, outPath) {
  if (data.length > MAX_PHOTO) throw new HttpError(413, 'La foto pesa demasiado. El máximo es 12 MB; prueba con una foto más ligera.');
  try {
    // metadata() solo lee la cabecera: el tope de píxeles se aplica ANTES de decodificar (una imagen enorme puede pesar muy poco).
    const meta = await sharp(data, { failOn: 'none', limitInputPixels: false }).metadata();
    if (!meta.width || !meta.height) throw new Error('sin tamaño');
    if (!['jpeg', 'png', 'webp', 'heif', 'gif'].includes(meta.format)) throw new Error('formato no admitido'); // nada de SVG ni formatos raros: solo fotos
    if (meta.width * meta.height > MAX_PIXELS) throw new HttpError(413, 'La foto es demasiado grande. Tómala con la cámara normal del teléfono o mándanos una captura de pantalla.');
    if (meta.width < 200 || meta.height < 200) throw new HttpError(400, 'La foto es muy chiquita. Toma una más grande, donde tu artículo se vea completo.');
    await sharp(data, { failOn: 'none', limitInputPixels: MAX_PIXELS }).rotate().resize(2400, 2400, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toFile(outPath);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'No pudimos abrir esa foto. Prueba con otra, o tómale una captura de pantalla y sube la captura.');
  }
}

// Logo del negocio → PNG (conserva la transparencia), máx. 512 px. Mismas defensas que la foto: peso, tipo real y píxeles antes de decodificar.
async function normalizeLogo(data, outPath) {
  if (data.length > MAX_LOGO) throw new HttpError(413, 'El logo pesa demasiado. El máximo es 2 MB; prueba con una imagen más ligera o quítalo.');
  try {
    const meta = await sharp(data, { failOn: 'none', limitInputPixels: false }).metadata();
    if (!meta.width || !meta.height) throw new Error('sin tamaño');
    if (!['png', 'jpeg', 'webp'].includes(meta.format)) throw new HttpError(400, 'Ese logo no lo podemos usar. Súbelo como imagen PNG o JPG, o quítalo.');
    if (meta.width * meta.height > MAX_LOGO_PIXELS) throw new HttpError(413, 'El logo es demasiado grande. Prueba con una imagen más chica o quítalo.');
    if (meta.width < 24 || meta.height < 24) throw new HttpError(400, 'El logo es muy chiquito y se vería borroso. Sube uno más grande o quítalo.');
    await sharp(data, { failOn: 'none', limitInputPixels: MAX_LOGO_PIXELS }).rotate().resize(512, 512, { fit: 'inside', withoutEnlargement: true }).png().toFile(outPath);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'No pudimos abrir ese logo. Prueba con otra imagen (PNG o JPG) o quítalo.');
  }
}

// De quién viene la petición. Detrás del proxy de Railway llega en X-Real-IP; de X-Forwarded-For solo vale el ÚLTIMO valor
// (el que agrega el proxy): los anteriores los escribe el cliente y servirían para saltarse los topes. Solo en memoria; no se guarda.
const ipDe = (req) => String(req.headers['x-real-ip'] || '').trim() || String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket?.remoteAddress || '?';
// Tope simple por clave y ventana, en memoria.
function tope(max, ventanaMs) {
  const m = new Map();
  return (clave) => {
    const ahora = Date.now();
    if (m.size > 5000) for (const [k, v] of m) if (ahora - v.t > ventanaMs) m.delete(k);
    const v = m.get(clave);
    if (!v || ahora - v.t > ventanaMs) { m.set(clave, { t: ahora, n: 1 }); return true; }
    return ++v.n <= max;
  };
}
// Códigos de acceso equivocados: 10 por dirección cada 10 minutos; después, a esperar (frena la fuerza bruta).
const MAX_CODIGOS_MALOS = +(process.env.PEV_MAX_CODIGOS_MALOS || 10);
const codigosMalos = new Map();
function exigirCodigo(req, given) {
  if (!ACCESS_CODE) return;
  const ip = ipDe(req), ahora = Date.now(), v = codigosMalos.get(ip);
  const vivo = v && ahora - v.t < 600000 ? v : null;
  if (vivo && vivo.n >= MAX_CODIGOS_MALOS) throw new HttpError(429, 'Demasiados intentos con un código incorrecto. Espera unos minutos y vuelve a intentarlo.');
  if (checkCode(given)) return;
  if (codigosMalos.size > 5000) codigosMalos.clear();
  codigosMalos.set(ip, vivo ? { t: vivo.t, n: vivo.n + 1 } : { t: ahora, n: 1 });
  throw new HttpError(401, 'Ese código de acceso no es correcto. Revísalo e inténtalo otra vez.');
}

function checkCode(given) {
  if (!ACCESS_CODE) return true;
  const a = Buffer.from(String(given || '').trim().toLowerCase()), b = Buffer.from(ACCESS_CODE.toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

// Llave del dueño: se entrega una sola vez al crear el trabajo; en disco solo queda su hash.
const hashToken = (t) => createHash('sha256').update(String(t)).digest('hex');
// → 'dueno' | 'invalido' | 'ausente'
function ownerState(job, given) {
  const t = String(given || '').trim();
  if (!t) return 'ausente';
  if (!job.token_hash) return 'invalido';
  const a = Buffer.from(hashToken(t)), b = Buffer.from(job.token_hash);
  return a.length === b.length && timingSafeEqual(a, b) ? 'dueno' : 'invalido';
}

// ---------- trabajos ----------
const jobs = new Map();      // id → job (en memoria; job.json en disco para sobrevivir un reinicio)
const queue = [];            // ids en espera
let running = 0;
let vencidosVivos = 0;        // trabajos que ya vencieron pero cuyo motor todavía no para (siguen ocupando su cupo)
let subiendo = 0;             // peticiones de creación que se están leyendo o normalizando

const jobDir = (id) => path.join(DATA_DIR, id);
// Salidas aprobadas, separadas de los archivos de trabajo del motor. /files solo sirve de aquí.
const OUTPUTS = ['video.mp4', 'video.jpg', 'publicacion.txt'];
const approvedDir = (id) => path.join(jobDir(id), 'aprobado');
// Carpeta de trabajo del motor de la última versión que TERMINÓ (job.trabajo). Cada intento corre en su propia carpeta
// temporal (intentos/<n>) y solo al terminar pasa a ser la vigente; un intento vencido o fallido se borra sin tocar nada más.
// Trabajos de antes de este cambio no tienen job.trabajo: su carpeta de trabajo es la del trabajo mismo.
const workDirOf = (job) => (job.trabajo ? path.join(jobDir(job.id), job.trabajo) : jobDir(job.id));
async function withdraw(job) { // ya no hay versión aprobada (se pidió un cambio, se rechazó o falló)
  job.aprobada = null;
  await rm(approvedDir(job.id), { recursive: true, force: true });
}
// La versión actual pasó todas las revisiones: se publican sus salidas. Se copian a una carpeta temporal y se cambian de
// nombre de un solo golpe: /files nunca ve una publicación a medias (un video nuevo con el texto del anterior).
async function approve(job, from = workDirOf(job)) {
  const tmp = `${approvedDir(job.id)}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await mkdir(tmp, { recursive: true });
    await copyFile(path.join(from, 'video.mp4'), path.join(tmp, 'video.mp4'));
    for (const f of OUTPUTS.slice(1)) await copyFile(path.join(from, f), path.join(tmp, f)).catch(() => {});
    await withdraw(job);
    await rename(tmp, approvedDir(job.id));
  } catch (e) { await rm(tmp, { recursive: true, force: true }); throw e; }
  job.aprobada = job.version;
}
// «Cambiar algo» que no salió (error, vencido o no entregable): el dueño no se queda sin video. Vuelve a servirse la versión
// aprobada anterior (aprobado/ no se tocó y la carpeta de trabajo del motor sigue siendo la de esa versión, así que el cambio
// fallido no se acumula) con un aviso, y puede pedir otro cambio. `job.previa` lo guarda changeJob().
const AVISO_CAMBIO = 'No pudimos hacer ese cambio; aquí sigue tu video anterior.';
function restaurar(job, motivo) {
  const p = job.previa;
  job.previa = undefined;
  job.status = 'listo'; job.error = undefined;
  job.aprobada = p.version; // sus URL llevan ?v=<esa versión>; job.version no retrocede (cada intento tiene la suya)
  job.cambio = p.cambio;
  job.resultado = { ...p.resultado, cambio_fallido: { aviso: AVISO_CAMBIO, ...(motivo ? { motivo } : {}) } };
}
// job.json: atómico (temporal + rename), en orden, y con los fallos a la vista (bitácora del servidor y /api/health).
const guardar = crearGuardador((file, e) => console.error(`[guardar] NO se pudo escribir ${path.relative(DATA_DIR, file)}: ${e?.code || e?.message || e}`));
const save = (job) => guardar(path.join(jobDir(job.id), 'job.json'), job);

// Tope diario. Sobrevive a un reinicio del proceso porque se guarda en DATA_DIR/cuota.json; es tan duradero como ese disco
// (sin volumen persistente, cada despliegue lo estrena y la cuenta vuelve a cero).
await mkdir(DATA_DIR, { recursive: true });
const cuota = await crearCuota({ file: path.join(DATA_DIR, 'cuota.json'), max: MAX_PER_DAY, guardar });
const SIN_CUOTA = 'Por hoy ya hicimos todos los videos que podíamos. Vuelve mañana, por favor.';
function spendDaily() { if (!cuota.gastar()) throw new HttpError(429, SIN_CUOTA); }

async function loadJob(id) {
  if (jobs.has(id)) return jobs.get(id);
  try {
    const job = JSON.parse(await readFile(path.join(jobDir(id), 'job.json'), 'utf8'));
    if (job.status === 'en_cola' || job.status === 'trabajando') {
      if (job.previa && (await exists(path.join(approvedDir(id), 'video.mp4')))) restaurar(job, 'Se interrumpió el trabajo porque reiniciamos el servicio.'); // era un cambio: sigue el video anterior
      else {
        job.status = 'error';
        job.error = 'Se interrumpió el trabajo porque reiniciamos el servicio. Vuelve a intentarlo, por favor.';
      }
    }
    // Trabajos terminados antes de separar las salidas aprobadas: se publican una vez al cargarlos.
    if (job.status === 'listo' && job.aprobada === undefined) { await approve(job).catch(() => { job.aprobada = null; }); save(job); }
    if (jobs.has(id)) return jobs.get(id); // otra petición lo cargó mientras tanto: un solo objeto por trabajo
    jobs.set(id, job);
    return job;
  } catch { return null; }
}

// Lo que ve la persona mientras espera: título sencillo por agente; el detalle técnico queda en la bitácora.
const SIMPLE = {
  oido: ['Oído', 'Escuchó tu audio'],
  analista: ['Analista', 'Miró tu foto y leyó lo que escribiste'],
  director: ['Director', 'Decidió cómo presentar tu anuncio'],
  hechos: ['Revisor de datos', 'Revisó que no haya datos inventados'],
  escenografo: ['Escenógrafo', 'Preparó el lugar donde se ve tu artículo'],
  render: ['Editor', 'Armó tu video'],
  fidelidad: ['Revisor de tu artículo', 'Comparó el artículo del video con tu foto'],
  negocio: ['Identidad del negocio', 'Puso el nombre y el logo de tu negocio, tal cual los diste'],
  estudio: ['Fotógrafo', 'Tomó la foto de estudio de tu artículo'],
  fotografo: ['Fotógrafo', 'Tomó la foto de estudio de tu artículo'],
  camarografo: ['Camarógrafo', 'Le dio movimiento a la toma'],
  camara: ['Camarógrafo', 'Le dio movimiento a la toma'],
  // Plantillas con personaje (ugc / presentador)
  guionista: ['Guionista', 'Escribió lo que dice la persona del video'],
  casting: ['Casting', 'Creó al personaje que presenta tu anuncio'],
  actor: ['Actor', 'Grabó al personaje diciendo el guion'],
  escucha: ['Revisor de la grabación', 'Escuchó la grabación y la comparó con el guion'],
};
// Quién va a trabajar según la plantilla prevista: la pantalla de espera los muestra desde el principio («esperando»).
// Misma regla que pickTemplate (src/job.mjs), repetida aquí para no cargar el motor en modo simulado.
const plantillaPrevista = ({ plantilla, foto }) => (plantilla === 'producto' ? 'producto' : !foto ? 'presentador' : plantilla === 'auto' && process.env.PEV_UGC === 'off' ? 'producto' : 'ugc');
const EQUIPOS = {
  ugc: ['analista', 'director', 'guionista', 'hechos', 'casting', 'actor', 'escucha', 'render', 'fidelidad'],
  presentador: ['analista', 'director', 'guionista', 'hechos', 'casting', 'actor', 'escucha', 'render'],
  producto: ['analista', 'director', 'hechos', 'estudio', 'camarografo', 'render', 'fidelidad'],
};
// Qué es cada integrante, dicho con verdad (campo `tipo`, aditivo, en `equipo[]` y en `resultado.bitacora[]`):
//   'ia'       usa un modelo de IA (de lenguaje, de imagen o de video); los revisores de datos y de la grabación usan modelo + reglas
//   'regla'    comprobación automática, sin modelo
//   'programa' software que no es IA (el editor arma el video con FFmpeg; la identidad del negocio pone nombre y logo tal cual)
// El revisor del artículo depende del anuncio: en los de personaje el artículo es la foto del vendedor tal cual y no corre ningún
// modelo (salvo que PEV_UGC_HOLD ponga el artículo en manos del personaje); en el de producto sí compara con un modelo.
const SIN_COMPARAR = /por construcción|No hay artículo en pantalla/i; // así lo deja dicho el motor cuando no hubo nada que comparar
const HOLD_ON = ['ref', 'frame'].includes(process.env.PEV_UGC_HOLD);
function tipoDe(agente, plantilla, hizo) {
  if (agente === 'render' || agente === 'negocio') return 'programa';
  if (agente === 'fidelidad') return hizo !== undefined ? (SIN_COMPARAR.test(hizo) ? 'regla' : 'ia') : plantilla === 'producto' || (plantilla === 'ugc' && HOLD_ON) ? 'ia' : 'regla';
  return 'ia';
}
// Lo que hizo el revisor del artículo cuando no hubo comparación: se dice tal cual, no «comprobó que se vea igual».
// La nota TEMPRANA del revisor (src/pipeline.mjs → analyze) solo mira el recorte de la foto, antes de que exista video: lleva
// su propio título y `parcial: true` para que la pantalla de espera no lo dé por terminado. Sin foto, el analista solo leyó.
const SOLO_RECORTE = /^(?:El artículo cabe entero en la foto|Recorte con problema|No pude recortar el artículo)/;
const SIN_ARTICULO = /No hay artículo en pantalla/i; // anuncio sin foto: no hay nada que revisar y la nota no se muestra
const esRecorte = (ev) => ev.agente === 'fidelidad' && SOLO_RECORTE.test(String(ev.hizo || ''));
const sobra = (ev, conFoto) => ev.agente === 'fidelidad' && (SIN_ARTICULO.test(String(ev.hizo || '')) || (!conFoto && !esRecorte(ev) && SIN_COMPARAR.test(String(ev.hizo || ''))));
const tituloDe = (agente, hizo, conFoto = true) => (agente === 'fidelidad' && SOLO_RECORTE.test(hizo || '') ? 'Revisó el recorte de tu foto'
  : agente === 'fidelidad' && SIN_COMPARAR.test(hizo || '') ? 'Usó tu foto tal cual, sin redibujarla'
  : agente === 'analista' && !conFoto ? 'Leyó lo que escribiste' : SIMPLE[agente][1]);
const ROL_SIN_COMPARAR = 'en este anuncio tu artículo es tu foto tal cual: ningún modelo la redibuja, así que no hubo nada que comparar';
const ROL_RECORTE = 'revisa que tu artículo salga completo en la foto, antes de hacer el video';
const ROL_SIN_FOTO = 'lee lo que escribiste y aparta los datos que nos diste';
const equipoDe = (job) => {
  const tpl = plantillaPrevista(job), lista = [...EQUIPOS[tpl]];
  // Solo si el vendedor dio nombre o logo, y solo en el primer video: en un «Cambiar algo» el motor reutiliza la identidad
  // guardada y no emite esa nota (se quedaría «esperando» para siempre).
  if ((job.negocio || job.logo) && !job.cambio) lista.splice(1, 0, 'negocio');
  return lista.map((agente) => ({ agente, nombre: SIMPLE[agente][0], tipo: tipoDe(agente, tpl) }));
};
// A qué agente pertenece cada aviso de «estoy en esto» del motor (texto → agente), para marcarlo como «trabajando».
const QUIEN_PASO = [
  [/tu audio/i, 'oido'], [/Viendo tu foto|Leyendo lo que ofreces/i, 'analista'], [/Decidiendo cómo/i, 'director'],
  [/Escribiendo lo que va a decir/i, 'guionista'], [/datos inventados|nada que no dijiste/i, 'hechos'],
  [/mismo artículo|se vea igual|recorte de tu artículo|no lo haya cambiado/i, 'fidelidad'],
  [/al personaje (?:que|con)|Repitiendo al personaje|imagen del personaje/i, 'casting'], [/Grabando al personaje|Repitiendo la grabación/i, 'actor'],
  [/Escuchando lo que dijo/i, 'escucha'], [/foto de estudio/i, 'estudio'], [/Dándole movimiento/i, 'camarografo'], [/Preparando el lugar/i, 'escenografo'],
  [/Armando tu video/i, 'render'],
];
const SHOW_DETAIL = new Set(['analista', 'director', 'escenografo', 'estudio', 'fotografo']);
const clean = (s) => String(s || '').replace(/\s*\((?:[^()]*→[^()]*|reusado)\)/g, '').replace(/\s+/g, ' ').trim();
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
// Lo que sale en respuestas públicas no lleva errores crudos del proveedor ni las palabras del vendedor.
const safe = (s) => String(s || '').replace(/Motivo:\s[\s\S]*$/, 'Motivo: un fallo interno del servicio.').replace(/No pude medir:\s[\s\S]*$/, 'No pudimos medir el video.');
const safeNote = (b) => ({ ...b, hizo: b.agente === 'oido' ? 'Transcribimos tu audio.' : safe(b.hizo), porque: safe(b.porque) });
// Piezas que una nota puede traer para ENSEÑAR en la pantalla de espera (campo `ver` de la nota; lo pone el motor):
//   ver.guion        lo que dirá el personaje (ya revisado)           → paso.guion       texto corto
//   ver.veredicto    'pasa' | 'rechazado' (un revisor decidió)        → paso.veredicto
//   ver.revisa       agente cuyo trabajo se revisó ('guionista'…)     → paso.revisa      nombre para mostrar
//   ver.imagen       archivo del trabajo (lista blanca)               → paso.imagen      URL /files/<id>/vista/…  (la pone publicarPieza)
//   ver.comparacion  archivo del trabajo (lista blanca)               → paso.comparacion URL privada del dueño    (ídem)
// Nada más de `ver` sale, y de cada campo solo valores de la forma esperada.
const verTexto = (s, max) => { const t = String(s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : t; };
function piezasDe(ver) {
  const out = {};
  if (!ver || typeof ver !== 'object') return out;
  if (typeof ver.guion === 'string' && ver.guion.trim()) out.guion = verTexto(ver.guion, 320);
  if (ver.veredicto === 'pasa' || ver.veredicto === 'rechazado') out.veredicto = ver.veredicto;
  if (typeof ver.revisa === 'string' && Object.hasOwn(SIMPLE, ver.revisa)) out.revisa = SIMPLE[ver.revisa][0];
  return out;
}
function toPaso(ev, conFoto = true) {
  if (ev.type === 'paso') { const texto = clean(ev.texto), q = QUIEN_PASO.find(([re]) => re.test(texto)); return { tipo: 'paso', texto, ...(q ? { agente: q[1] } : {}) }; }
  ev = safeNote(ev);
  const rol = String(ev.rol || '');
  const [nombre, titulo] = SIMPLE[ev.agente] ? [SIMPLE[ev.agente][0], tituloDe(ev.agente, ev.hizo, conFoto)] : [rol.split(':')[0] || 'Agente', cap(clean(rol.split(':').slice(1).join(':')).replace(/\s*\([^()]*\)/g, '')) || 'Terminó su parte'];
  const p = { tipo: 'nota', agente: ev.agente, nombre, titulo, ok: ev.ok !== false, ...(esRecorte(ev) ? { parcial: true } : {}) };
  if (ev.ok === false || SHOW_DETAIL.has(ev.agente) || !SIMPLE[ev.agente]) {
    // Solo la primera frase: lo demás (conteos, medidas) se lee completo en «Cómo lo hicieron los agentes».
    const d = ev.ok === false ? clean(ev.hizo) : (/^.*?[.!?](?=\s|$)/.exec(clean(ev.hizo))?.[0] || clean(ev.hizo));
    p.detalle = d.length > 220 ? d.slice(0, 217).replace(/\s+\S*$/, '') + '…' : d;
  }
  return Object.assign(p, piezasDe(ev.ver));
}

// Archivos del trabajo que una nota puede pedir que se enseñen. Lista blanca por clave: nombre exacto (o patrón cerrado) y
// extensión; nunca la foto del vendedor sola ni nada fuera de la carpeta del intento. Se sirve una COPIA reducida en JPG
// (sin metadatos), con nombre nuestro, desde vista-<intento>/; el archivo original del motor no se expone.
//   privada: la imagen incluye la foto del vendedor (la comparación lado a lado) → solo con la llave del dueño.
const PIEZAS = {
  imagen: { re: /^personaje\.png$/, nombre: 'personaje', ancho: 480, privada: false },
  comparacion: { re: /^ugc\/[a-z]{3,12}_[1-9](?:_fid_\d\.\ds)?_lado_a_lado\.jpg$/, nombre: 'comparacion', ancho: 960, privada: true },
};
const VISTA_RE = /^(?:personaje|comparacion)-[1-9]\.jpg$/;
const MAX_PIEZAS = 9;
const vistaDir = (job) => path.join(jobDir(job.id), job.vista);
// Publica la pieza y, solo cuando el archivo ya existe, le pone su URL al paso (el cliente la ve en la siguiente consulta).
async function publicarPieza(job, vista, workDir, clave, rel, paso) {
  const def = PIEZAS[clave];
  if (!def || typeof rel !== 'string' || !def.re.test(rel)) return;
  const n = (job.piezas = (job.piezas || 0) + 1); // el número se aparta antes de esperar nada: dos piezas no comparten nombre
  if (n > MAX_PIEZAS) return;
  const nombre = `${def.nombre}-${n}.jpg`;
  try {
    const dir = path.join(jobDir(job.id), vista);
    await mkdir(dir, { recursive: true });
    await sharp(path.join(workDir, rel), { failOn: 'none', limitInputPixels: MAX_PIXELS }).rotate().resize({ width: def.ancho, withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toFile(path.join(dir, nombre));
  } catch { return; } // sin archivo no hay pieza: la nota se muestra igual, sin imagen
  if (job.vista !== vista || jobs.get(job.id) !== job) return; // el intento ya no es el vigente
  (job.vistas ||= {})[nombre] = def.privada ? 'dueno' : 'liga';
  paso[clave] = `/files/${job.id}/vista/${nombre}?v=${job.version}`;
  save(job);
}

// Resultado para el cliente: sin rutas del servidor, sin detalle interno ni diagnósticos (fact_check, fidelity, trace, plan, facts).
// Un rechazo no lleva video ni publicación: son textos y archivos que NO pasaron la revisión.
// Los videos con personaje ya traen voz: la sugerencia de música no debe sonar a «tu video va sin sonido».
const conVoz = (r) => r.template === 'ugc' || r.template === 'presentador';
const tipDeMusica = (s) => /^Ponle música/i.test(String(s.tip || ''));
function publicResult(job, r) {
  const v = `?v=${job.version}&r=2`; // r=2: tras la reparación del 12-dic, para que el navegador no use la copia vieja que guardó
  const base = `/files/${job.id}`;
  const entregable = r.entregable !== false;
  const out = {
    entregable,
    plantilla: r.template,
    video: entregable ? { url: `${base}/video.mp4${v}`, poster: `${base}/video.jpg${v}`, duracion: r.video?.duration, ancho: r.video?.width, alto: r.video?.height } : null,
    ...(entregable ? { publicacion_url: `${base}/publicacion.txt${v}` } : {}),
    publicacion: entregable ? r.publicacion || {} : {},
    sugerencias: (r.sugerencias || []).map((s) => ({ tip: conVoz(r) && tipDeMusica(s) ? 'Tu video ya trae voz. Si quieres, súmale música bajita al subirlo a tus redes (Reels y TikTok te dejan elegir una canción gratis ahí mismo)' : s.tip, why: s.why, ...(s.source ? { source: s.source } : {}) })),
    decisiones: entregable ? r.decisiones || [] : [],
    bitacora: (r.bitacora || []).filter((b) => !sobra(b, job.foto)).map(safeNote).map((b) => ({ agente: b.agente, nombre: (SIMPLE[b.agente] || [String(b.rol || '').split(':')[0]])[0], tipo: tipoDe(b.agente, r.template, b.hizo || ''),
      rol: b.agente === 'fidelidad' && SIN_COMPARAR.test(b.hizo || '') ? ROL_SIN_COMPARAR : esRecorte(b) ? ROL_RECORTE : b.agente === 'analista' && !job.foto ? ROL_SIN_FOTO : String(b.rol || '').split(':').slice(1).join(':').trim(), hizo: b.hizo, porque: b.porque, ok: b.ok !== false })),
    segundos: Math.round((r.ms_total || 0) / 1000),
  };
  if (!out.entregable) {
    const nums = (r.fact_check?.problems || []).map((x) => x.number ?? x).filter(Boolean);
    if (nums.length) {
      out.motivo = `El video traía ${nums.length > 1 ? 'unos números' : 'un número'} que tú no nos dijiste${nums.length ? ` (${nums.slice(0, 3).join(', ')})` : ''}. Preferimos no entregarte un anuncio con datos inventados.`;
      out.que_hacer = 'Vuelve a contarnos lo que vendes y escribe los números tal cual: el precio, la medida o lo que quieras que salga.';
    } else if (r.fact_check && r.fact_check.ok === false) {
      out.motivo = 'No pudimos comprobar que el anuncio dijera solo lo que tú nos contaste. Preferimos no entregarte un anuncio que afirme algo que no dijiste.';
      out.que_hacer = 'Vuelve a intentarlo en un momento. Si se repite, cuéntanos lo que vendes con frases cortas: qué es, en qué estado está y cuánto cuesta.';
    } else if (!job.foto) {
      out.motivo = 'El video no pasó nuestra revisión y preferimos no entregártelo así.';
      out.que_hacer = 'Vuelve a intentarlo en un momento; lo que escribiste sigue aquí.';
    } else {
      out.motivo = 'Al revisar el video, tu artículo no se veía igual que en tu foto. Preferimos no entregarte un anuncio que muestre algo distinto a lo que vendes.';
      out.que_hacer = 'Toma otra foto con buena luz, con el artículo completo y sin que lo tape nada, y vuelve a intentarlo.';
    }
  }
  return out;
}

function friendlyError(e, conFoto = true) {
  if (e instanceof HttpError) return e.message;
  const m = String(e?.message || e);
  // El motor marca como públicos (e.publico) los errores que escribió para la persona: se muestran tal cual, acotados.
  if (e?.publico === true && e.message) return m.length > 400 ? m.slice(0, 397).replace(/\s+\S*$/, '') + '…' : m;
  if (/VERTEX_API_KEY|VERTEX_KEY_REF|VERTEX_PROJECT|API key|PERMISSION_DENIED|UNAUTHENTICATED|\b40[13]\b/i.test(m)) return 'El servicio no está bien conectado en este momento. Ya es cosa nuestra; inténtalo más tarde.';
  if (/RESOURCE_EXHAUSTED|\b429\b|quota/i.test(m)) return 'Hay mucha gente haciendo videos ahorita. Espera un par de minutos y vuelve a intentarlo.';
  if (/tardó demasiado/.test(m)) return m;
  return conFoto ? ERROR_GENERICO : ERROR_GENERICO_SIN_FOTO;
}
const ERROR_GENERICO = 'Algo falló de nuestro lado mientras hacíamos tu video. Inténtalo otra vez; tu texto y tu foto siguen aquí.';
const ERROR_GENERICO_SIN_FOTO = 'Algo falló de nuestro lado mientras hacíamos tu video. Inténtalo otra vez; tu texto sigue aquí.';
// El mismo fallo, dicho para un cambio: ahí no se pierde nada y lo que sigue es pedir otro cambio.
const motivoCambio = (e) => { const m = friendlyError(e); return m === ERROR_GENERICO ? 'Algo falló de nuestro lado.' : m; };

// Espera que se corta si llega la cancelación (misma idea que src/cancel.mjs, sin cargar el motor en modo simulado).
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const t = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  const stop = () => { clearTimeout(t); reject(signal.reason); };
  signal?.addEventListener('abort', stop, { once: true });
});

// Resultado de ejemplo para el modo simulado. Es FICTICIO y lo dice: ningún modelo ve la foto ni el texto. Imita el camino
// REAL por defecto de la plantilla con personaje: guion, personaje con las manos vacías, una toma descartada por el revisor de la
// grabación, la toma buena y el video con la foto tal cual. La revisión con comparación lado a lado (el revisor del artículo
// rechazando a casting) solo existe cuando PEV_UGC_HOLD pone el artículo en manos del personaje: aquí sale solo con esa variable.
// El guion y la publicación de muestra se arman con lo que la persona escribió: nada de precios ni compromisos inventados.
// `_pasos`: avisos de «estoy en esto» que salen antes de la nota. `_archivos`: [ejemplo en server/simulado, destino en la carpeta de trabajo].
const SIM = 'Ejemplo simulado';
const ROL = {
  analista: 'Analista: mira tu foto, lee lo que escribiste y aparta los datos que nos diste', director: 'Director: decide el video y lo explica',
  guionista: 'Guionista: escribe lo que dice el personaje, solo con lo que nos confirmaste', hechos: 'Verificador de hechos: detiene cifras y afirmaciones que no nos dijiste',
  casting: 'Casting: crea la imagen de la persona que presenta el anuncio; no existe, la hacemos con IA', actor: 'Actuación: graba a esa persona diciendo el guion, con un modelo de video',
  escucha: 'Revisor de la grabación: escucha lo que de verdad se dijo y mira la imagen', render: 'Render: arma el video', fidelidad: 'Verificador de fidelidad: compara contra tu foto original',
  negocio: 'Identidad del negocio: pone el nombre y el logo que nos diste, tal cual',
};
const nota = (agente, hizo, porque, extra = {}) => ({ agente, rol: ROL[agente], hizo, porque, ...extra });
// Lo que la persona escribió a mano (el primer renglón; los datos de los chips van en el segundo), acotado y sin cortar palabras.
const recorte = (texto, max) => { const t = verTexto(String(texto || '').split('\n')[0], 400); return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t; };
function ejemploSimulado(conFoto, sellerText = '') {
  const dicho = recorte(sellerText, 120) || 'Aquí va lo que nos cuentes.';
  const guion = `${dicho} (Guion simulado: repite lo que escribiste.)`;
  const personaje = { ver: { imagen: 'personaje.png' }, _archivos: [['personaje.jpg', 'personaje.png']] };
  const grabar = { _pasos: ['Grabando al personaje (esto es lo que más tarda)…'] }, oir = { _pasos: ['Escuchando lo que dijo para comprobarlo…'] };
  const bitacora = [
    nota('analista', `${SIM}: no analizamos ${conFoto ? 'tu foto' : 'tu texto'}.`, 'El modo simulado sirve para ver la interfaz sin gastar.', { _pasos: [conFoto ? 'Viendo tu foto…' : 'Leyendo lo que ofreces…'] }),
    nota('guionista', `${SIM}. Guion: «${guion}»`, 'Sin modelos: el guion de muestra repite tus palabras.', { _pasos: ['Decidiendo cómo presentarlo…', 'Escribiendo lo que va a decir…'], ver: { guion } }),
    nota('hechos', `${SIM}: así se ve cuando el guion pasa la revisión de datos.`, 'Sin modelos.', { ok: true, ver: { veredicto: 'pasa', revisa: 'guionista' } }),
    nota('director', `${SIM}: usamos un plan de muestra.`, 'Sin modelos.'),
    ...(conFoto && HOLD_ON ? [
      nota('casting', `${SIM}: primer intento, con el personaje sosteniendo el artículo.`, 'Sin modelos.', { _pasos: ['Creando al personaje con tu artículo…'] }),
      nota('fidelidad', `${SIM}: en esa imagen el artículo ya no era el de la foto, así que no se usa.`, 'Regla: un modelo solo puede redibujar el artículo si se comprueba contra la foto original que es el mismo.',
        { ok: false, ver: { veredicto: 'rechazado', revisa: 'casting', comparacion: 'ugc/cuadro_1_lado_a_lado.jpg' }, _archivos: [['comparacion.jpg', 'ugc/cuadro_1_lado_a_lado.jpg']] }),
    ] : []),
    nota('casting', `${SIM}: personaje de muestra, con las manos vacías.`, 'Sin modelos.', { _pasos: ['Creando al personaje que lo presenta…'], ...personaje }),
    nota('actor', `${SIM}: no grabamos nada.`, 'Sin modelos.', grabar),
    nota('escucha', `${SIM}: así se ve cuando una toma no dice lo que revisamos y la descartamos.`, 'Sin modelos.', { ok: false, ...oir, ver: { veredicto: 'rechazado', revisa: 'actor' } }),
    nota('actor', `${SIM}: segunda toma de muestra.`, 'Sin modelos.', { _pasos: ['Repitiendo la grabación…'] }),
    nota('escucha', `${SIM}: así se ve cuando lo dicho coincide con el guion.`, 'Sin modelos.', { ok: true, ...oir, ver: { veredicto: 'pasa', revisa: 'actor' } }),
    nota('render', `${SIM}: entregamos un video de muestra del repositorio.`, 'Sin render.', { _pasos: ['Armando tu video…'] }),
    ...(conFoto ? [nota('fidelidad', `${SIM}: en un video real con personaje aquí no se compara nada (fidelidad por construcción): el artículo que sale es tu foto tal cual.`, 'El video de muestra no es de tu artículo.', { ok: true, ver: { veredicto: 'pasa', revisa: 'render' } })] : []),
  ];
  const aviso = `Este es un resultado de ejemplo: en modo simulado no hacemos un video con ${conFoto ? 'tu foto' : 'tu texto'}.`;
  const listing = { marketplace_title: `${recorte(sellerText, 60) || 'Tu anuncio'} (ejemplo simulado)`, marketplace_description: `${dicho}\n\n${aviso}`, whatsapp_message: `${dicho} (Ejemplo simulado.)` };
  return {
    entregable: true, bitacora,
    sugerencias: [{ tip: 'Di dónde entregas', why: 'Es de lo primero que pregunta quien quiere comprar.' }, { tip: 'Ponle música al subirlo a tus redes (Reels y TikTok te dejan elegir una canción gratis ahí mismo)', why: 'En modo simulado es solo una muestra de cómo se ve una sugerencia.' }],
    plan: { listing, decisions: ['Modo simulado: estas decisiones son de ejemplo; ningún modelo vio tu foto ni tu texto.'] },
    fact_check: { ok: true, problems: [] }, fidelity: { ok: true }, video: {}, trace: [],
  };
}

// Modo simulado: reproduce pasos y resultado sin llamar al motor ni gastar. Por defecto, el ejemplo de arriba (plantilla con
// personaje); con PEV_FAKE_DIR, el resultado guardado en esa carpeta (si no tiene result.json, el ejemplo con el video del repo).
// «simular sordo»: ignora la cancelación, como un paso del motor que no se puede cortar a la mitad.
async function fakeRun({ sellerText, imagePath, template, workDir, feedback, negocio, onEvent, signal }) {
  if (/\bsimular sordo\b/i.test(sellerText)) signal = undefined;
  const conFoto = !!imagePath, tpl = plantillaPrevista({ plantilla: template, foto: conFoto });
  const guardado = !!FAKE_DIR && (await exists(path.join(FAKE_DIR, 'result.json')));
  const ejemplos = path.join(WEB_DIR, 'ejemplos');
  // Video de muestra del repo, con persona y voz como el real: con foto, el de las velas; sin foto, el de las clases de inglés.
  // (velas.mp4, sin persona, queda de respaldo si faltaran.)
  const muestra = conFoto ? 'neg-vela' : 'neg-ingles', base = (await exists(path.join(ejemplos, `${muestra}.mp4`))) ? muestra : 'velas';
  const src = guardado ? { video: path.join(FAKE_DIR, 'video.mp4'), poster: path.join(FAKE_DIR, 'video.jpg'), pub: path.join(FAKE_DIR, 'publicacion.txt') }
    : { video: path.join(ejemplos, `${base}.mp4`), poster: path.join(ejemplos, `${base}.jpg`), pub: null };
  const r = guardado ? JSON.parse(await readFile(path.join(FAKE_DIR, 'result.json'), 'utf8')) : ejemploSimulado(conFoto, sellerText);
  const logs = { analista: 'Viendo tu foto…', director: 'Decidiendo cómo presentarlo…', hechos: 'Revisando que no haya datos inventados…', escenografo: 'Preparando el lugar…', render: 'Armando tu video…', fidelidad: 'Midiendo que tu artículo se vea igual que en la foto…' };
  const notes = r.bitacora || [];
  // Con nombre o logo del negocio, el ejemplo también enseña ese paso (después del analista, como en el motor).
  if (!guardado && negocio) notes.splice(1, 0, nota('negocio', `${SIM}: en un video real aquí se ponen tu nombre y tu logo tal cual; el video de muestra no los lleva.`, 'Sin modelos: nombre y logo no pasan por ninguna IA.'));
  r.bitacora = notes.map(({ _pasos, _archivos, ...n }) => n);
  const step = FAKE_MS / (notes.length || 1);
  // Un error que el motor escribió para la persona (e.publico): debe llegar tal cual.
  if (/\bsimular error publico\b/i.test(sellerText + ' ' + (feedback || ''))) { await sleep(step, signal); throw Object.assign(new Error('No pudimos hacer el video con el personaje (ejemplo simulado). Vuelve a intentarlo en un momento o sube una foto de lo que ofreces.'), { publico: true }); }
  if (/\bsimular error\b/i.test(sellerText + ' ' + (feedback || ''))) { await sleep(step, signal); throw new Error('error simulado'); }
  // Rechazo de hechos: el motor sale antes de hacer video (resultado válido sin MP4).
  if (/\bsimular rechazo\b/i.test(sellerText + ' ' + (feedback || ''))) { await sleep(step, signal); return { ...r, entregable: false, video: null, fidelity: { ok: null, omitida: true }, fact_check: { ok: false, problems: [{ number: '3', text: '$3' }] }, template: 'producto', publicacion: {}, decisiones: [], ms_total: FAKE_MS }; }
  let last;
  for (const { _pasos, _archivos, ...n } of notes) {
    for (const texto of _pasos || (logs[n.agente] && last !== n.agente ? [logs[n.agente]] : [])) onEvent({ type: 'paso', texto });
    last = n.agente;
    await sleep(step, signal);
    // Los archivos que la nota enseña quedan en la carpeta de trabajo, como los dejaría el motor.
    for (const [de, a] of _archivos || []) { await mkdir(path.dirname(path.join(workDir, a)), { recursive: true }); await (a.endsWith('.png') ? sharp(path.join(SIM_DIR, de)).png().toFile(path.join(workDir, a)) : copyFile(path.join(SIM_DIR, de), path.join(workDir, a))); }
    onEvent({ type: 'nota', ...n });
  }
  await copyFile(src.video, path.join(workDir, 'video.mp4'));
  await copyFile(src.poster, path.join(workDir, 'video.jpg')).catch(() => {});
  if (src.pub) await copyFile(src.pub, path.join(workDir, 'publicacion.txt')).catch(() => {});
  const out = { ...r, template: tpl, publicacion: { titulo: r.plan.listing.marketplace_title, descripcion: r.plan.listing.marketplace_description, whatsapp: r.plan.listing.whatsapp_message }, decisiones: r.plan.decisions || [], ms_total: FAKE_MS };
  if (/\bsimular no entregable\b/i.test(sellerText + ' ' + (feedback || ''))) { out.entregable = false; out.fidelity = { ok: false }; } // rechazo de fidelidad: el MP4 queda en la carpeta de trabajo
  if (/\bsimular fallo interno\b/i.test(sellerText)) out.bitacora = [...r.bitacora, { agente: 'estudio', rol: 'Fotógrafo de estudio: simulado', hizo: 'El camino de foto de estudio falló; uso el respaldo.', porque: 'Motivo: Proveedor 403: {"proyecto":"proyecto-ficticio-000"}', ok: false }];
  return out;
}

async function ensureExtras(dir, r) {
  // Póster del video (si el motor no lo dejó) y texto de la publicación (el presentador puede no escribirlo).
  const video = path.join(dir, 'video.mp4');
  if (r.video?.path && path.resolve(r.video.path) !== video && (await exists(r.video.path))) await copyFile(r.video.path, video).catch(() => {});
  if (!(await exists(path.join(dir, 'video.jpg'))) && r.video?.poster && (await exists(r.video.poster))) await copyFile(r.video.poster, path.join(dir, 'video.jpg')).catch(() => {});
  if (!(await exists(path.join(dir, 'publicacion.txt'))) && r.publicacion?.titulo) {
    const tips = (r.sugerencias || []).map((t) => `• ${t.tip}. ${t.why}`).join('\n');
    await writeFile(path.join(dir, 'publicacion.txt'), `${r.publicacion.titulo}\n\n${r.publicacion.descripcion}\n${tips ? `\n— Para que rinda más —\n${tips}\n` : ''}`);
  }
}

// Archivos del trabajo que NO son estado del motor (no se copian a la carpeta de un intento nuevo).
const NO_MOTOR = new Set(['job.json', 'foto.jpg', 'logo.png', 'aprobado', 'intentos']);
const noEsMotor = (name) => NO_MOTOR.has(name) || name.startsWith('trabajo-') || name.startsWith('vista-');

// Un intento = una corrida del motor para una versión. Corre en su propia carpeta (intentos/<n>), con una señal de
// cancelación. Solo si termina y sigue siendo el intento vigente se publica; si vence, se cancela, su carpeta se borra y
// el cupo no se suelta hasta que el motor de verdad paró (o pasa PEV_ABORT_GRACE_MS). Un intento viejo nunca toca al nuevo.
async function work(job) {
  const dir = jobDir(job.id);
  const intento = `${job.version}-${randomBytes(4).toString('hex')}`;
  const tmp = path.join(dir, 'intentos', intento);
  // Piezas para la pantalla de espera: cada intento publica las suyas en su propia carpeta; las del intento anterior se retiran.
  const vista = `vista-${intento}`, vistaVieja = job.vista;
  job.status = 'trabajando'; job.inicio = Date.now(); job.pasos = []; job.intento = intento; job.vista = vista; job.vistas = {}; job.piezas = 0;
  save(job);
  if (vistaVieja) await rm(path.join(dir, vistaVieja), { recursive: true, force: true }).catch(() => {});
  const vigente = () => job.intento === intento && jobs.get(job.id) === job;
  const onEvent = (ev) => {
    if (!vigente()) return;
    try {
      if (ev.type === 'nota' && sobra(ev, job.foto)) return; // sin foto no hay «revisor de tu artículo»
      const paso = { ...toPaso(ev, job.foto), t: Date.now() - job.inicio };
      job.pasos.push(paso);
      if (ev.type === 'nota' && ev.ver && typeof ev.ver === 'object') for (const clave of Object.keys(PIEZAS)) if (ev.ver[clave]) publicarPieza(job, vista, tmp, clave, ev.ver[clave], paso).catch(() => {});
    } catch { /* un evento raro no tumba el trabajo */ }
  };
  const retirarVista = () => (job.vista === vista ? null : rm(path.join(dir, vista), { recursive: true, force: true }).catch(() => {})); // solo si ya la reemplazó otro intento
  const imagePath = job.foto ? path.join(dir, 'foto.jpg') : undefined;
  const ac = new AbortController();
  let timer, run, vencido = false;
  const reg = { estado: 'error' }; // lo que se anota en el registro de uso al terminar
  try {
    await mkdir(tmp, { recursive: true });
    // «Cambiar algo» parte del estado del motor de la última versión terminada (análisis, cambios acumulados, recorte).
    if (job.cambio) {
      const prev = workDirOf(job);
      for (const name of await readdir(prev).catch(() => [])) if (job.trabajo || !noEsMotor(name)) await cp(path.join(prev, name), path.join(tmp, name), { recursive: true });
    }
    // Identidad del negocio: va en el primer video; en un cambio el motor usa la que guardó con el análisis.
    const negocio = !job.cambio && (job.negocio || job.logo) ? { nombre: job.negocio || '', logoPath: job.logo ? path.join(dir, 'logo.png') : undefined } : undefined;
    const args = { sellerText: job.texto, imagePath, workDir: tmp, template: job.plantilla, feedback: job.cambio || undefined, negocio, onEvent, signal: ac.signal };
    run = FAKE ? fakeRun(args) : (await import('../src/job.mjs')).runJob(args);
    run.catch(() => {}); // si vence, su rechazo posterior ya no le importa a nadie
    const r = await Promise.race([run, new Promise((_, rej) => { timer = setTimeout(() => { vencido = true; const e = new Error('El video tardó demasiado y lo detuvimos. Vuelve a intentarlo, por favor.'); ac.abort(e); rej(e); }, JOB_TIMEOUT_MS); })]);
    clearTimeout(timer);
    await ensureExtras(tmp, r);
    if (!(await exists(path.join(tmp, 'video.mp4'))) && r.entregable !== false) throw new Error('el motor no dejó video.mp4');
    if (!vigente()) throw new Error('intento reemplazado por uno más nuevo');
    try { Object.assign(reg, { plantilla: r.template, variante: r.video?.variant, guion: r.ugc?.guion || r.plan?.guion, publicacion: r.publicacion, consejos: (r.sugerencias || []).map((x) => x.tip), costoUsd: r.costo_usd, tomas: (r.trace || []).filter((t) => /veo|clip|video/i.test(String(t.step || t.agente || t.model || ''))).length || undefined, estado: r.entregable === false ? 'no_entregable' : 'listo' }); } catch { reg.estado = r.entregable === false ? 'no_entregable' : 'listo'; } // el registro nunca tumba un video bueno
    if (r.entregable === false && job.previa) {
      // El cambio no pasó la revisión: no se publica nada de este intento (su carpeta se borra abajo) y sigue la versión anterior.
      restaurar(job, publicResult(job, r).motivo);
    } else {
      // Publicación: la carpeta del intento pasa a ser la carpeta de trabajo vigente y, si es entregable, sus salidas se aprueban.
      const anterior = job.trabajo, nueva = `trabajo-${intento}`;
      await rename(tmp, path.join(dir, nueva));
      job.trabajo = nueva;
      if (anterior) await rm(path.join(dir, anterior), { recursive: true, force: true });
      job.resultado = publicResult(job, r);
      if (job.resultado.entregable) await approve(job); // solo lo aprobado pasa a la carpeta que se sirve
      job.status = job.resultado.entregable ? 'listo' : 'no_entregable';
      job.previa = undefined;
    }
    console.log(`[job ${job.id}] ${job.status} en ${Math.round((Date.now() - job.inicio) / 1000)} s · costo ${r.costo_usd ?? '?'} USD`);
  } catch (e) {
    clearTimeout(timer);
    console.error(`[job ${job.id}] error:`, e?.stack || e);
    reg.estado = 'error'; reg.error = friendlyError(e, job.foto);
    if (vigente()) {
      if (job.previa && (await exists(path.join(approvedDir(job.id), 'video.mp4')))) restaurar(job, motivoCambio(e)); // falló un cambio: sigue el video anterior
      else {
        job.previa = undefined;
        job.status = 'error';
        job.error = friendlyError(e, job.foto);
        await withdraw(job).catch(() => {});
      }
    }
  } finally {
    if (vigente()) { job.fin = Date.now(); job.intento = null; save(job); }
    // Registro de uso (opcional, nunca bloquea): encargo y resultado, sin foto ni video.
    registrarTrabajo({ ...reg, id: job.id, version: job.version, tipo: job.cambio ? 'cambio' : 'nuevo', conFoto: job.foto, conNegocio: !!job.negocio, conLogo: !!job.logo, encargo: job.texto, cambio: job.cambio, segundos: Math.round((Date.now() - job.inicio) / 1000), simulado: FAKE }).catch(() => {});
  }
  // El trabajo ya contestó; falta asegurarse de que el motor paró antes de soltar el cupo y borrar su carpeta.
  if (vencido && run) {
    vencidosVivos++;
    let paro = false, espera;
    await Promise.race([run.then(() => {}, () => {}).then(() => { paro = true; }), new Promise((r) => { espera = setTimeout(r, ABORT_GRACE_MS); })]);
    clearTimeout(espera);
    vencidosVivos--;
    if (!paro) {
      // Sigue vivo (un paso que no se puede cortar): se suelta el cupo para no bloquear el servicio, pero queda dicho.
      console.error(`[job ${job.id}] el intento ${intento} venció y NO ha parado tras ${Math.round(ABORT_GRACE_MS / 1000)} s; puede seguir consumiendo. Su carpeta se borra cuando termine.`);
      run.then(() => {}, () => {}).then(() => rm(tmp, { recursive: true, force: true }).catch(() => {})).then(retirarVista);
      return;
    }
  }
  await rm(tmp, { recursive: true, force: true }).catch(() => {});
  await retirarVista();
  await rmdir(path.join(dir, 'intentos')).catch(() => {}); // solo si quedó vacía
}

function pump() {
  while (running < CONCURRENCY && queue.length) {
    const job = jobs.get(queue.shift());
    if (!job) continue;
    running++;
    work(job).finally(() => { running--; pump(); });
  }
}
function enqueue(job) {
  job.status = 'en_cola'; job.pasos = []; job.error = undefined; job.vistas = {}; // las piezas de la versión anterior dejan de servirse
  queue.push(job.id);
  save(job);
  pump();
}

// ---------- rutas de la API ----------
// Admisión ANTES de leer el cuerpo (hasta 17 MB) y de normalizar la foto: lo que de todos modos se va a rechazar
// (código equivocado, fila llena, cuota del día agotada, demasiadas subidas a la vez) no ocupa memoria ni CPU.
// Sin código de acceso, un tope por conexión evita que una sola persona se acabe el cupo del día (PEV_MAX_JOBS_IP; sin la variable no aplica).
const porIp = +process.env.PEV_MAX_JOBS_IP > 0 ? tope(+process.env.PEV_MAX_JOBS_IP, 86400000) : null;
async function createJob(req, res) {
  const cab = req.headers['x-access-code'];
  if (ACCESS_CODE && cab !== undefined) exigirCodigo(req, cab);
  if (queue.length >= 20 || subiendo >= MAX_UPLOADS) throw new HttpError(503, 'Hay mucha gente haciendo videos ahorita. Espera unos minutos y vuelve a intentarlo.');
  if (cuota.agotada()) throw new HttpError(429, SIN_CUOTA);
  if (porIp && !porIp(ipDe(req))) throw new HttpError(429, 'Ya hiciste varios videos hoy desde esta conexión. Vuelve a intentarlo mañana.');
  subiendo++;
  try { return await admitir(req, res); } finally { subiendo--; }
}
async function admitir(req, res) {
  const ct = String(req.headers['content-type'] || '');
  const isJson = ct.includes('application/json');
  const body = await readBody(req, isJson ? 20.5 * 1024 * 1024 : MAX_PHOTO + MAX_LOGO + 512 * 1024);
  let texto, plantilla, codigo, fotoBuf, negocio, logoBuf;
  const token = randomBytes(18).toString('hex');
  if (isJson) {
    const j = leerObjeto(body);
    ({ texto, plantilla, codigo, negocio } = j);
    if (negocio && typeof negocio === 'object') negocio = negocio.nombre;
    if (j.logo) {
      const m = /^data:([^;,]+)?(?:;[^,]*)?,(.*)$/s.exec(String(j.logo));
      if (m && m[1] && !/^image\/(png|jpe?g|webp)$/i.test(m[1])) throw new HttpError(400, 'Ese logo no lo podemos usar. Súbelo como imagen PNG o JPG, o quítalo.');
      logoBuf = Buffer.from(m ? m[2] : String(j.logo), 'base64');
    }
    const foto = j.foto || j.foto_base64; // el panel de Deska la manda como foto_base64
    if (foto) {
      const m = /^data:([^;,]+)?(?:;[^,]*)?,(.*)$/s.exec(String(foto));
      if (m && m[1] && !m[1].startsWith('image/')) throw new HttpError(400, 'Eso no parece una foto. Sube una imagen (JPG o PNG).');
      fotoBuf = Buffer.from(m ? m[2] : String(foto), 'base64');
    }
  } else if (ct.includes('multipart/form-data')) {
    const { campos, archivos } = parseMultipart(body, ct);
    ({ texto, plantilla, codigo, negocio } = campos);
    const l = archivos.logo;
    if (l) {
      if (l.type && !/^image\/(png|jpe?g|webp)$/.test(l.type) && l.type !== 'application/octet-stream') throw new HttpError(400, 'Ese logo no lo podemos usar. Súbelo como imagen PNG o JPG, o quítalo.');
      logoBuf = l.data;
    }
    const f = archivos.foto;
    if (f) {
      if (f.type && !f.type.startsWith('image/') && f.type !== 'application/octet-stream') throw new HttpError(400, 'Eso no parece una foto. Sube una imagen (JPG o PNG).');
      fotoBuf = f.data;
    }
  } else throw new HttpError(415, 'No pudimos leer lo que enviaste. Inténtalo otra vez.');

  exigirCodigo(req, req.headers['x-access-code'] || codigo);
  // `texto` es texto (no un objeto ni una lista) y dice algo: al menos una letra (solo emojis o signos no es un encargo).
  if (texto != null && typeof texto !== 'string') throw new HttpError(400, 'No pudimos leer lo que enviaste. Inténtalo otra vez.');
  texto = String(texto || '').trim();
  if (texto.length >= 8 && !/\p{L}/u.test(texto)) throw new HttpError(400, 'Cuéntanos con palabras qué vendes y, si quieres, cuánto cuesta.');
  if (texto.length < 8) throw new HttpError(400, 'Cuéntanos un poquito más: qué vendes y, si quieres, cuánto cuesta.');
  if (texto.length > MAX_TEXT) throw new HttpError(400, 'El texto es muy largo. Déjalo en lo más importante (unas 300 palabras).');
  plantilla = ['auto', 'producto', 'presentador', 'ugc'].includes(plantilla) ? plantilla : 'auto';
  if (fotoBuf && !fotoBuf.length) fotoBuf = undefined;
  if (logoBuf && !logoBuf.length) logoBuf = undefined;
  negocio = cleanNombre(typeof negocio === 'string' ? negocio : '');
  if (logoBuf && logoBuf.length > MAX_LOGO) throw new HttpError(413, 'El logo pesa demasiado. El máximo es 2 MB; prueba con una imagen más ligera o quítalo.');
  if (!SERVICIOS && (!fotoBuf || plantilla === 'presentador')) { if (!fotoBuf) throw new HttpError(400, 'Nos falta la foto de lo que vendes. Tómale una y vuelve a intentarlo.'); plantilla = 'producto'; }
  if (plantilla === 'producto' && !fotoBuf) throw new HttpError(400, 'Para ese tipo de video necesitamos una foto de lo que vendes.');
  if (queue.length >= 20) throw new HttpError(503, 'Hay mucha gente haciendo videos ahorita. Espera unos minutos y vuelve a intentarlo.');

  const id = randomBytes(12).toString('hex');
  await mkdir(jobDir(id), { recursive: true });
  try {
    if (fotoBuf) await normalizePhoto(fotoBuf, path.join(jobDir(id), 'foto.jpg'));
    if (logoBuf) await normalizeLogo(logoBuf, path.join(jobDir(id), 'logo.png')); // archivo de trabajo: /files nunca lo sirve; solo sale dentro del video
    spendDaily();
  } catch (e) { await rm(jobDir(id), { recursive: true, force: true }); throw e; }
  const job = { id, creado: Date.now(), texto, plantilla, foto: !!fotoBuf, ...(negocio ? { negocio } : {}), ...(logoBuf ? { logo: true } : {}), version: 1, cambios: 0, status: 'en_cola', pasos: [], aprobada: null, token_hash: hashToken(token) };
  jobs.set(id, job);
  enqueue(job);
  json(res, 201, { id, token }); // token: llave privada del dueño; la liga para compartir no la lleva
}

function jobView(job) {
  const out = { id: job.id, status: job.status, pasos: job.pasos || [], version: job.version, con_foto: job.foto };
  if (job.status === 'en_cola' || job.status === 'trabajando') out.equipo = equipoDe(job); // quién va a trabajar (aditivo; la pantalla de espera)
  if (job.status === 'en_cola') out.posicion = queue.indexOf(job.id) + 1 + running; // cuántos van antes, contando los que ya se están haciendo, + 1
  if (job.status === 'trabajando') out.segundos = Math.round((Date.now() - job.inicio) / 1000);
  if (job.resultado && (job.status === 'listo' || job.status === 'no_entregable')) out.resultado = job.resultado;
  if (job.status === 'error') out.error = job.error;
  return out;
}

async function changeJob(req, res, job) {
  const body = await readBody(req, 64 * 1024, 'El cambio es muy largo. Dínoslo en una o dos frases.');
  const j = leerObjeto(body);
  exigirCodigo(req, req.headers['x-access-code'] || j.codigo); // un cambio también gasta
  // Editar es privado: la liga de lectura (el id) no basta si se exige la llave; una llave equivocada nunca pasa.
  const owner = ownerState(job, req.headers['x-owner-token'] || j.token);
  if (owner === 'invalido' || (owner === 'ausente' && OWNER_REQUIRED)) throw new HttpError(403, 'Solo quien hizo este video puede pedirle cambios. Ábrelo desde el mismo teléfono o navegador donde lo hiciste.');
  if (j.texto != null && typeof j.texto !== 'string') throw new HttpError(400, 'No pudimos leer lo que enviaste. Inténtalo otra vez.');
  const texto = String(j.texto || '').trim();
  if (texto.length < 3 || !/\p{L}/u.test(texto)) throw new HttpError(400, 'Dinos qué le cambiamos. Por ejemplo: «ponle el precio más grande».');
  if (texto.length > 600) throw new HttpError(400, 'El cambio es muy largo. Dínoslo en una o dos frases.');
  if (job.status === 'en_cola' || job.status === 'trabajando') throw new HttpError(409, 'Todavía estamos trabajando en tu video. Espera a que terminemos para pedir un cambio.');
  if (job.status === 'error') throw new HttpError(409, 'Ese video no se pudo terminar, así que no hay nada que cambiarle. Empieza uno nuevo, por favor.');
  if (job.cambios >= MAX_CHANGES) throw new HttpError(429, 'Ya hicimos varios cambios a este video. Empieza uno nuevo, por favor.');
  spendDaily();
  // De aquí a que el trabajo queda «en cola» no hay ninguna espera (await): dos peticiones a la vez no pasan las dos la
  // revisión de estado de arriba. Lo que sí espera (retirar la versión anterior) va después de marcarlo como ocupado.
  // Mientras se rehace no se sirve ningún video (status deja de ser 'listo'), pero la versión aprobada se guarda: si el cambio
  // falla, vuelve a servirse (restaurar). Sin versión aprobada que conservar (venía de un rechazo), se retira como antes.
  const conservar = job.status === 'listo' && job.aprobada != null && job.resultado?.entregable && job.resultado.video;
  if (conservar) { const { cambio_fallido, ...resultado } = job.resultado; job.previa = { version: job.aprobada, resultado, cambio: job.cambio }; }
  else job.previa = undefined;
  job.cambios++; job.version++; job.cambio = texto; job.resultado = undefined;
  job.status = 'en_cola';
  if (!conservar) await withdraw(job);
  enqueue(job);
  json(res, 202, { id: job.id });
}

// ---------- archivos ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8' };

async function sendFile(req, res, file, headers = {}) {
  let st; try { st = await stat(file); } catch { st = null; }
  if (!st || !st.isFile()) return json(res, 404, { error: 'No encontramos ese archivo.' });
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Last-Modified': st.mtime.toUTCString(), ...headers };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  let start = 0, end = st.size - 1, status = 200;
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = +range[1]; if (range[2]) end = Math.min(+range[2], st.size - 1); }
    else { start = Math.max(0, st.size - +range[2]); }
    if (start > end || start >= st.size) { res.writeHead(416, { ...base, 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    status = 206; base['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  base['Content-Length'] = end - start + 1;
  res.writeHead(status, base);
  if (req.method === 'HEAD' || st.size === 0) return res.end();
  createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
}

// Solo salidas aprobadas. La foto original del vendedor (foto.jpg) es archivo de trabajo: ningún cliente la pide y no se sirve.
const JOB_FILES = Object.fromEntries(OUTPUTS.map((f) => [f, f]));

// Eventos que la página puede mandar al registro de uso, con un tope por minuto para que nadie lo llene de basura.
const EVENTOS = new Set(['visita', 'foto_elegida', 'envio', 'descarga', 'compartir', 'copia', 'cambio', 'escuchar_ejemplo', 'tus_videos']);
const MAX_EVENTOS_MIN = +(process.env.PEV_MAX_EVENTOS_MIN || 240);
let ventanaEventos = 0, eventosEnVentana = 0;
const eventosPorIp = tope(+(process.env.PEV_MAX_EVENTOS_IP_MIN || 30), 60000);
function eventoPermitido(req) {
  if (!eventosPorIp(ipDe(req))) return false;
  const v = Math.floor(Date.now() / 60000);
  if (v !== ventanaEventos) { ventanaEventos = v; eventosEnVentana = 0; }
  return registroActivo() && ++eventosEnVentana <= MAX_EVENTOS_MIN;
}

async function route(req, res) {
  let url, p;
  try { url = new URL(req.url, 'http://x'); p = decodeURIComponent(url.pathname); } catch { throw new HttpError(400, 'Esa dirección no es válida.'); }
  const isApi = p.startsWith('/api/') || p.startsWith('/files/');
  if (req.method === 'OPTIONS' && isApi) { res.writeHead(204, CORS); return res.end(); }

  if (p === '/api/health' && req.method === 'GET') {
    return json(res, 200, { ok: true, simulado: FAKE, requiere_codigo: !!ACCESS_CODE, servicios: SERVICIOS, en_cola: queue.length, trabajando: running,
      vencidos_vivos: vencidosVivos, subiendo, errores_guardado: guardar.errores,
      cuota: { fecha: cuota.fecha(), usados: cuota.usados(), max: MAX_PER_DAY, duracion: 'disco de DATA_DIR: sobrevive a reinicios y, con volumen persistente, también a los despliegues' } });
  }
  if (p === '/api/acceso' && req.method === 'POST') {
    const body = await readBody(req, 4096, 'Ese código es demasiado largo. Revísalo e inténtalo otra vez.');
    let j = {}; try { j = JSON.parse(body.toString('utf8')); } catch { /* vacío */ }
    if (!j || typeof j !== 'object') j = {};
    exigirCodigo(req, req.headers['x-access-code'] || j.codigo);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/evento' && req.method === 'POST') {
    // Señales anónimas de uso (visita, descarga, copia…). Sin IP ni datos personales; si no hay registro configurado, no hace nada.
    const body = await readBody(req, 2048, 'Eso es demasiado largo.');
    let j = {}; try { j = JSON.parse(body.toString('utf8')); } catch { /* vacío */ }
    if (!j || typeof j !== 'object' || !EVENTOS.has(j.tipo) || !eventoPermitido(req)) return vacio(res);
    const ua = String(req.headers['user-agent'] || '');
    let origen = ''; try { origen = j.origen ? new URL(String(j.origen)).hostname : ''; } catch { /* sin origen */ }
    registrarEvento({ tipo: j.tipo, jobId: isId(String(j.job || '')) ? j.job : undefined, visita: /^[a-z0-9]{8,40}$/.test(String(j.visita || '')) ? j.visita : undefined, dispositivo: /Mobi|Android|iPhone/i.test(ua) ? 'movil' : ua ? 'escritorio' : 'otro', origen }).catch(() => {});
    return vacio(res);
  }
  if (p === '/api/jobs' && req.method === 'POST') return createJob(req, res);
  let m = /^\/api\/jobs\/([^/]+)(\/cambio)?$/.exec(p);
  if (m) {
    const job = isId(m[1]) ? await loadJob(m[1]) : null;
    if (!job) throw new HttpError(404, 'No encontramos ese video. Puede que ya se haya borrado (los guardamos un día).');
    if (!m[2] && req.method === 'GET') return json(res, 200, jobView(job));
    if (m[2] && req.method === 'POST') return changeJob(req, res, job);
    throw new HttpError(405, 'Eso no se puede hacer aquí.');
  }
  if (p.startsWith('/api/')) throw new HttpError(404, 'No existe esa dirección.');

  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Eso no se puede hacer aquí.');
  // Piezas intermedias: solo nombres nuestros, solo las que este trabajo publicó en su intento vigente, y las que incluyen la
  // foto del vendedor (comparaciones) solo con la llave del dueño (cabecera X-Owner-Token). Cualquier otra cosa: 404.
  m = /^\/files\/([^/]+)\/vista\/([^/]+)$/.exec(p);
  if (m) {
    const job = isId(m[1]) && VISTA_RE.test(m[2]) ? await loadJob(m[1]) : null;
    const tipo = job?.vista && job.vistas && Object.hasOwn(job.vistas, m[2]) ? job.vistas[m[2]] : null;
    const v = url.searchParams.get('v');
    if (!tipo || (v !== null && v !== '' && v !== String(job.version)) || (tipo !== 'liga' && ownerState(job, req.headers['x-owner-token']) !== 'dueno')) throw new HttpError(404, 'No encontramos ese archivo.');
    return sendFile(req, res, path.join(vistaDir(job), m[2]), { ...CORS, 'Cache-Control': tipo === 'liga' ? 'private, max-age=3600' : 'private, no-store' });
  }
  m = /^\/files\/([^/]+)\/([^/]+)$/.exec(p);
  if (m) {
    const name = Object.hasOwn(JOB_FILES, m[2]) ? JOB_FILES[m[2]] : null; // «constructor», «__proto__»… no son archivos
    if (!isId(m[1]) || !name) throw new HttpError(404, 'No encontramos ese archivo.');
    // Solo la versión aprobada vigente: ni un video rechazado, ni uno en cola o a medio rehacer, ni una versión que ya se cambió.
    const job = await loadJob(m[1]);
    const v = url.searchParams.get('v');
    // Tras un cambio fallido la aprobada es la versión anterior (job.aprobada), no la del intento (job.version).
    if (!job || job.status !== 'listo' || job.aprobada == null || (v !== null && v !== '' && v !== String(job.aprobada))) throw new HttpError(404, 'No encontramos ese archivo.');
    const headers = { ...CORS, 'Cache-Control': 'private, max-age=3600' };
    if (url.searchParams.has('descargar')) headers['Content-Disposition'] = `attachment; filename="${name === 'video.mp4' ? 'mi-anuncio.mp4' : name === 'publicacion.txt' ? 'mi-publicacion.txt' : name}"`;
    return sendFile(req, res, path.join(approvedDir(m[1]), name), headers);
  }
  if (p.startsWith('/files/')) throw new HttpError(404, 'No encontramos ese archivo.');

  if (p === '/robots.txt') {
    const txt = Buffer.from('User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /files/\n');
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': txt.length, 'Cache-Control': 'public, max-age=86400' });
    return res.end(req.method === 'HEAD' ? undefined : txt);
  }


  // Web estática. Cualquier ruta sin extensión cae en index.html.
  let rel = p === '/' ? 'index.html' : p.slice(1);
  if (!path.extname(rel)) rel = 'index.html';
  const file = path.join(WEB_DIR, rel);
  if (!file.startsWith(WEB_DIR + path.sep)) throw new HttpError(404, 'No existe esa página.');
  const fijo = rel.startsWith('icons/') || rel === 'favicon.png';
  return sendFile(req, res, file, { 'Cache-Control': fijo ? 'public, max-age=86400' : 'no-cache' });
}

// Cabeceras de endurecimiento para todo lo que sale del servidor.
// Google Analytics (web/analitica.js) es el único origen externo permitido.
const CSP = "default-src 'self'; script-src 'self' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://www.googletagmanager.com https://*.google-analytics.com; media-src 'self' blob:; connect-src 'self' https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";
const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  route(req, res).catch((e) => {
    if (res.headersSent) return res.destroy();
    // Rechazo sin haber leído todo el cuerpo: se cierra la conexión en vez de seguir recibiendo la subida.
    if (!req.complete) { res.setHeader('Connection', 'close'); res.on('finish', () => req.destroy()); }
    if (e instanceof HttpError) return json(res, e.status, { error: e.message });
    console.error('[http]', req.method, req.url, e?.stack || e);
    json(res, 500, { error: 'Algo falló de nuestro lado. Inténtalo otra vez en un momento.' });
  });
});

// ---------- limpieza: los trabajos viven 24 h ----------
async function cleanup() {
  let names = []; try { names = await readdir(DATA_DIR); } catch { return; }
  for (const id of names) {
    if (!isId(id)) continue;
    const j = jobs.get(id);
    if (j && (j.status === 'en_cola' || j.status === 'trabajando')) continue;
    try {
      const st = await stat(jobDir(id));
      const born = j?.creado || st.birthtimeMs || st.mtimeMs;
      if (Date.now() - Math.max(born, j?.fin || 0) > KEEP_MS) { await rm(jobDir(id), { recursive: true, force: true }); jobs.delete(id); }
    } catch { /* ya no está */ }
  }
}

await cleanup();
repararVideos(DATA_DIR).then((n) => n && console.log(`[reparar] ${n} video(s) corregidos`), () => {});
setInterval(cleanup, 30 * 60 * 1000).unref();
server.requestTimeout = 120000; // una subida que no termina en 2 min se corta
server.listen(PORT, () => {
  console.log(`Ponlo en venta → http://localhost:${PORT}  (${FAKE ? 'modo SIMULADO, no gasta' : 'motor real'}; concurrencia ${CONCURRENCY}; máx. ${MAX_PER_DAY} videos al día${ACCESS_CODE ? '; con código de acceso' : ''})`);
});
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
