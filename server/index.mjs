// Servidor de «Ponlo en venta»: recibe el encargo, lo pone en cola, llama al motor (src/job.mjs → runJob)
// y sirve la web (web/) y los archivos terminados. Solo node:http + sharp. Corre igual en Linux (Railway) que en la Mac.
//
//   POST /api/jobs               multipart o JSON { texto, foto?, plantilla? }  → { id, token }  (token = llave privada del dueño)
//   GET  /api/jobs/:id           → { status, pasos, resultado? }   (el cliente consulta cada ~2 s)
//   POST /api/jobs/:id/cambio    { texto, token? } (o cabecera X-Owner-Token) → rehace el video con ese cambio
//   GET  /files/:id/video.mp4    (con Range) · /files/:id/publicacion.txt · /files/:id/video.jpg
//        Solo la versión APROBADA vigente (carpeta aprobado/); nunca archivos de trabajo, ni un video rechazado o a medio rehacer.
//   GET  /api/health
import http from 'node:http';
import path from 'node:path';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile, stat, readdir, rm, copyFile, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_DIR = path.join(ROOT, 'web');
const FONT_DIR = path.join(ROOT, 'node_modules', '@fontsource', 'archivo', 'files');
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data/jobs');
const PORT = +(process.env.PORT || 8787);
const FAKE = process.env.PEV_FAKE === '1';
const FAKE_DIR = process.env.PEV_FAKE_DIR ? path.resolve(process.env.PEV_FAKE_DIR) : path.join(ROOT, 'out', 'vela-3');
const FAKE_MS = +(process.env.PEV_FAKE_MS || 12000);
const CONCURRENCY = Math.max(1, +(process.env.PEV_CONCURRENCY || 1));
const MAX_PER_DAY = +(process.env.PEV_MAX_JOBS_PER_DAY || 40);
const ACCESS_CODE = (process.env.PEV_ACCESS_CODE || '').trim();
// Llave del dueño para «Cambiar algo». 'required': sin ella no se puede editar (la liga de lectura no basta).
// Por defecto es compatible con clientes que aún no la mandan: si llega, debe ser la correcta; si no llega, se acepta.
const OWNER_REQUIRED = process.env.PEV_OWNER_TOKEN === 'required';
// Plantilla sin foto (servicios / presentador): en pausa; se enciende con PEV_SERVICIOS=on.
const SERVICIOS = process.env.PEV_SERVICIOS === 'on';
const JOB_TIMEOUT_MS = +(process.env.PEV_JOB_TIMEOUT_MS || 10 * 60 * 1000);
const MAX_PHOTO = 12 * 1024 * 1024;
const MAX_TEXT = 2000;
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
const exists = (p) => stat(p).then(() => true, () => false);
const isId = (s) => /^[a-f0-9]{24}$/.test(s);

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = +req.headers['content-length'] || 0;
    if (declared > limit) { req.resume(); return reject(new HttpError(413, 'La foto pesa demasiado. El máximo es 12 MB; prueba con una foto más ligera.')); }
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'La foto pesa demasiado. El máximo es 12 MB; prueba con una foto más ligera.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// multipart/form-data mínimo: devuelve { campos: {nombre: texto}, archivos: {nombre: {data, type, filename}} }
function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  if (!m) throw new HttpError(400, 'No pude leer lo que enviaste. Inténtalo otra vez.');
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
    const meta = await sharp(data, { failOn: 'none' }).metadata();
    if (!meta.width || !meta.height) throw new Error('sin tamaño');
    if (meta.width < 200 || meta.height < 200) throw new HttpError(400, 'La foto es muy chiquita. Toma una más grande, donde tu artículo se vea completo.');
    await sharp(data, { failOn: 'none' }).rotate().resize(2400, 2400, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toFile(outPath);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'No pude abrir esa foto. Prueba con otra, o tómale una captura de pantalla y sube la captura.');
  }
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
let day = { date: '', count: 0 };

const jobDir = (id) => path.join(DATA_DIR, id);
// Salidas aprobadas, separadas de los archivos de trabajo del motor. /files solo sirve de aquí.
const OUTPUTS = ['video.mp4', 'video.jpg', 'publicacion.txt'];
const approvedDir = (id) => path.join(jobDir(id), 'aprobado');
async function withdraw(job) { // ya no hay versión aprobada (se pidió un cambio, se rechazó o falló)
  job.aprobada = null;
  for (const f of OUTPUTS) await unlink(path.join(approvedDir(job.id), f)).catch(() => {});
}
async function approve(job) { // la versión actual pasó todas las revisiones: se publican sus salidas
  await withdraw(job);
  await mkdir(approvedDir(job.id), { recursive: true });
  await copyFile(path.join(jobDir(job.id), 'video.mp4'), path.join(approvedDir(job.id), 'video.mp4'));
  for (const f of OUTPUTS.slice(1)) await copyFile(path.join(jobDir(job.id), f), path.join(approvedDir(job.id), f)).catch(() => {});
  job.aprobada = job.version;
}
const save = (job) => writeFile(path.join(jobDir(job.id), 'job.json'), JSON.stringify(job)).catch(() => {});

function spendDaily() {
  const today = new Date().toISOString().slice(0, 10);
  if (day.date !== today) day = { date: today, count: 0 };
  if (day.count >= MAX_PER_DAY) throw new HttpError(429, 'Por hoy ya hicimos todos los videos que podíamos. Vuelve mañana, por favor.');
  day.count++;
}

async function loadJob(id) {
  if (jobs.has(id)) return jobs.get(id);
  try {
    const job = JSON.parse(await readFile(path.join(jobDir(id), 'job.json'), 'utf8'));
    if (job.status === 'en_cola' || job.status === 'trabajando') {
      job.status = 'error';
      job.error = 'Se interrumpió el trabajo porque reiniciamos el servicio. Vuelve a intentarlo, por favor.';
    }
    // Trabajos terminados antes de separar las salidas aprobadas: se publican una vez al cargarlos.
    if (job.status === 'listo' && job.aprobada === undefined) { await approve(job).catch(() => { job.aprobada = null; }); save(job); }
    jobs.set(id, job);
    return job;
  } catch { return null; }
}

// Lo que ve la persona mientras espera: título sencillo por agente; el detalle técnico queda en la bitácora.
const SIMPLE = {
  oido: ['Oído', 'Escuchó tu audio'],
  analista: ['Analista', 'Miró tu foto y leyó lo que escribiste'],
  director: ['Director', 'Decidió cómo presentar tu anuncio'],
  hechos: ['Verificador de datos', 'Revisó que no haya datos inventados'],
  escenografo: ['Escenógrafo', 'Preparó el lugar donde se ve tu artículo'],
  render: ['Editor', 'Armó tu video'],
  fidelidad: ['Verificador', 'Comprobó que tu artículo se vea igual que en tu foto'],
  estudio: ['Fotógrafo', 'Tomó la foto de estudio de tu artículo'],
  fotografo: ['Fotógrafo', 'Tomó la foto de estudio de tu artículo'],
  camarografo: ['Camarógrafo', 'Le dio movimiento a la toma'],
  camara: ['Camarógrafo', 'Le dio movimiento a la toma'],
};
const SHOW_DETAIL = new Set(['analista', 'director', 'escenografo', 'estudio', 'fotografo']);
const clean = (s) => String(s || '').replace(/\s*\((?:[^()]*→[^()]*|reusado)\)/g, '').replace(/\s+/g, ' ').trim();
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
// Lo que sale en respuestas públicas no lleva errores crudos del proveedor ni las palabras del vendedor.
const safe = (s) => String(s || '').replace(/Motivo:\s[\s\S]*$/, 'Motivo: un fallo interno del servicio.').replace(/No pude medir:\s[\s\S]*$/, 'No pude medir el video.');
const safeNote = (b) => ({ ...b, hizo: b.agente === 'oido' ? 'Transcribí tu audio.' : safe(b.hizo), porque: safe(b.porque) });
function toPaso(ev) {
  if (ev.type === 'paso') return { tipo: 'paso', texto: clean(ev.texto) };
  ev = safeNote(ev);
  const rol = String(ev.rol || '');
  const [nombre, titulo] = SIMPLE[ev.agente] || [rol.split(':')[0] || 'Agente', cap(clean(rol.split(':').slice(1).join(':')).replace(/\s*\([^()]*\)/g, '')) || 'Terminó su parte'];
  const p = { tipo: 'nota', agente: ev.agente, nombre, titulo, ok: ev.ok !== false };
  if (ev.ok === false || SHOW_DETAIL.has(ev.agente) || !SIMPLE[ev.agente]) {
    // Solo la primera frase: lo demás (conteos, medidas) se lee completo en «Cómo lo hicieron los agentes».
    const d = ev.ok === false ? clean(ev.hizo) : (/^.*?[.!?](?=\s|$)/.exec(clean(ev.hizo))?.[0] || clean(ev.hizo));
    p.detalle = d.length > 220 ? d.slice(0, 217).replace(/\s+\S*$/, '') + '…' : d;
  }
  return p;
}

// Resultado para el cliente: sin rutas del servidor, sin detalle interno ni diagnósticos (fact_check, fidelity, trace, plan, facts).
// Un rechazo no lleva video ni publicación: son textos y archivos que NO pasaron la revisión.
function publicResult(job, r) {
  const v = `?v=${job.version}`;
  const base = `/files/${job.id}`;
  const entregable = r.entregable !== false;
  const out = {
    entregable,
    plantilla: r.template,
    video: entregable ? { url: `${base}/video.mp4${v}`, poster: `${base}/video.jpg${v}`, duracion: r.video?.duration, ancho: r.video?.width, alto: r.video?.height } : null,
    ...(entregable ? { publicacion_url: `${base}/publicacion.txt${v}` } : {}),
    publicacion: entregable ? r.publicacion || {} : {},
    sugerencias: (r.sugerencias || []).map((s) => ({ tip: s.tip, why: s.why, ...(s.source ? { source: s.source } : {}) })),
    decisiones: entregable ? r.decisiones || [] : [],
    bitacora: (r.bitacora || []).map(safeNote).map((b) => ({ agente: b.agente, nombre: (SIMPLE[b.agente] || [String(b.rol || '').split(':')[0]])[0], rol: String(b.rol || '').split(':').slice(1).join(':').trim(), hizo: b.hizo, porque: b.porque, ok: b.ok !== false })),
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
    } else {
      out.motivo = 'Al revisar el video, tu artículo no se veía igual que en tu foto. Preferimos no entregarte un anuncio que muestre algo distinto a lo que vendes.';
      out.que_hacer = 'Toma otra foto con buena luz, con el artículo completo y sin que lo tape nada, y vuelve a intentarlo.';
    }
  }
  return out;
}

function friendlyError(e) {
  if (e instanceof HttpError) return e.message;
  const m = String(e?.message || e);
  if (/VERTEX_API_KEY|VERTEX_KEY_REF|VERTEX_PROJECT|API key|PERMISSION_DENIED|UNAUTHENTICATED|\b40[13]\b/i.test(m)) return 'El servicio no está bien conectado en este momento. Ya es cosa nuestra; inténtalo más tarde.';
  if (/RESOURCE_EXHAUSTED|\b429\b|quota/i.test(m)) return 'Hay mucha gente haciendo videos ahorita. Espera un par de minutos y vuelve a intentarlo.';
  if (/presenter|Cannot find module/i.test(m)) return 'Todavía no podemos hacer videos sin foto. Sube una foto de lo que vendes y lo intentamos de nuevo.';
  if (/tardó demasiado/.test(m)) return m;
  return 'Algo falló de nuestro lado mientras hacíamos tu video. Inténtalo otra vez; tu texto y tu foto siguen aquí.';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Modo simulado: reproduce los pasos y el resultado de out/vela-3 sin llamar al motor ni gastar.
async function fakeRun({ sellerText, workDir, feedback, onEvent }) {
  const r = JSON.parse(await readFile(path.join(FAKE_DIR, 'result.json'), 'utf8'));
  const logs = { analista: 'Viendo tu foto…', director: 'Decidiendo cómo presentarlo…', hechos: 'Revisando que no haya datos inventados…', escenografo: 'Preparando el lugar…', render: 'Armando tu video…', fidelidad: 'Midiendo que tu artículo se vea igual que en la foto…' };
  const notes = r.bitacora || [];
  const step = FAKE_MS / (notes.length || 1);
  if (/\bsimular error\b/i.test(sellerText + ' ' + (feedback || ''))) { await sleep(step); throw new Error('error simulado'); }
  // Rechazo de hechos: el motor sale antes de hacer video (resultado válido sin MP4).
  if (/\bsimular rechazo\b/i.test(sellerText + ' ' + (feedback || ''))) { await sleep(step); return { ...r, entregable: false, video: null, fidelity: { ok: null, omitida: true }, fact_check: { ok: false, problems: [{ number: '3', text: '$3' }] }, template: 'producto', publicacion: {}, decisiones: [], ms_total: FAKE_MS }; }
  let last;
  for (const n of notes) {
    if (logs[n.agente] && last !== n.agente) onEvent({ type: 'paso', texto: logs[n.agente] });
    last = n.agente;
    await sleep(step);
    onEvent({ type: 'nota', ...n });
  }
  await copyFile(path.join(FAKE_DIR, 'video.mp4'), path.join(workDir, 'video.mp4'));
  await copyFile(path.join(FAKE_DIR, 'video.jpg'), path.join(workDir, 'video.jpg')).catch(() => {});
  await copyFile(path.join(FAKE_DIR, 'publicacion.txt'), path.join(workDir, 'publicacion.txt')).catch(() => {});
  const out = { ...r, template: 'producto', publicacion: { titulo: r.plan.listing.marketplace_title, descripcion: r.plan.listing.marketplace_description, whatsapp: r.plan.listing.whatsapp_message }, decisiones: r.plan.decisions || [], ms_total: FAKE_MS };
  if (/\bsimular no entregable\b/i.test(sellerText + ' ' + (feedback || ''))) { out.entregable = false; out.fidelity = { ok: false }; } // rechazo de fidelidad: el MP4 queda en la carpeta de trabajo
  if (/\bsimular fallo interno\b/i.test(sellerText)) out.bitacora = [...notes, { agente: 'estudio', rol: 'Fotógrafo de estudio: simulado', hizo: 'El camino de foto de estudio falló; uso el respaldo.', porque: 'Motivo: Proveedor 403: {"proyecto":"proyecto-ficticio-000"}', ok: false }];
  return out;
}

async function ensureExtras(job, r) {
  const dir = jobDir(job.id);
  // Póster del video (si el motor no lo dejó) y texto de la publicación (el presentador puede no escribirlo).
  const video = path.join(dir, 'video.mp4');
  if (r.video?.path && path.resolve(r.video.path) !== video && (await exists(r.video.path))) await copyFile(r.video.path, video).catch(() => {});
  if (!(await exists(path.join(dir, 'video.jpg'))) && r.video?.poster && (await exists(r.video.poster))) await copyFile(r.video.poster, path.join(dir, 'video.jpg')).catch(() => {});
  if (!(await exists(path.join(dir, 'publicacion.txt'))) && r.publicacion?.titulo) {
    const tips = (r.sugerencias || []).map((t) => `• ${t.tip}. ${t.why}`).join('\n');
    await writeFile(path.join(dir, 'publicacion.txt'), `${r.publicacion.titulo}\n\n${r.publicacion.descripcion}\n\n— WhatsApp —\n${r.publicacion.whatsapp}\n${tips ? `\n— Para que rinda más —\n${tips}\n` : ''}`);
  }
}

async function work(job) {
  const dir = jobDir(job.id);
  job.status = 'trabajando'; job.inicio = Date.now(); job.pasos = [];
  save(job);
  const onEvent = (ev) => { try { job.pasos.push({ ...toPaso(ev), t: Date.now() - job.inicio }); } catch { /* un evento raro no tumba el trabajo */ } };
  const imagePath = job.foto ? path.join(dir, 'foto.jpg') : undefined;
  const args = { sellerText: job.texto, imagePath, workDir: dir, template: job.plantilla, feedback: job.cambio || undefined, onEvent };
  let timer;
  try {
    const run = FAKE ? fakeRun(args) : (await import('../src/job.mjs')).runJob(args);
    const r = await Promise.race([run, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('El video tardó demasiado y lo detuvimos. Vuelve a intentarlo, por favor.')), JOB_TIMEOUT_MS); })]);
    await ensureExtras(job, r);
    if (!(await exists(path.join(dir, 'video.mp4'))) && r.entregable !== false) throw new Error('el motor no dejó video.mp4');
    job.resultado = publicResult(job, r);
    if (job.resultado.entregable) await approve(job); // solo lo aprobado pasa a la carpeta que se sirve
    job.status = job.resultado.entregable ? 'listo' : 'no_entregable';
    console.log(`[job ${job.id}] ${job.status} en ${Math.round((Date.now() - job.inicio) / 1000)} s · costo ${r.costo_usd ?? '?'} USD`);
  } catch (e) {
    console.error(`[job ${job.id}] error:`, e?.stack || e);
    job.status = 'error';
    job.error = friendlyError(e);
    await withdraw(job);
  } finally {
    clearTimeout(timer);
    job.fin = Date.now();
    save(job);
  }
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
  job.status = 'en_cola'; job.pasos = []; job.error = undefined;
  queue.push(job.id);
  save(job);
  pump();
}

// ---------- rutas de la API ----------
async function createJob(req, res) {
  const ct = String(req.headers['content-type'] || '');
  const isJson = ct.includes('application/json');
  const body = await readBody(req, isJson ? 17.5 * 1024 * 1024 : MAX_PHOTO + 512 * 1024);
  let texto, plantilla, codigo, fotoBuf;
  const token = randomBytes(18).toString('hex');
  if (isJson) {
    let j; try { j = JSON.parse(body.toString('utf8')); } catch { throw new HttpError(400, 'No pude leer lo que enviaste. Inténtalo otra vez.'); }
    ({ texto, plantilla, codigo } = j);
    const foto = j.foto || j.foto_base64; // el panel de Deska la manda como foto_base64
    if (foto) {
      const m = /^data:([^;,]+)?(?:;[^,]*)?,(.*)$/s.exec(String(foto));
      if (m && m[1] && !m[1].startsWith('image/')) throw new HttpError(400, 'Eso no parece una foto. Sube una imagen (JPG o PNG).');
      fotoBuf = Buffer.from(m ? m[2] : String(foto), 'base64');
    }
  } else if (ct.includes('multipart/form-data')) {
    const { campos, archivos } = parseMultipart(body, ct);
    ({ texto, plantilla, codigo } = campos);
    const f = archivos.foto;
    if (f) {
      if (f.type && !f.type.startsWith('image/') && f.type !== 'application/octet-stream') throw new HttpError(400, 'Eso no parece una foto. Sube una imagen (JPG o PNG).');
      fotoBuf = f.data;
    }
  } else throw new HttpError(415, 'No pude leer lo que enviaste. Inténtalo otra vez.');

  if (!checkCode(req.headers['x-access-code'] || codigo)) throw new HttpError(401, 'Ese código de acceso no es correcto. Revísalo e inténtalo otra vez.');
  texto = String(texto || '').trim();
  if (texto.length < 8) throw new HttpError(400, 'Cuéntame un poquito más: qué vendes y cuánto cuesta.');
  if (texto.length > MAX_TEXT) throw new HttpError(400, 'El texto es muy largo. Déjalo en lo más importante (unas 300 palabras).');
  plantilla = ['auto', 'producto', 'presentador'].includes(plantilla) ? plantilla : 'auto';
  if (fotoBuf && !fotoBuf.length) fotoBuf = undefined;
  if (!SERVICIOS && (!fotoBuf || plantilla === 'presentador')) { if (!fotoBuf) throw new HttpError(400, 'Me falta la foto de lo que vendes. Tómale una y vuelve a intentarlo.'); plantilla = 'producto'; }
  if (plantilla === 'producto' && !fotoBuf) throw new HttpError(400, 'Para ese tipo de video necesito una foto de lo que vendes.');
  if (queue.length >= 20) throw new HttpError(503, 'Hay mucha gente haciendo videos ahorita. Espera unos minutos y vuelve a intentarlo.');

  const id = randomBytes(12).toString('hex');
  await mkdir(jobDir(id), { recursive: true });
  try {
    if (fotoBuf) await normalizePhoto(fotoBuf, path.join(jobDir(id), 'foto.jpg'));
    spendDaily();
  } catch (e) { await rm(jobDir(id), { recursive: true, force: true }); throw e; }
  const job = { id, creado: Date.now(), texto, plantilla, foto: !!fotoBuf, version: 1, cambios: 0, status: 'en_cola', pasos: [], aprobada: null, token_hash: hashToken(token) };
  jobs.set(id, job);
  enqueue(job);
  json(res, 201, { id, token }); // token: llave privada del dueño; la liga para compartir no la lleva
}

function jobView(job) {
  const out = { id: job.id, status: job.status, pasos: job.pasos || [], version: job.version, con_foto: job.foto };
  if (job.status === 'en_cola') out.posicion = queue.indexOf(job.id) + 1 + running; // cuántos van antes, contando los que ya se están haciendo, + 1
  if (job.status === 'trabajando') out.segundos = Math.round((Date.now() - job.inicio) / 1000);
  if (job.resultado && (job.status === 'listo' || job.status === 'no_entregable')) out.resultado = job.resultado;
  if (job.status === 'error') out.error = job.error;
  return out;
}

async function changeJob(req, res, job) {
  const body = await readBody(req, 64 * 1024);
  let j; try { j = JSON.parse(body.toString('utf8')); } catch { throw new HttpError(400, 'No pude leer lo que enviaste. Inténtalo otra vez.'); }
  if (!checkCode(req.headers['x-access-code'] || j.codigo)) throw new HttpError(401, 'Ese código de acceso no es correcto. Revísalo e inténtalo otra vez.'); // un cambio también gasta
  // Editar es privado: la liga de lectura (el id) no basta si se exige la llave; una llave equivocada nunca pasa.
  const owner = ownerState(job, req.headers['x-owner-token'] || j.token);
  if (owner === 'invalido' || (owner === 'ausente' && OWNER_REQUIRED)) throw new HttpError(403, 'Solo quien hizo este video puede pedirle cambios. Ábrelo desde el mismo teléfono o navegador donde lo hiciste.');
  const texto = String(j.texto || '').trim();
  if (texto.length < 3) throw new HttpError(400, 'Dime qué le cambio. Por ejemplo: «ponle el precio más grande».');
  if (texto.length > 600) throw new HttpError(400, 'El cambio es muy largo. Dímelo en una o dos frases.');
  if (job.status === 'en_cola' || job.status === 'trabajando') throw new HttpError(409, 'Todavía estoy trabajando en tu video. Espera a que termine para pedir un cambio.');
  if (job.cambios >= MAX_CHANGES) throw new HttpError(429, 'Ya hicimos varios cambios a este video. Empieza uno nuevo, por favor.');
  spendDaily();
  job.cambios++; job.version++; job.cambio = texto; job.resultado = undefined;
  await withdraw(job); // la versión anterior deja de servirse: el dueño pidió cambiarla
  enqueue(job);
  json(res, 202, { id: job.id });
}

// ---------- archivos ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8' };

async function sendFile(req, res, file, headers = {}) {
  let st; try { st = await stat(file); } catch { st = null; }
  if (!st || !st.isFile()) return json(res, 404, { error: 'No encontré ese archivo.' });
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

async function route(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  const isApi = p.startsWith('/api/') || p.startsWith('/files/');
  if (req.method === 'OPTIONS' && isApi) { res.writeHead(204, CORS); return res.end(); }

  if (p === '/api/health' && req.method === 'GET') {
    return json(res, 200, { ok: true, simulado: FAKE, requiere_codigo: !!ACCESS_CODE, servicios: SERVICIOS, en_cola: queue.length, trabajando: running });
  }
  if (p === '/api/acceso' && req.method === 'POST') {
    const body = await readBody(req, 4096);
    let j = {}; try { j = JSON.parse(body.toString('utf8')); } catch { /* vacío */ }
    if (!checkCode(req.headers['x-access-code'] || j.codigo)) throw new HttpError(401, 'Ese código de acceso no es correcto. Revísalo e inténtalo otra vez.');
    return json(res, 200, { ok: true });
  }
  if (p === '/api/jobs' && req.method === 'POST') return createJob(req, res);
  let m = /^\/api\/jobs\/([^/]+)(\/cambio)?$/.exec(p);
  if (m) {
    const job = isId(m[1]) ? await loadJob(m[1]) : null;
    if (!job) throw new HttpError(404, 'No encontré ese video. Puede que ya se haya borrado (los guardamos un día).');
    if (!m[2] && req.method === 'GET') return json(res, 200, jobView(job));
    if (m[2] && req.method === 'POST') return changeJob(req, res, job);
    throw new HttpError(405, 'Eso no se puede hacer aquí.');
  }
  if (p.startsWith('/api/')) throw new HttpError(404, 'No existe esa dirección.');

  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Eso no se puede hacer aquí.');
  m = /^\/files\/([^/]+)\/([^/]+)$/.exec(p);
  if (m) {
    const name = JOB_FILES[m[2]];
    if (!isId(m[1]) || !name) throw new HttpError(404, 'No encontré ese archivo.');
    // Solo la versión aprobada vigente: ni un video rechazado, ni uno en cola o a medio rehacer, ni una versión que ya se cambió.
    const job = await loadJob(m[1]);
    const v = url.searchParams.get('v');
    if (!job || job.status !== 'listo' || job.aprobada !== job.version || (v !== null && v !== '' && v !== String(job.version))) throw new HttpError(404, 'No encontré ese archivo.');
    const headers = { ...CORS, 'Cache-Control': 'private, max-age=3600' };
    if (url.searchParams.has('descargar')) headers['Content-Disposition'] = `attachment; filename="${name === 'video.mp4' ? 'mi-anuncio.mp4' : name === 'publicacion.txt' ? 'mi-publicacion.txt' : name}"`;
    return sendFile(req, res, path.join(approvedDir(m[1]), name), headers);
  }
  if (p.startsWith('/files/')) throw new HttpError(404, 'No encontré ese archivo.');

  m = /^\/fonts\/(archivo-latin-(?:400|600|800)-normal\.woff2)$/.exec(p);
  if (m) return sendFile(req, res, path.join(FONT_DIR, m[1]), { 'Cache-Control': 'public, max-age=31536000, immutable' });

  // Web estática. Cualquier ruta sin extensión cae en index.html.
  let rel = p === '/' ? 'index.html' : p.slice(1);
  if (!path.extname(rel)) rel = 'index.html';
  const file = path.join(WEB_DIR, rel);
  if (!file.startsWith(WEB_DIR + path.sep)) throw new HttpError(404, 'No existe esa página.');
  const fijo = rel.startsWith('icons/') || rel === 'favicon.png';
  return sendFile(req, res, file, { 'Cache-Control': fijo ? 'public, max-age=86400' : 'no-cache' });
}

const server = http.createServer((req, res) => {
  route(req, res).catch((e) => {
    if (res.headersSent) return res.destroy();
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

await mkdir(DATA_DIR, { recursive: true });
await cleanup();
setInterval(cleanup, 30 * 60 * 1000).unref();
server.listen(PORT, () => {
  console.log(`Ponlo en venta → http://localhost:${PORT}  (${FAKE ? 'modo SIMULADO, no gasta' : 'motor real'}; concurrencia ${CONCURRENCY}; máx. ${MAX_PER_DAY} videos al día${ACCESS_CODE ? '; con código de acceso' : ''})`);
});
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
