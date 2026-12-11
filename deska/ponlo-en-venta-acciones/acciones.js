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

/* ---------- plantilla_anuncio ---------- */
// Tomada de PLAN_SYSTEM (src/agent.mjs) y de «Qué proponemos» en docs/investigacion-anuncios.md.
// No trae cifras de rendimiento: la investigación no encontró datos sólidos por formato.
export function plantillaAnuncio({ tipo, tiene_precio: conPrecio }) {
  const reglasTexto = [
    'Se ve sin sonido la mayoría de las veces: todo debe entenderse leyendo.',
    'Texto mínimo y grande: de 5 a 7 palabras por pantalla.',
    'Escenas de 1.8 a 3.2 segundos; no repetir el mismo movimiento de cámara en escenas seguidas.',
    'Suena a la persona que vende, no a una tienda: conserva sus palabras y corrige solo la ortografía.',
    'Sin frases vacías ni tono de catálogo. Sin emojis en el video; con moderación en la publicación.',
    conPrecio
      ? 'En la publicación el precio aparece siempre, tal como lo dio el vendedor, y el texto cierra invitando a escribir.'
      : 'La publicación cierra invitando a escribir; el precio se sugiere al vendedor como mejora, no se inventa.',
  ]
  const reglasHonestidad = [
    'Solo hechos confirmados por el vendedor: toda cifra del video y de la publicación debe aparecer en lo que dijo.',
    'Lo que el vendedor no dijo (zona, envío, medidas, garantía, accesorios) no se menciona ni se insinúa.',
    'Sin estadísticas ni porcentajes inventados.',
  ]
  if (!conPrecio) reglasHonestidad.push('No hay precio confirmado: el anuncio no muestra ninguno.')
  const origen =
    'Síntesis del proyecto Ponlo en venta: las reglas de su director creativo y su investigación de formatos de anuncio. No incluye cifras de rendimiento.'

  if (tipo === 'servicio') {
    reglasHonestidad.push(
      'Si aparece un presentador, es un personaje ficticio: presenta el servicio y no se hace pasar por quien lo ofrece ni por un cliente. Sin reseñas inventadas.',
    )
    return {
      nombre: 'Presentación del servicio',
      formato: 'Video vertical 9:16 de 10 a 15 segundos. Puede no haber foto: texto grande o un presentador ficticio a cámara.',
      escenas: [
        {
          orden: 1,
          momento: 'apertura',
          segundos: '0 a 3',
          que_mostrar: 'El nombre del servicio en texto grande, o el presentador a cámara.',
          que_decir: conPrecio
            ? 'Qué servicio es y para quién, con el precio tal como lo dio el vendedor.'
            : 'Qué servicio es y para quién. Sin precio.',
        },
        {
          orden: 2,
          momento: 'datos',
          segundos: '3 a 10',
          que_mostrar: 'Dos o tres hechos confirmados, uno por tarjeta; con subtítulos si hay voz.',
          que_decir: 'Qué ofrece y lo que la gente pregunta primero (zona, horario, forma de atención), solo si el vendedor lo dijo.',
        },
        {
          orden: 3,
          momento: 'cierre',
          segundos: '10 a 14',
          que_mostrar: conPrecio ? 'Tarjeta final con el precio otra vez y el contacto que dio el vendedor.' : 'Tarjeta final con el contacto que dio el vendedor.',
          que_decir: 'Una invitación corta, por ejemplo «Mándame mensaje».',
        },
      ],
      reglas_texto: reglasTexto,
      reglas_honestidad: reglasHonestidad,
      origen,
    }
  }

  reglasHonestidad.push(
    'El video muestra el artículo real del vendedor, no uno parecido. El desgaste que se ve se enseña: la honestidad vende y evita reclamos.',
  )
  return {
    nombre: 'Oferta directa con el artículo real',
    formato: 'Video vertical 9:16 de 8 a 15 segundos para Marketplace o estados de WhatsApp, hecho con la foto real del artículo.',
    escenas: [
      {
        orden: 1,
        momento: 'apertura',
        segundos: '0 a 2',
        que_mostrar: 'El artículo completo. En dos segundos se decide si alguien se detiene.',
        que_decir: conPrecio ? 'Qué es y el precio tal como lo dio el vendedor.' : 'Qué es. Sin precio.',
      },
      {
        orden: 2,
        momento: 'detalle',
        segundos: '2 a 3',
        que_mostrar: 'De cerca, lo más bonito o lo que da confianza: lo hecho a mano, la marca legible o el desgaste real. Una zona distinta a la apertura.',
        que_decir: 'Una frase corta sobre ese detalle, con las palabras del vendedor.',
      },
      {
        orden: 3,
        momento: 'datos',
        segundos: '2 a 3',
        que_mostrar: 'Tarjeta de texto con el artículo de fondo.',
        que_decir: 'De 2 a 4 datos confirmados que contestan lo que la gente pregunta primero.',
      },
      {
        orden: 4,
        momento: 'cierre',
        segundos: '2 a 3',
        que_mostrar: conPrecio ? 'El artículo completo otra vez, con el precio grande.' : 'El artículo completo otra vez.',
        que_decir: 'Una invitación corta, por ejemplo «Mándame mensaje», y la zona o la entrega si el vendedor la confirmó.',
      },
    ],
    reglas_texto: reglasTexto,
    reglas_honestidad: reglasHonestidad,
    origen,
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

export async function guardarEncargo(almacen, { texto, hechos }) {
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
      await almacen.set(claveDe(id), { id, texto: limpio, hechos: limpiarHechos(hechos), guardado })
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

export async function listarEncargos(almacen) {
  const encargos = (await encargosCompletos(almacen)).slice(0, MAX_ENCARGOS).map((e) => ({
    id: recortar(e.id, 12),
    resumen: recortar(e.texto.replace(/\s+/g, ' '), 200),
    hechos_total: Math.min(Array.isArray(e.hechos) ? e.hechos.length : 0, 20),
    guardado: recortar(e.guardado || '', 30),
  }))
  return { total: encargos.length, encargos }
}

export async function leerEncargo(almacen, { id }) {
  const clave = String(id ?? '').trim()
  const e = /^e\d{1,10}$/.test(clave) ? await almacen.get(claveDe(clave)) : null
  if (!e || typeof e.texto !== 'string') return { encontrado: false, id: recortar(clave, 12), texto: '', hechos: [], guardado: '' }
  return { encontrado: true, id: e.id, texto: recortar(e.texto, 2000), hechos: limpiarHechos(e.hechos), guardado: recortar(e.guardado || '', 30) }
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
  verificar_anuncio: { kind: 'read', run: (input) => verificarAnuncio(input) },
  plantilla_anuncio: { kind: 'read', run: (input) => plantillaAnuncio(input) },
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
    case 'plantilla_anuncio':
      return { nombre: 'No disponible', formato: 'No se pudo preparar la plantilla.', escenas: [], reglas_texto: [], reglas_honestidad: [], origen: 'Ponlo en venta' }
    case 'listar_encargos':
      return { total: 0, encargos: [] }
    case 'leer_encargo':
      return { encontrado: false, id: '', texto: '', hechos: [], guardado: '' }
    default:
      return { ok: false, error: 'failed' }
  }
}
