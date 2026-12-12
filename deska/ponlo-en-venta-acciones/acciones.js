/* Lógica de las acciones, sin DOM ni `deska`: se puede probar con Node (scripts/check-deska.mjs lo hace).
 * Todo es local: este panel declara `agent`, así que no puede declarar `network`.
 */

/* ---------- verificar_anuncio ---------- */
// Copia adaptada de `checkFacts` (src/agent.mjs) para el navegador. MISMO comportamiento al detectar:
// toda cifra del texto (`\d[\d,.]*`, sin el punto o la coma final y sin comas de miles) debe existir en los
// hechos confirmados; los hechos también aportan números escritos con palabra (un, dos… diez, par).
// Lo único adaptado es el informe: `checkFacts` devuelve el campo completo del plan donde está la cifra y aquí
// se devuelve la frase que la rodea, porque la acción recibe un solo texto.
const PALABRAS = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, par: 2 }
const CIFRA = /\d[\d,.]*/g
const norm = (n) => n.replace(/[.,]$/, '').replace(/,/g, '')

export function numerosDeHechos(hechos) {
  const joined = hechos.join(' ').toLowerCase()
  const factNums = new Set((joined.match(CIFRA) || []).map(norm))
  for (const [w, n] of Object.entries(PALABRAS)) if (new RegExp(`\\b${w}\\b`).test(joined)) factNums.add(String(n))
  return factNums
}

// Corta sin partir un carácter en dos (los límites de Deska cuentan caracteres y rechazan medios caracteres).
const recortar = (s, max) => {
  const texto = String(s)
  if (texto.length <= max) return texto
  let corto = ''
  for (const letra of texto) {
    if (corto.length + letra.length > max - 1) break
    corto += letra
  }
  return `${corto}…`
}
const sinMitades = (s) => s.replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '')

export function verificarAnuncio({ hechos = [], texto = '' }) {
  const factNums = numerosDeHechos(hechos.map(String))
  const anuncio = String(texto)
  const sinRespaldo = []
  let revisadas = 0
  for (const m of anuncio.matchAll(CIFRA)) {
    revisadas += 1
    if (factNums.has(norm(m[0]))) continue
    const desde = Math.max(0, m.index - 60)
    const frase = sinMitades(anuncio.slice(desde, m.index + m[0].length + 60)).replace(/\s+/g, ' ').trim()
    sinRespaldo.push({ cifra: recortar(m[0], 40), frase: recortar(frase, 160) })
  }
  const total = sinRespaldo.length
  return {
    veredicto: total ? 'rechazado' : 'aprobado',
    resumen: total
      ? `${total} de ${revisadas} cifras del anuncio no aparecen en los hechos confirmados.`
      : revisadas
        ? `Las ${revisadas} cifras del anuncio aparecen en los hechos confirmados.`
        : 'El anuncio no tiene cifras que revisar.',
    cifras_revisadas: Math.min(revisadas, 4000),
    cifras_sin_respaldo: sinRespaldo.slice(0, 100),
  }
}

/* ---------- plan_de_anuncio ---------- */
// El método del producto real, puesto en datos. Sale de:
//   src/presenter.mjs   SCRIPT_SYSTEM (guion: gancho, lo que lo hace especial, llamada a la acción; máximo 22 palabras en
//                       8 segundos; honestidad del personaje) y los compromisos que solo se publican si el vendedor los dijo;
//   src/ugc-render.mjs  cierre de 2 a 3 segundos y las tres variantes de montaje (VARIANTS: tarjeta, dividida, momento);
//   web/app.js          cómo se escribe el encargo (DATOS, TONOS y `componer`).
// scripts/check-deska.mjs compara MONTAJES, TONOS y MAX_PALABRAS con esos archivos en cada corrida.
// No trae cifras de rendimiento: no se inventan estadísticas.
export const MAX_PALABRAS = 22
export const MONTAJES = {
  tarjeta: [
    'La foto real en una tarjeta arriba, con el precio en una pastilla; subtítulos abajo en caja oscura; la marca del negocio chica en una esquina.',
    'El personaje a cuadro con subtítulos abajo en caja oscura; la marca del negocio chica en una esquina.',
  ],
  dividida: [
    'Pantalla dividida: el personaje arriba y, abajo, una franja fija con la foto real, el título y el precio; la marca solo en el cierre.',
    'El personaje arriba y, abajo, una franja fija con el título y el precio; la marca solo en el cierre.',
  ],
  momento: [
    'El personaje a pantalla completa; subtítulos arriba; la foto real entra grande cuando se nombra el producto y el precio cuando se dice; la marca como firma al inicio.',
    'El personaje a pantalla completa; subtítulos arriba; el precio entra grande cuando se dice; la marca como firma al inicio.',
  ],
}
export const TONOS = {
  cercano: 'Quiero un tono cercano.',
  elegante: 'Quiero un tono elegante.',
  divertido: 'Quiero un tono divertido.',
  directo: 'Quiero un tono directo, al grano.',
  temporada: 'Quiero un tono de temporada.',
}

export function planDeAnuncio({ tipo, tiene_foto: conFoto, tiene_precio: conPrecio, tono } = {}) {
  const servicio = tipo === 'servicio'
  const fraseTono = Object.hasOwn(TONOS, tono) ? TONOS[tono] : ''
  const partes = [
    {
      orden: 1,
      parte: 'gancho',
      segundos: '0 a 2',
      que_se_ve: conFoto ? 'El personaje a cámara, grabado como con su teléfono; la foto real del vendedor entra a cuadro.' : 'El personaje a cámara, grabado como con su teléfono.',
      que_se_dice: 'La primera frase deja claro de inmediato qué es o qué problema resuelve.',
      ejemplo: servicio ? '¿Problemas con tu contrato de renta?' : 'Mira estas velas de soya.',
    },
    {
      orden: 2,
      parte: 'lo que lo hace especial',
      segundos: '2 a 6',
      que_se_ve: 'El personaje sigue hablando, con subtítulos grandes del guion ya verificado.',
      que_se_dice: conPrecio
        ? 'Lo que lo hace especial, con las palabras del vendedor, y el precio tal como lo dio, en pesos y con dígitos.'
        : 'Lo que lo hace especial, con las palabras del vendedor. Sin precio: no se dice ninguno.',
      ejemplo: servicio ? 'Clases para principiantes, niños y adultos.' : 'Hechas a mano, con aroma a canela.',
    },
    {
      orden: 3,
      parte: 'llamada a la acción',
      segundos: '6 a 8',
      que_se_ve: 'El personaje cierra mirando a cámara.',
      que_se_dice: 'Una invitación corta que no hace pasar al personaje por el vendedor.',
      ejemplo: servicio ? 'Escribe y pide informes.' : 'Manda mensaje y pregunta por ellas.',
    },
    {
      orden: 4,
      parte: 'cierre',
      segundos: '8 a 10',
      que_se_ve: `${conFoto ? 'La foto real del vendedor en grande, con el título' : 'El nombre del negocio o del servicio en texto grande'}${conPrecio ? ', el precio' : ''} y el nombre o el logo del negocio si el vendedor lo dio.`,
      que_se_dice: 'Nada: es una pantalla de texto.',
      ejemplo: '',
    },
  ]
  const datos = [
    'Qué es y qué lo hace especial (indispensable).',
    conPrecio ? 'Precio: ya lo dio; se escribe tal como lo dijo.' : 'Precio (opcional): si no lo da, el anuncio no muestra ninguno.',
    'Horario (opcional).',
    'Entrega o envíos (opcional): solo se publican si el vendedor lo dice con sus palabras.',
    'Zona o ciudad (opcional).',
  ]
  if (servicio || !conFoto) datos.push('Cita o contacto (opcional).')
  datos.push('Nombre del negocio (opcional): se dice una vez, tal cual.')
  if (conFoto) datos.push('La foto: del producto, del local o del trabajo, con buena luz y completo. Se sube en el panel Ponlo en venta, no aquí.')

  const reglas = [
    'Solo hechos que dijo el vendedor: toda cifra del anuncio debe aparecer en sus hechos.',
    'Envíos, entrega, zona, formas de pago, garantía, ofertas y disponibilidad: solo si el vendedor lo dijo con sus palabras. Querer el anuncio para WhatsApp no implica que haga envíos.',
    'Estado, calidad, marca y modelo: como los dijo, sin subirles.',
    'Lo que solo se ve en la foto no es un hecho. Lo que falta no se inventa: se omite.',
    'El personaje es ficticio, creado con IA: presenta en tercera persona y no se hace pasar por el vendedor, por quien hizo el producto ni por un cliente, salvo que el vendedor lo pida de forma explícita.',
    'Sin estadísticas, reseñas ni porcentajes inventados.',
  ]
  if (conFoto) reglas.push('El artículo que se ve es la foto real del vendedor: ningún modelo la redibuja y el personaje no la sostiene.')
  if (!conPrecio) reglas.push('No hay precio confirmado: el anuncio no muestra ninguno.')

  const encargo = [
    'Un texto corto con las palabras del vendedor: qué es y qué lo hace especial.',
    'En un renglón aparte, los datos que sí dio, así: Precio: 220 pesos. Horario: lunes a sábado. Entrega o envíos: entrego en el centro. Zona: Guadalajara.',
  ]
  if (fraseTono) encargo.push(`Al final, el tono que pidió: ${fraseTono}`)
  encargo.push(
    'Entre 8 y 2,000 caracteres. Nada que el vendedor no haya dicho.',
    'Hechos: una frase por cada hecho, como lo dijo; con ellos se revisan las cifras del encargo.',
  )

  return {
    nombre: conFoto ? 'Personaje que presenta, con la foto real' : 'Personaje que presenta el negocio',
    formato: `Video vertical 9:16 de unos 10 segundos: un personaje ficticio habla a cámara 8 segundos (máximo ${MAX_PALABRAS} palabras) y un cierre de texto de 2 a 3 segundos. Lleva voz; la música no se añade.`,
    partes,
    montajes: Object.entries(MONTAJES).map(([nombre, [con, sin]]) => ({ nombre, como_se_ve: conFoto ? con : sin })),
    montaje_nota: 'El panel Ponlo en venta elige uno de los tres al hacer el video; no hace falta pedirlo.',
    datos_a_pedir: datos,
    reglas,
    encargo,
    tono: fraseTono,
    despues: 'Con el encargo guardado, la persona toca Copiar encargo en este panel y lo pega en el panel Ponlo en venta, que hace el video y el texto para publicar.',
    origen: 'Método de Ponlo en venta: las reglas de su guionista y de su montaje. No incluye cifras de rendimiento.',
  }
}

/* ---------- Encargos guardados ---------- */
// `almacen` es deska.storage (o un sustituto en pruebas): { get, set, remove }.
// Un encargo por clave: una página con sdk menor a 7 manda como mucho 64 KB por llamada.
export const MAX_ENCARGOS = 50
const CLAVE_INDICE = 'indice'
const claveDe = (id) => `encargo.${id}`

async function leerIndice(almacen) {
  const v = await almacen.get(CLAVE_INDICE)
  const items = v && Array.isArray(v.items) ? v.items.filter((i) => i && typeof i.id === 'string') : []
  return { contador: v && Number.isInteger(v.contador) ? v.contador : 0, items }
}

const limpiarHechos = (hechos) =>
  (Array.isArray(hechos) ? hechos : [])
    .map((h) => recortar(String(h).trim(), 300))
    .filter(Boolean)
    .slice(0, 20)

// deska.storage escribe una clave a la vez y no tiene «comparar y cambiar»: el índice (leer → agregar → escribir) se puede
// pisar si dos guardados corren a la vez. Tres defensas, de la más barata a la más general:
//  1. Cada encargo tiene un ID propio, al azar: no sale del contador del índice, así que dos guardados nunca comparten clave.
//  2. Dentro de esta página, las escrituras del índice van en fila (una termina antes de que empiece la siguiente).
//  3. Antes de contestar ok se RELEE el índice: si otra ventana lo pisó, se vuelve a agregar. Sin el encargo en el índice
//     y en su clave no se anuncia éxito (se borra lo que quedó a medias y se contesta ok:false).
const filas = new WeakMap()
function enFila(almacen, tarea) {
  const p = (filas.get(almacen) || Promise.resolve()).then(tarea, tarea)
  filas.set(almacen, p.catch(() => {}))
  return p
}

// «e» + hasta 10 dígitos al azar (cabe en el id de 12 caracteres del esquema).
function idNuevo() {
  let n
  try {
    const a = new Uint32Array(2)
    globalThis.crypto.getRandomValues(a)
    n = (a[0] * 4294967296 + a[1]) % 1e10
  } catch {
    n = Math.floor(Math.random() * 1e10)
  }
  return `e${String(n).padStart(10, '0')}`
}

export async function guardarEncargo(almacen, { texto, hechos, con_foto: conFoto }) {
  const limpio = recortar(String(texto ?? '').trim(), 2000)
  if (!limpio) return { ok: false, error: 'invalid' }
  return enFila(almacen, async () => {
    let id = null
    try {
      let indice = await leerIndice(almacen)
      if (indice.items.length >= MAX_ENCARGOS) return { ok: false, error: 'failed' }
      for (let i = 0; i < 5 && !id; i++) {
        const candidato = idNuevo()
        if (!indice.items.some((x) => x.id === candidato) && !(await almacen.get(claveDe(candidato)))) id = candidato
      }
      if (!id) return { ok: false, error: 'failed' }
      const guardado = new Date().toISOString()
      await almacen.set(claveDe(id), { id, texto: limpio, hechos: limpiarHechos(hechos), ...(typeof conFoto === 'boolean' ? { con_foto: conFoto } : {}), guardado })
      for (let intento = 0; intento < 3; intento++) {
        if (indice.items.length >= MAX_ENCARGOS) break
        await almacen.set(CLAVE_INDICE, { contador: indice.contador + 1, items: [...indice.items, { id, guardado }] })
        indice = await leerIndice(almacen) // se relee: solo lo que de verdad quedó cuenta
        if (indice.items.some((x) => x.id === id) && (await almacen.get(claveDe(id)))) return { ok: true, revision: `r${indice.contador}.${id.slice(1)}` }
      }
    } catch {
      /* se limpia abajo y se contesta ok:false */
    }
    if (id) await almacen.remove(claveDe(id)).catch(() => {})
    return { ok: false, error: 'failed' }
  })
}

export async function encargosCompletos(almacen) {
  const { items } = await leerIndice(almacen)
  const todos = await Promise.all(items.map((i) => almacen.get(claveDe(i.id))))
  return todos.filter((e) => e && typeof e.texto === 'string').reverse() // el más nuevo primero
}

// ¿Las cifras del encargo están en sus hechos? Sin hechos no hay contra qué revisar: 'sin_hechos'.
export function cifrasDe(e) {
  const hechos = limpiarHechos(e?.hechos)
  if (!hechos.length) return { estado: 'sin_hechos', sin_respaldo: [] }
  const r = verificarAnuncio({ hechos, texto: e.texto })
  return { estado: r.veredicto === 'aprobado' ? 'verificadas' : 'sin_respaldo', sin_respaldo: r.cifras_sin_respaldo.map((c) => c.cifra) }
}
const fotoDe = (e) => (e.con_foto === true ? 'con_foto' : e.con_foto === false ? 'sin_foto' : 'sin_decir')

export async function listarEncargos(almacen) {
  const encargos = (await encargosCompletos(almacen)).slice(0, MAX_ENCARGOS).map((e) => ({
    id: recortar(e.id, 12),
    resumen: recortar(e.texto.replace(/\s+/g, ' '), 200),
    hechos_total: Math.min(Array.isArray(e.hechos) ? e.hechos.length : 0, 20),
    foto: fotoDe(e),
    cifras: cifrasDe(e).estado,
    guardado: recortar(e.guardado || '', 30),
  }))
  return { total: encargos.length, encargos }
}

export async function leerEncargo(almacen, { id }) {
  const clave = String(id ?? '').trim()
  const e = /^e\d{1,10}$/.test(clave) ? await almacen.get(claveDe(clave)) : null
  if (!e || typeof e.texto !== 'string') return { encontrado: false, id: recortar(clave, 12), texto: '', hechos: [], foto: 'sin_decir', cifras: 'sin_hechos', guardado: '' }
  return { encontrado: true, id: e.id, texto: recortar(e.texto, 2000), hechos: limpiarHechos(e.hechos), foto: fotoDe(e), cifras: cifrasDe(e).estado, guardado: recortar(e.guardado || '', 30) }
}

export function borrarEncargo(almacen, id) {
  // En la misma fila que los guardados: un borrado no pisa el índice de un guardado en curso (ni al revés).
  return enFila(almacen, async () => {
    const indice = await leerIndice(almacen)
    await almacen.set(CLAVE_INDICE, { contador: indice.contador, items: indice.items.filter((i) => i.id !== id) })
    await almacen.remove(claveDe(id))
  })
}

/* ---------- Despacho ---------- */
export const ACCIONES = {
  plan_de_anuncio: { kind: 'read', run: (input) => planDeAnuncio(input) },
  verificar_anuncio: { kind: 'read', run: (input) => verificarAnuncio(input) },
  guardar_encargo: { kind: 'write', run: (input, almacen) => guardarEncargo(almacen, input) },
  listar_encargos: { kind: 'read', run: (input, almacen) => listarEncargos(almacen) },
  leer_encargo: { kind: 'read', run: (input, almacen) => leerEncargo(almacen, input) },
}

export async function ejecutar(accion, input, almacen) {
  const a = ACCIONES[accion]
  if (!a) throw new Error(`Acción desconocida: ${accion}`)
  return a.run(input || {}, almacen)
}

// Si algo falla por dentro, se contesta igual (y dentro del esquema) para no dejar al agente esperando 30 s.
export function respuestaDeFallo(accion) {
  switch (accion) {
    case 'verificar_anuncio':
      return { veredicto: 'rechazado', resumen: 'No se pudo revisar el anuncio; no se da por bueno.', cifras_revisadas: 0, cifras_sin_respaldo: [] }
    case 'plan_de_anuncio':
      return { nombre: 'No disponible', formato: 'No se pudo preparar el plan.', partes: [], montajes: [], montaje_nota: '', datos_a_pedir: [], reglas: [], encargo: [], tono: '', despues: '', origen: 'Ponlo en venta' }
    case 'listar_encargos':
      return { total: 0, encargos: [] }
    case 'leer_encargo':
      return { encontrado: false, id: '', texto: '', hechos: [], foto: 'sin_decir', cifras: 'sin_hechos', guardado: '' }
    default:
      return { ok: false, error: 'failed' }
  }
}
