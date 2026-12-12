/* Ponlo en venta: el producto dentro de Deska.
 * El panel solo recoge el encargo y muestra el resultado; el trabajo lo hacen los agentes del servidor.
 *
 * HOST DEL SERVIDOR: se cambia en DOS líneas que deben decir lo mismo:
 *   1. aquí, en la constante HOST;
 *   2. en panel.json, dentro de "network".
 * `node scripts/check-deska.mjs` falla si no coinciden. Si cambia el servidor, va solo el nombre del host,
 * sin esquema ni ruta.
 */
const HOST = 'www.ponloenventa.com'
const API = `https://${HOST}`
const HOST_PENDIENTE = HOST.endsWith('.example')

const CADA_MS = 2500
const FOTO_LADO_MAX = 1600
const FOTO_BYTES_MAX = 6 * 1024 * 1024
const VIDEO_BYTES_MAX = 32 * 1024 * 1024 // límite de deska.files.save

const CHIPS = {
  // Los mismos datos que la web (web/app.js → DATOS y CHIPS): cada uno escribe el arranque del dato y la persona lo termina.
  conFoto: [
    ['Precio', 'Precio: '],
    ['Horario', 'Horario: '],
    ['Entrega o envíos', 'Entrega o envíos: '],
    ['Zona o ciudad', 'Zona: '],
  ],
  sinFoto: [
    ['Precio', 'Precio: '],
    ['Horario', 'Horario: '],
    ['Entrega o envíos', 'Entrega o envíos: '],
    ['Zona o ciudad', 'Zona: '],
    ['Cita o contacto', 'Citas y contacto: '],
  ],
}

const $ = (id) => document.getElementById(id)
const VISTAS = ['form', 'progreso', 'resultado', 'problema']

const estado = {
  jobId: null,
  token: null, // llave del dueño: el servidor la da al crear el trabajo y la pide para «Cambiar algo»
  foto: null, // { blob, url }
  sinFoto: false, // la elección «Con foto» / «Sin foto»
  videoBlob: null,
  videoPromesa: null,
  reloj: 0,
  fallos: 0,
  ultimaPublicacion: null,
}

// 1. Antes que nada: esperar a Deska.
const init = await deska.ready()
let NOMBRE_PANEL = init?.panel?.name || 'Ponlo en venta'

function titulo(texto) {
  deska.setTitle(texto.slice(0, 60)).catch((err) => console.warn('setTitle:', err.code))
}

function ver(vista) {
  for (const v of VISTAS) $(`vista-${v}`).hidden = v !== vista
}

function decir(id, texto) {
  const el = $(id)
  el.textContent = texto || ''
  if (el.hasAttribute('role') && el.getAttribute('role') === 'alert') el.hidden = !texto
  else if (id === 'progreso-nota') el.hidden = !texto
}

function guardarEstado(clave, valor) {
  const tarea = valor === null ? deska.storage.remove(clave) : deska.storage.set(clave, valor)
  return tarea.catch((err) => console.warn(`storage ${clave}:`, err.code))
}

/* ---------- Red: solo al host declarado, con límite de tiempo ---------- */
// `codigo`: el código de acceso va también en la cabecera X-Access-Code, igual que en la web (el servidor la admite en su
// preflight: server/index.mjs → CORS). Sigue yendo en el cuerpo por si un servidor anterior solo lo lee de ahí.
async function pedir(ruta, { metodo = 'GET', cuerpo, codigo, ms = 20000 } = {}) {
  const control = new AbortController()
  const limite = setTimeout(() => control.abort(), ms)
  try {
    const opciones = { method: metodo, signal: control.signal }
    if (cuerpo) {
      opciones.headers = { 'Content-Type': 'application/json', ...(codigo ? { 'X-Access-Code': codigo } : {}) }
      opciones.body = JSON.stringify(cuerpo)
    }
    const res = await fetch(API + ruta, opciones)
    let datos = null
    try {
      datos = await res.json()
    } catch {
      datos = null
    }
    if (!res.ok) {
      const err = new Error((datos && typeof datos.error === 'string' && datos.error) || `El servidor respondió ${res.status}`)
      err.status = res.status
      throw err
    }
    return datos
  } finally {
    clearTimeout(limite)
  }
}

function explicarFallo(err) {
  if (HOST_PENDIENTE) return 'Este panel todavía no tiene configurado su servidor (ver deska/README.md).'
  if (err.status) return err.message
  if (!navigator.onLine) return 'No hay internet. Revisa tu conexión y vuelve a intentar.'
  return 'No pudimos conectar con el servidor. Vuelve a intentar en un momento.'
}

/* ---------- Foto: elegir, pegar o soltar ---------- */
async function tomarFoto(lista) {
  const archivo = [...(lista || [])].find((f) => f.type.startsWith('image/'))
  if (!archivo) return
  if (estado.sinFoto) return
  decir('form-error', '')
  let blob = archivo
  try {
    // Se reduce antes de enviarla: una foto de celular pesa varios MB.
    const mapa = await createImageBitmap(archivo)
    const escala = Math.min(1, FOTO_LADO_MAX / Math.max(mapa.width, mapa.height))
    const lienzo = document.createElement('canvas')
    lienzo.width = Math.max(1, Math.round(mapa.width * escala))
    lienzo.height = Math.max(1, Math.round(mapa.height * escala))
    lienzo.getContext('2d').drawImage(mapa, 0, 0, lienzo.width, lienzo.height)
    const reducida = await new Promise((listo) => lienzo.toBlob(listo, 'image/jpeg', 0.88))
    if (reducida) blob = reducida
  } catch (err) {
    console.warn('No se pudo reducir la foto; se envía tal cual:', err?.name)
  }
  if (blob.size > FOTO_BYTES_MAX) {
    decir('form-error', 'Esa foto pesa demasiado. Prueba con otra más ligera.')
    return
  }
  quitarFoto()
  estado.foto = { blob, url: URL.createObjectURL(blob) }
  $('foto-vista').src = estado.foto.url
  $('foto-vista').hidden = false
  $('foto-vacia').hidden = true
  $('foto-quitar').hidden = false
  $('foto-elegir').textContent = 'Cambiar foto'
}

function quitarFoto() {
  if (estado.foto) URL.revokeObjectURL(estado.foto.url)
  estado.foto = null
  $('foto-vista').removeAttribute('src')
  $('foto-vista').hidden = true
  $('foto-vacia').hidden = false
  $('foto-quitar').hidden = true
  $('foto-elegir').textContent = 'Elegir foto'
  $('foto-input').value = ''
}

function aBase64(blob) {
  return new Promise((listo, fallo) => {
    const lector = new FileReader()
    lector.onload = () => listo(String(lector.result).split(',')[1] || '')
    lector.onerror = () => fallo(lector.error)
    lector.readAsDataURL(blob)
  })
}

// La elección «Con foto» / «Sin foto» (la misma de la web) y lo que cambia con ella: zona de la foto, ayudas y ejemplo.
function elegir(sinFoto, { guardar = true } = {}) {
  estado.sinFoto = !!sinFoto
  if (estado.sinFoto) quitarFoto()
  if (guardar) guardarEstado('sinFoto', estado.sinFoto ? true : null)
  decir('form-error', '')
  pintarChips()
}

function pintarChips() {
  const servicio = estado.sinFoto
  $('op-con-foto').setAttribute('aria-pressed', String(!servicio))
  $('op-sin-foto').setAttribute('aria-pressed', String(servicio))
  $('eleccion-pista').textContent = servicio
    ? 'Hablamos de tu negocio o servicio, sin mostrar el producto.'
    : 'De tu producto, tu local o tu trabajo. Con buena luz y que se vea completo.'
  const caja = $('chips')
  caja.replaceChildren()
  for (const [nombre, texto] of CHIPS[servicio ? 'sinFoto' : 'conFoto']) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'chip'
    b.textContent = `+ ${nombre}`
    b.addEventListener('click', () => {
      const area = $('texto')
      const antes = area.value
      area.value = antes + (antes && !/\s$/.test(antes) ? '\n' : '') + texto
      area.focus()
      area.setSelectionRange(area.value.length, area.value.length)
      guardarBorrador()
    })
    caja.append(b)
  }
  $('zona-foto').hidden = servicio
  $('texto').placeholder = servicio
    ? 'Ej.: Clases de guitarra para principiantes, niños y adultos. 200 pesos la hora.'
    : 'Ej.: Velas de soya hechas a mano, con aroma a canela. 220 pesos cada una.'
}

let relojBorrador = 0
function guardarBorrador() {
  clearTimeout(relojBorrador)
  relojBorrador = setTimeout(() => guardarEstado('borrador', $('texto').value.slice(0, 2000)), 600)
}

/* ---------- Enviar el encargo ---------- */
async function enviar() {
  const texto = $('texto').value.trim()
  const servicio = estado.sinFoto
  if (!texto) return decir('form-error', 'Cuéntanos qué vendes: qué es y qué lo hace especial.')
  if (!servicio && !estado.foto) return decir('form-error', 'Nos falta la foto. Elígela arriba o toca «Sin foto».')
  decir('form-error', '')
  $('enviar').disabled = true
  $('enviar').textContent = 'Enviando…'
  try {
    const cuerpo = { texto }
    if (!servicio && estado.foto) {
      cuerpo.foto_base64 = await aBase64(estado.foto.blob)
      cuerpo.foto_mime = estado.foto.blob.type || 'image/jpeg'
    }
    const codigo = $('codigo').value.trim()
    if (codigo) cuerpo.codigo = codigo
    await guardarEstado('codigo', codigo || null)
    const res = await pedir('/api/jobs', { metodo: 'POST', cuerpo, codigo, ms: 60000 })
    if (!res || !res.id) throw new Error('El servidor no devolvió el número del trabajo.')
    seguir(String(res.id), typeof res.token === 'string' ? res.token : null)
  } catch (err) {
    decir('form-error', explicarFallo(err))
  } finally {
    $('enviar').disabled = false
    $('enviar').textContent = 'Hacer mi anuncio'
  }
}

/* ---------- Progreso ---------- */
// `token`: la llave del dueño de ESTE trabajo (null en trabajos guardados antes de que existiera). Se guarda con el id
// para que sobreviva a una recarga del panel.
function seguir(id, token = estado.jobId === id ? estado.token : null) {
  estado.jobId = id
  estado.token = token || null
  estado.fallos = 0
  soltarVideo()
  guardarEstado('trabajo', estado.token ? { id, token: estado.token } : { id })
  $('pasos').replaceChildren()
  $('progreso-titulo').textContent = 'Ya estamos haciendo tu video'
  decir('progreso-nota', '')
  ver('progreso')
  titulo('Haciendo tu video')
  consultar()
}

// Una línea por paso. El servidor manda dos formas en `pasos` (server/index.mjs → toPaso):
//   { tipo: 'paso', texto }                                              etapa que arranca
//   { tipo: 'nota', agente, nombre, titulo, detalle?, ok, veredicto? }   un agente terminó
// La bitácora del resultado trae otra: { agente, nombre, rol, hizo, porque, ok } (aquí llega con type: 'nota').
function lineaDePaso(p) {
  const li = document.createElement('li')
  const esNota = p && (p.tipo === 'nota' || p.type === 'nota')
  if (esNota) {
    li.className = 'nota'
    const quien = p.nombre || p.rol || p.agente
    if (quien) {
      const rol = document.createElement('span')
      rol.className = 'rol'
      rol.textContent = `${quien}: `
      li.append(rol)
    }
    li.append(String(p.titulo || p.hizo || p.texto || ''))
    if (p.titulo && p.detalle) li.append(` — ${p.detalle}`)
    if (p.porque) li.append(` — ${p.porque}`)
  } else {
    li.textContent = String((p && (p.texto || p.hizo)) || '')
  }
  return li
}

// Un intento que un revisor rechazó se rehace por dentro: a la persona no se le muestra (ni «no pasó» ni «corrigió»);
// mientras tanto ve que el equipo sigue trabajando. Igual que la web.
const descartado = (p) => !!p && (p.veredicto === 'rechazado' || p.ok === false)

function pintarPasos(destino, pasos) {
  const items = (Array.isArray(pasos) ? pasos : [])
    .filter((p) => !descartado(p))
    .map(lineaDePaso)
    .filter((li) => li.textContent.trim())
  destino.replaceChildren(...items)
  return items.length
}

function programar() {
  clearTimeout(estado.reloj)
  estado.reloj = setTimeout(consultar, CADA_MS)
}

async function consultar() {
  clearTimeout(estado.reloj)
  const id = estado.jobId
  if (!id) return
  // Oculto no se consulta: se retoma cuando el panel vuelve a verse.
  if (!deska.visible) return
  let job
  try {
    job = await pedir(`/api/jobs/${encodeURIComponent(id)}`)
    estado.fallos = 0
  } catch (err) {
    if (estado.jobId !== id) return
    if (err.status === 404) return problema({ titulo: 'Ya no encontramos ese video', texto: 'Los guardamos un día. Vuelve a enviar tu encargo.' })
    estado.fallos += 1
    if (estado.fallos >= 3) decir('progreso-nota', `${explicarFallo(err)} Seguimos intentando…`)
    return programar()
  }
  if (estado.jobId !== id || !job) return
  decir('progreso-nota', '')
  if (job.status === 'listo' && job.resultado) return resultado(job)
  if (job.status === 'no_entregable') {
    return problema({
      titulo: 'Esta vez no te entregamos el video',
      texto: 'No pasó nuestra revisión y preferimos decírtelo a entregarte algo mal hecho.',
      job,
    })
  }
  if (job.status === 'error') {
    return problema({ titulo: 'Algo falló al hacer el video', texto: typeof job.error === 'string' ? job.error : 'Vuelve a intentar en un momento.', job })
  }
  $('progreso-titulo').textContent = job.status === 'en_cola' ? 'En fila: ya casi empezamos…' : 'Ya estamos haciendo tu video'
  pintarPasos($('pasos'), job.pasos)
  programar()
}

/* ---------- Resultado ---------- */
function urlVideo(job) {
  return `${API}/files/${encodeURIComponent(estado.jobId)}/video.mp4?v=${encodeURIComponent(String(job.version || job.revision || (job.pasos || []).length))}`
}

function soltarVideo() {
  estado.videoBlob = null
  estado.videoPromesa = null
}

// El video se baja por adelantado: deska.files.save pide que el clic no espere una descarga lenta.
function bajarVideo(url) {
  if (estado.videoPromesa) return estado.videoPromesa
  const id = estado.jobId
  estado.videoPromesa = (async () => {
    const control = new AbortController()
    const limite = setTimeout(() => control.abort(), 120000)
    try {
      const res = await fetch(url, { signal: control.signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const datos = await res.blob()
      const blob = datos.type === 'video/mp4' ? datos : new Blob([datos], { type: 'video/mp4' })
      if (estado.jobId === id) estado.videoBlob = blob
      return blob
    } finally {
      clearTimeout(limite)
    }
  })()
  estado.videoPromesa.catch((err) => {
    console.warn('No se pudo bajar el video para guardarlo:', err?.message)
    if (estado.jobId === id) estado.videoPromesa = null
  })
  return estado.videoPromesa
}

function bloqueTexto(nombre, texto) {
  const caja = document.createElement('div')
  caja.className = 'texto-bloque'
  const cab = document.createElement('div')
  cab.className = 'encabezado'
  const etiqueta = document.createElement('strong')
  etiqueta.textContent = nombre
  const copiar = document.createElement('button')
  copiar.type = 'button'
  copiar.className = 'boton'
  copiar.textContent = 'Copiar'
  copiar.addEventListener('click', async () => {
    try {
      // Primero la copia, sin esperas: Deska exige que salga del clic.
      await deska.clipboard.write(texto)
      copiar.textContent = 'Copiado'
    } catch (err) {
      if (err.code === 'not_focused') copiar.textContent = 'Toca otra vez'
      else if (err.code === 'permission_denied') copiar.textContent = 'Sin permiso: selecciona el texto y cópialo'
      else copiar.textContent = 'No se pudo copiar'
      console.warn('clipboard:', err.code)
    }
    setTimeout(() => (copiar.textContent = 'Copiar'), 2500)
  })
  cab.append(etiqueta, copiar)
  const contenido = document.createElement('div')
  contenido.className = 'contenido'
  contenido.textContent = texto
  caja.append(cab, contenido)
  return caja
}

function resultado(job) {
  const r = job.resultado || {}
  const pub = r.publicacion || {}
  const url = urlVideo(job)
  $('video').src = url
  soltarVideo()
  bajarVideo(url).catch(() => {})

  // Un solo texto copiable, como en la web: título y descripción juntos.
  const publicacion = [pub.titulo, pub.descripcion].filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim()).join('\n\n')
  $('textos').replaceChildren(...(publicacion ? [bloqueTexto('Título y descripción', publicacion)] : []))

  const sugerencias = (Array.isArray(r.sugerencias) ? r.sugerencias : []).filter((s) => s && s.tip)
  $('sugerencias').replaceChildren(
    ...sugerencias.map((s) => {
      const li = document.createElement('li')
      const tip = document.createElement('strong')
      tip.textContent = String(s.tip)
      li.append(tip)
      if (s.why) li.append(` ${s.why}`)
      if (s.source) {
        const fuente = document.createElement('span')
        fuente.className = 'detalle'
        fuente.textContent = ` (Fuente: ${s.source})`
        li.append(fuente)
      }
      return li
    }),
  )
  $('bloque-sugerencias').hidden = !sugerencias.length

  const decisiones = (Array.isArray(r.decisiones) ? r.decisiones : []).filter((d) => typeof d === 'string' && d.trim())
  $('decisiones').replaceChildren(
    ...decisiones.map((d) => {
      const li = document.createElement('li')
      li.textContent = d
      return li
    }),
  )
  $('bloque-decisiones').hidden = !decisiones.length

  const bitacora = Array.isArray(r.bitacora) && r.bitacora.length ? r.bitacora.map((b) => ({ type: 'nota', ...b })) : job.pasos
  $('bloque-bitacora').hidden = !pintarPasos($('bitacora'), bitacora)

  $('caja-cambio').hidden = true
  $('cambio-texto').value = ''
  $('resultado-nota').textContent = ''
  ver('resultado')
  titulo('Tu video está listo')
}

async function guardarVideo() {
  const nota = $('resultado-nota')
  if (!estado.videoBlob) {
    nota.textContent = 'Preparando el video… toca «Descargar el video» otra vez en unos segundos.'
    bajarVideo($('video').src)
      .then(() => (nota.textContent = 'Listo: toca «Descargar el video».'))
      .catch(() => (nota.textContent = 'No pudimos bajar el video. Revisa tu conexión y vuelve a intentar.'))
    return
  }
  if (estado.videoBlob.size > VIDEO_BYTES_MAX) {
    nota.textContent = 'El video pesa más de 32 MB y Deska no deja guardarlo desde un panel.'
    return
  }
  try {
    const guardado = await deska.files.save(estado.videoBlob, 'anuncio-ponlo-en-venta.mp4')
    nota.textContent = guardado ? 'Video guardado.' : ''
  } catch (err) {
    if (err.code === 'not_focused') nota.textContent = 'Toca el panel y luego «Descargar el video» otra vez.'
    else if (err.code === 'declined') nota.textContent = 'Ya hay una ventana de guardar abierta.'
    else nota.textContent = 'No se pudo guardar el video.'
    console.warn('files.save:', err.code)
  }
}

async function pedirCambio() {
  const texto = $('cambio-texto').value.trim()
  if (!texto) return ($('resultado-nota').textContent = 'Escribe qué quieres cambiar.')
  $('cambio-enviar').disabled = true
  try {
    const cuerpo = { texto }
    const codigo = $('codigo').value.trim()
    if (codigo) cuerpo.codigo = codigo
    if (estado.token) cuerpo.token = estado.token // sin llave (trabajo viejo) se manda sin ella
    const res = await pedir(`/api/jobs/${encodeURIComponent(estado.jobId)}/cambio`, { metodo: 'POST', cuerpo, codigo, ms: 60000 })
    $('video').removeAttribute('src')
    $('video').load()
    seguir(String((res && res.id) || estado.jobId))
  } catch (err) {
    $('resultado-nota').textContent = explicarFallo(err)
  } finally {
    $('cambio-enviar').disabled = false
  }
}

/* ---------- No se pudo ---------- */
function problema({ titulo: cabecera, texto, job }) {
  clearTimeout(estado.reloj)
  $('problema-titulo').textContent = cabecera
  $('problema-texto').textContent = texto
  const sugerencias = ((job && job.resultado && job.resultado.sugerencias) || []).filter((s) => s && s.tip)
  $('problema-lista').replaceChildren(
    ...sugerencias.map((s) => {
      const li = document.createElement('li')
      li.textContent = s.why ? `${s.tip} ${s.why}` : String(s.tip)
      return li
    }),
  )
  estado.jobId = null
  estado.token = null
  guardarEstado('trabajo', null)
  ver('problema')
  titulo(NOMBRE_PANEL)
}

function empezarDeNuevo() {
  clearTimeout(estado.reloj)
  estado.jobId = null
  estado.token = null
  soltarVideo()
  guardarEstado('trabajo', null)
  $('video').removeAttribute('src')
  $('video').load()
  decir('form-error', '')
  ver('form')
  titulo(NOMBRE_PANEL)
}

/* ---------- Eventos de la página ---------- */
$('foto-input').addEventListener('change', () => tomarFoto($('foto-input').files))
$('foto-quitar').addEventListener('click', quitarFoto)
document.addEventListener('paste', (ev) => {
  if (!$('vista-form').hidden && ev.clipboardData && ev.clipboardData.files.length) tomarFoto(ev.clipboardData.files)
})
document.addEventListener('dragover', (ev) => {
  ev.preventDefault()
  $('zona-foto').classList.add('sobre')
})
document.addEventListener('dragleave', () => $('zona-foto').classList.remove('sobre'))
document.addEventListener('drop', (ev) => {
  ev.preventDefault()
  $('zona-foto').classList.remove('sobre')
  if (!$('vista-form').hidden && ev.dataTransfer) tomarFoto(ev.dataTransfer.files)
})
$('op-con-foto').addEventListener('click', () => elegir(false))
$('op-sin-foto').addEventListener('click', () => elegir(true))
$('texto').addEventListener('input', guardarBorrador)
$('enviar').addEventListener('click', enviar)
$('cancelar').addEventListener('click', empezarDeNuevo)
$('otro').addEventListener('click', () => {
  $('texto').value = ''
  guardarEstado('borrador', null)
  quitarFoto()
  elegir(false)
  empezarDeNuevo()
})
$('reintentar').addEventListener('click', empezarDeNuevo)
$('guardar').addEventListener('click', guardarVideo)
$('cambiar').addEventListener('click', () => {
  $('caja-cambio').hidden = false
  $('cambio-texto').focus()
})
$('cambio-cancelar').addEventListener('click', () => ($('caja-cambio').hidden = true))
$('cambio-enviar').addEventListener('click', pedirCambio)

deska.on('visibility', ({ visible }) => {
  if (visible && estado.jobId && !$('vista-progreso').hidden) consultar()
})

/* ---------- Arranque: reconstruir desde storage (el panel puede recargarse en cualquier momento) ---------- */
if (HOST_PENDIENTE) {
  $('aviso-host').textContent =
    'Falta conectar este panel con su servidor: cambia el host en panel.json ("network") y en app.js (HOST). Ver deska/README.md.'
  $('aviso-host').hidden = false
}
const [codigo, borrador, trabajo, sinFoto] = await Promise.all(
  ['codigo', 'borrador', 'trabajo', 'sinFoto'].map((clave) =>
    deska.storage.get(clave).catch((err) => {
      console.warn(`storage ${clave}:`, err.code)
      return null
    }),
  ),
)
elegir(sinFoto === true, { guardar: false })
if (typeof codigo === 'string') $('codigo').value = codigo
if (typeof borrador === 'string') $('texto').value = borrador
if (trabajo && typeof trabajo.id === 'string') seguir(trabajo.id, typeof trabajo.token === 'string' ? trabajo.token : null)
else ver('form')
