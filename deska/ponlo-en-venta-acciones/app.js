/* Ponlo en venta: acciones.
 * Este panel es el MCP del producto dentro de Deska: otros agentes llaman sus acciones.
 * No declara `network` (Deska lo prohíbe a un panel con `agent`): todo se resuelve aquí mismo.
 */
import { ejecutar, respuestaDeFallo, verificarAnuncio, encargosCompletos, borrarEncargo, ACCIONES } from './acciones.js'

const $ = (id) => document.getElementById(id)
const almacen = {
  get: (clave) => deska.storage.get(clave),
  set: (clave, valor) => deska.storage.set(clave, valor),
  remove: (clave) => deska.storage.remove(clave),
}
let enPantalla = false

// 1. Escuchar ANTES de deska.ready(): si Deska arrancó esta página oculta para contestar una llamada,
//    esa llamada ya está esperando y sus 30 segundos ya corren.
deska.on('agent.action', async ({ callId, action, input }) => {
  let respuesta
  try {
    respuesta = await ejecutar(action, input, almacen)
  } catch (err) {
    console.warn(`${action} falló:`, err?.code || err?.message)
    respuesta = respuestaDeFallo(action)
  }
  try {
    await deska.agent.respond(callId, respuesta)
  } catch (err) {
    console.warn(`respond ${action}:`, err?.code)
  }
  if (enPantalla && ACCIONES[action]?.kind === 'write') pintarEncargos()
})

// 1 mientras la persona permite las acciones de este panel; 0 si las apagó.
deska.on('agent.connected', ({ tasks }) => {
  $('mcp-apagado').hidden = tasks > 0
})

// 2. Ahora sí: esperar a Deska.
await deska.ready()

// 'connector': Deska arrancó la página oculta para contestar; nadie la ve, así que no se dibuja nada.
if (deska.place !== 'connector') {
  enPantalla = true
  montar()
}

function montar() {
  $('p-revisar').addEventListener('click', probar)
  // Otra copia del panel (o la página oculta) guardó o borró un encargo.
  deska.on('storage', ({ key }) => {
    if (key === 'indice' || String(key).startsWith('encargo.')) pintarEncargos()
  })
  deska.on('visibility', ({ visible }) => {
    if (visible) pintarEncargos()
  })
  pintarEncargos()
}

function boton(texto, clase = 'boton') {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = clase
  b.textContent = texto
  return b
}

async function pintarEncargos() {
  let encargos = []
  try {
    encargos = await encargosCompletos(almacen)
  } catch (err) {
    console.warn('encargos:', err?.code)
    $('encargos-nota').textContent = 'No pude leer los encargos guardados.'
    return
  }
  $('encargos-vacio').hidden = encargos.length > 0
  $('encargos').replaceChildren(
    ...encargos.map((e) => {
      const hechos = Array.isArray(e.hechos) ? e.hechos : []
      const caja = document.createElement('div')
      caja.className = 'texto-bloque'

      const cab = document.createElement('div')
      cab.className = 'encabezado'
      const nombre = document.createElement('strong')
      const fecha = e.guardado ? new Date(e.guardado) : null
      nombre.textContent = fecha && !Number.isNaN(fecha.getTime()) ? `${e.id} · ${fecha.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}` : e.id
      const acciones = document.createElement('div')
      acciones.className = 'fila'
      const copiar = boton('Copiar')
      const borrar = boton('Borrar', 'boton-texto')
      acciones.append(copiar, borrar)
      cab.append(nombre, acciones)

      const texto = document.createElement('div')
      texto.className = 'contenido'
      texto.textContent = e.texto
      caja.append(cab, texto)

      if (hechos.length) {
        const lista = document.createElement('ul')
        lista.className = 'lista detalle'
        for (const h of hechos) {
          const li = document.createElement('li')
          li.textContent = h
          lista.append(li)
        }
        caja.append(lista)
      }

      copiar.addEventListener('click', async () => {
        const todo = hechos.length ? `${e.texto}\n\nHechos confirmados:\n${hechos.map((h) => `- ${h}`).join('\n')}` : e.texto
        try {
          // La copia va primero, dentro del clic: Deska la rechaza si el panel ya no tiene el foco.
          await deska.clipboard.write(todo)
          $('encargos-nota').textContent = 'Encargo copiado. Pégalo en el panel «Ponlo en venta».'
        } catch (err) {
          $('encargos-nota').textContent =
            err.code === 'not_focused' ? 'Toca el panel y vuelve a copiar.' : 'No se pudo copiar. Selecciona el texto y cópialo con el teclado.'
        }
      })

      // Borrar pide un segundo toque en vez de un cuadro de confirmación (el sandbox no los muestra).
      let armado = false
      borrar.addEventListener('click', async () => {
        if (!armado) {
          armado = true
          borrar.textContent = '¿Seguro? Toca otra vez'
          setTimeout(() => {
            armado = false
            borrar.textContent = 'Borrar'
          }, 4000)
          return
        }
        try {
          await borrarEncargo(almacen, e.id)
          $('encargos-nota').textContent = 'Encargo borrado.'
        } catch (err) {
          console.warn('borrar:', err?.code)
          $('encargos-nota').textContent = 'No se pudo borrar.'
        }
        pintarEncargos()
      })
      return caja
    }),
  )
}

// El probador usa la misma función que contesta a los agentes.
function probar() {
  const hechos = $('p-hechos')
    .value.split('\n')
    .map((h) => h.trim())
    .filter(Boolean)
  const r = verificarAnuncio({ hechos, texto: $('p-texto').value })
  $('p-veredicto').className = r.veredicto === 'aprobado' ? 'bien' : 'error'
  $('p-veredicto').textContent = `${r.veredicto === 'aprobado' ? 'Aprobado' : 'Rechazado'}: ${r.resumen}`
  $('p-lista').replaceChildren(
    ...r.cifras_sin_respaldo.map((c) => {
      const li = document.createElement('li')
      const cifra = document.createElement('strong')
      cifra.textContent = c.cifra
      li.append(cifra, ` en «${c.frase}»`)
      return li
    }),
  )
}
