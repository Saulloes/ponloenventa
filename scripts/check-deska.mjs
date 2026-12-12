#!/usr/bin/env node
// Validador local de los community panels de Deska (deska/*).
// Reglas tomadas de https://deska.dev/docs/panel-manifest, /panel-mcp, /panel-sandbox y /panel-sdk (leídas el 11-dic-2026).
// Deska sigue siendo la fuente de verdad: si «Load a folder» rechaza algo que esto dejó pasar, Deska tiene razón.
//
//   node scripts/check-deska.mjs                 revisa deska/ponlo-en-venta y deska/ponlo-en-venta-acciones
//   node scripts/check-deska.mjs ruta/al/panel   revisa otra carpeta
//
// Termina con código 1 si algún panel tiene errores.
import { readFile, readdir, lstat } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const POR_DEFECTO = ['deska/ponlo-en-venta', 'deska/ponlo-en-venta-acciones']

/* ---------- Reglas del manifiesto ---------- */
const CAMPOS = ['schema', 'id', 'name', 'version', 'description', 'author', 'icon', 'color', 'category', 'permissions', 'network', 'embeds', 'signedInEmbeds', 'goesWith', 'account', 'agent', 'sdk', 'contributes']
const PERMISOS = ['notify', 'open-url', 'clipboard-write', 'account', 'agent', 'rooms', 'sync']
const CATEGORIAS = ['productivity', 'media', 'dev', 'ambient', 'other']
const TIPOS_ARCHIVO = ['html', 'js', 'mjs', 'css', 'json', 'svg', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'woff2', 'md', 'txt', 'mp3', 'ogg', 'wav', 'm4a', 'mp4', 'webm']
const TIPOS_CODIGO = ['html', 'js', 'mjs', 'css', 'json', 'svg']
const ID = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/ // sin «+build»: Deska no lo acepta
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/
const COLOR = /^#[0-9a-fA-F]{6}$/
const DISPOSITIVO_WINDOWS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁤﻿]/
const PARECE_DESKA = /(^|[^a-z])(deska|dex)([^a-z]|$)|(^|\s)deska/i
const IDS_RESERVADOS = ['deska', 'dex', 'ask-dex', 'claude', 'codex', 'cursor', 'opencode', 'antigravity', 'gemini', 'openai', 'anthropic', 'terminal', 'browser', 'editor', 'todo', 'pomodoro', 'music', 'youtube', 'spotify', 'sticky-note', 'extras', 'library', 'community', 'settings', 'official', 'sdk', 'api', 'admin', 'apply']
const NOMBRE_ACCION = /^[a-z][a-z0-9_]{0,39}$/
const NOMBRE_PROPIEDAD = /^[A-Za-z][A-Za-z0-9_]{0,39}$/
const VALOR_ENUM = /^[A-Za-z0-9 ._-]{1,64}$/
const REVISION = /^[A-Za-z0-9._-]{1,64}$/
const ERRORES_WRITE = ['invalid', 'conflict', 'not_found', 'failed']
const LARGO = (s) => [...s].length

function texto(errores, campo, valor, max) {
  if (typeof valor !== 'string' || valor.trim() === '') return errores.push(`"${campo}" es obligatorio.`)
  if (LARGO(valor.trim()) > max) errores.push(`"${campo}" tiene ${LARGO(valor.trim())} caracteres; el límite es ${max}.`)
  if (INVISIBLE.test(valor)) errores.push(`"${campo}" tiene un salto de línea o un carácter invisible o de control.`)
}

/* ---------- Esquemas de las acciones (subconjunto de JSON Schema de Deska) ---------- */
function revisarEsquema(errores, nodo, donde, { nivel, lado }) {
  if (!nodo || typeof nodo !== 'object' || Array.isArray(nodo)) return errores.push(`${donde}: debe ser un esquema (objeto).`)
  if (nivel > 4) return errores.push(`${donde}: los esquemas anidan como máximo 4 niveles (este es el ${nivel}).`)
  const permitidas = {
    object: ['type', 'description', 'properties', 'required', 'additionalProperties'],
    string: ['type', 'description', 'maxLength', 'enum', 'format'],
    number: ['type', 'description', 'minimum', 'maximum'],
    integer: ['type', 'description', 'minimum', 'maximum'],
    boolean: ['type', 'description'],
    array: ['type', 'description', 'items', 'maxItems'],
  }
  if (typeof nodo.type !== 'string' || !permitidas[nodo.type]) return errores.push(`${donde}: "type" debe ser uno de object, string, number, integer, boolean, array (no una lista de tipos).`)
  for (const k of Object.keys(nodo)) if (!permitidas[nodo.type].includes(k)) errores.push(`${donde}: la palabra "${k}" no se acepta en un ${nodo.type}.`)
  if (nodo.description !== undefined) {
    if (typeof nodo.description !== 'string' || LARGO(nodo.description) < 1 || LARGO(nodo.description) > 200) errores.push(`${donde}.description: de 1 a 200 caracteres.`)
    else if (INVISIBLE.test(nodo.description)) errores.push(`${donde}.description: tiene caracteres invisibles.`)
  }
  if (nodo.type === 'object') {
    const props = nodo.properties ?? {}
    if (typeof props !== 'object' || Array.isArray(props)) return errores.push(`${donde}.properties: debe ser un objeto.`)
    const nombres = Object.keys(props)
    if (nombres.length > 32) errores.push(`${donde}: ${nombres.length} propiedades; el máximo es 32.`)
    for (const n of nombres) {
      if (!NOMBRE_PROPIEDAD.test(n)) errores.push(`${donde}.properties: el nombre "${n}" no cumple [A-Za-z][A-Za-z0-9_]{0,39}.`)
      revisarEsquema(errores, props[n], `${donde}.properties.${n}`, { nivel: nivel + 1, lado })
    }
    if (nodo.required !== undefined) {
      if (!Array.isArray(nodo.required)) errores.push(`${donde}.required: debe ser una lista.`)
      else for (const r of nodo.required) if (!nombres.includes(r)) errores.push(`${donde}.required: "${r}" no está en properties.`)
    }
    if (nodo.additionalProperties !== undefined && nodo.additionalProperties !== false) errores.push(`${donde}.additionalProperties: se omite o es false.`)
  }
  if (nodo.type === 'string') {
    if (!Number.isInteger(nodo.maxLength) || nodo.maxLength < 1 || nodo.maxLength > 4000) errores.push(`${donde}: un string necesita "maxLength", un entero de 1 a 4000.`)
    if (nodo.enum !== undefined) {
      if (!Array.isArray(nodo.enum) || nodo.enum.length < 1 || nodo.enum.length > 50 || new Set(nodo.enum).size !== nodo.enum.length) errores.push(`${donde}.enum: de 1 a 50 valores distintos.`)
      else for (const v of nodo.enum) {
        if (typeof v !== 'string' || !VALOR_ENUM.test(v)) errores.push(`${donde}.enum: "${v}" debe tener de 1 a 64 letras, dígitos, espacios, puntos, guiones bajos o guiones.`)
        else if (Number.isInteger(nodo.maxLength) && v.length > nodo.maxLength) errores.push(`${donde}.enum: "${v}" pasa de maxLength.`)
      }
      if (nodo.format !== undefined) errores.push(`${donde}: "format" nunca va con "enum".`)
    }
    if (nodo.format !== undefined) {
      const esperado = lado === 'input' ? 'deska-image' : 'deska-file'
      if (nodo.format !== esperado) errores.push(`${donde}.format: en ${lado} solo se acepta "${esperado}".`)
    }
  }
  if (nodo.type === 'number' || nodo.type === 'integer') {
    for (const k of ['minimum', 'maximum']) if (nodo[k] !== undefined && typeof nodo[k] !== 'number') errores.push(`${donde}.${k}: debe ser un número.`)
    if (typeof nodo.minimum === 'number' && typeof nodo.maximum === 'number' && nodo.minimum > nodo.maximum) errores.push(`${donde}: minimum es mayor que maximum.`)
  }
  if (nodo.type === 'array') {
    if (!Number.isInteger(nodo.maxItems) || nodo.maxItems < 1 || nodo.maxItems > 100) errores.push(`${donde}: un array necesita "maxItems", un entero de 1 a 100.`)
    if (nodo.items === undefined) errores.push(`${donde}: un array necesita "items" (un solo esquema).`)
    else revisarEsquema(errores, nodo.items, `${donde}.items`, { nivel: nivel + 1, lado })
  }
}

function sinDescripciones(nodo) {
  if (!nodo || typeof nodo !== 'object') return nodo
  if (Array.isArray(nodo)) return nodo.map(sinDescripciones)
  const copia = {}
  for (const [k, v] of Object.entries(nodo)) {
    if (k === 'description' && typeof v === 'string' && nodo.type) continue
    copia[k] = k === 'properties' ? Object.fromEntries(Object.entries(v).map(([n, s]) => [n, sinDescripciones(s)])) : sinDescripciones(v)
  }
  return copia
}

function revisarManifiesto(m) {
  const errores = []
  const avisos = []
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { errores: ['panel.json debe ser un objeto.'], avisos }
  for (const k of Object.keys(m)) if (!CAMPOS.includes(k)) errores.push(`Campo desconocido "${k}" (Deska rechaza el paquete).`)
  if (m.schema !== 1) errores.push('"schema" debe ser 1.')

  if (typeof m.id !== 'string' || !ID.test(m.id)) errores.push('"id": de 3 a 40 minúsculas, dígitos y guiones; empieza y termina con letra o dígito.')
  else {
    if (DISPOSITIVO_WINDOWS.test(m.id) || m.id === 'constructor') errores.push(`"id" no puede ser "${m.id}".`)
    if (m.id.startsWith('dev-') || m.id.startsWith('deska-') || IDS_RESERVADOS.includes(m.id)) errores.push(`"id" "${m.id}" está reservado: deska.dev lo rechaza al enviar.`)
  }
  texto(errores, 'name', m.name, 40)
  texto(errores, 'description', m.description, 140)
  texto(errores, 'author', m.author, 40)
  for (const campo of ['name', 'author']) if (typeof m[campo] === 'string' && PARECE_DESKA.test(m[campo])) errores.push(`"${campo}" no puede leerse como propio de Deska (palabras «Deska…» o «Dex»).`)
  if (typeof m.version !== 'string' || !SEMVER.test(m.version) || m.version.length > 64) errores.push('"version" debe ser semver, como 1.0.0 (sin «+build»).')
  if (m.icon !== undefined && (typeof m.icon !== 'string' || !['svg', 'png', 'webp'].includes(extname(m.icon).slice(1).toLowerCase()))) errores.push('"icon" debe ser la ruta de un .svg, .png o .webp del paquete.')
  if (m.icon === undefined) avisos.push('Sin "icon": el Marketplace dibuja la tarjeta sin icono.')
  if (m.color !== undefined && !COLOR.test(m.color)) errores.push('"color" debe ser #rrggbb.')
  if (m.category !== undefined && !CATEGORIAS.includes(m.category)) errores.push(`"category" debe ser una de: ${CATEGORIAS.join(', ')}.`)

  const permisos = m.permissions ?? []
  if (!Array.isArray(permisos)) errores.push('"permissions" debe ser una lista.')
  else for (const p of permisos) if (!PERMISOS.includes(p)) errores.push(`Permiso desconocido "${p}". Conocidos: ${PERMISOS.join(', ')}.`)
  const tiene = (p) => Array.isArray(permisos) && permisos.includes(p)

  const red = m.network ?? []
  if (!Array.isArray(red)) errores.push('"network" debe ser una lista de hosts.')
  else {
    if (red.length > 20) errores.push('"network": máximo 20 hosts.')
    for (const h of red) if (typeof h !== 'string' || !HOST.test(h)) errores.push(`"network": "${h}" no es un nombre de host (sin esquema, puerto, ruta, comodín ni IP; en minúsculas).`)
  }
  for (const h of Array.isArray(m.embeds) ? m.embeds : []) if (typeof h !== 'string' || !HOST.test(h)) errores.push(`"embeds": "${h}" no es un nombre de host.`)
  if (m.embeds !== undefined && (!Array.isArray(m.embeds) || m.embeds.length > 10)) errores.push('"embeds": lista de hasta 10 hosts.')
  if (m.signedInEmbeds && !(Array.isArray(m.embeds) && m.embeds.length)) errores.push('"signedInEmbeds" necesita hosts en "embeds".')

  // contributes
  const c = m.contributes
  if (!c || typeof c !== 'object' || !c.panel || typeof c.panel !== 'object') errores.push('"contributes.panel" es obligatorio.')
  else {
    if (typeof c.panel.entry !== 'string' || extname(c.panel.entry).toLowerCase() !== '.html') errores.push('"contributes.panel.entry" debe apuntar a una página .html.')
    if (c.panel.scope !== undefined && !['workspace', 'global'].includes(c.panel.scope)) errores.push('"contributes.panel.scope" debe ser workspace o global.')
    if (c.panel.size !== undefined) for (const k of ['width', 'height']) if (!Number.isInteger(c.panel.size?.[k]) || c.panel.size[k] < 120 || c.panel.size[k] > 4000) errores.push(`"contributes.panel.size.${k}": entero de 120 a 4000.`)
    for (const k of Object.keys(c)) if (!['panel', 'extras', 'files'].includes(k)) avisos.push(`"contributes.${k}" es desconocido y Deska lo ignora.`)
    if (c.extras !== undefined) {
      texto(errores, 'contributes.extras.title', c.extras.title, 40)
      if (c.extras.view !== undefined && extname(String(c.extras.view)).toLowerCase() !== '.html') errores.push('"contributes.extras.view" debe ser una página .html.')
    }
  }

  // agent: el MCP del panel
  const agente = m.agent
  if (tiene('agent') !== (agente !== undefined)) errores.push('El permiso "agent" y el objeto "agent" se necesitan uno al otro.')
  if (agente !== undefined) {
    if (!agente || typeof agente !== 'object' || Array.isArray(agente)) errores.push('"agent" debe ser un objeto { summary?, actions }.')
    else {
      for (const k of Object.keys(agente)) if (!['summary', 'actions'].includes(k)) errores.push(`"agent.${k}": el objeto solo acepta "summary" y "actions".`)
      if (agente.summary !== undefined) {
        const s = typeof agente.summary === 'string' ? agente.summary.trim() : ''
        if (LARGO(s) < 1 || LARGO(s) > 200) errores.push(`"agent.summary" tiene ${LARGO(s)} caracteres; va de 1 a 200.`)
        if (INVISIBLE.test(s)) errores.push('"agent.summary" tiene un salto de línea o un carácter invisible o de control.')
      }
      // RESTRICCIÓN CLAVE: lo que un agente le da al panel no sale a ningún sitio.
      if (Array.isArray(m.network) && m.network.length) errores.push('Un paquete con "agent" no puede declarar hosts en "network".')
      if (m.embeds !== undefined) errores.push('Un paquete con "agent" no puede declarar "embeds".')
      if (m.signedInEmbeds !== undefined) errores.push('Un paquete con "agent" no puede declarar "signedInEmbeds".')
      if (tiene('account') || m.account !== undefined) errores.push('Un paquete con "agent" no puede declarar "account".')
      if (tiene('open-url')) errores.push('Un paquete con "agent" no puede declarar el permiso "open-url".')

      const acciones = agente.actions
      if (!Array.isArray(acciones) || acciones.length < 1 || acciones.length > 16) errores.push('"agent.actions": de 1 a 16 acciones.')
      else {
        const vistos = new Set()
        acciones.forEach((a, i) => {
          const donde = `agent.actions[${i}]`
          if (!a || typeof a !== 'object') return errores.push(`${donde}: debe ser un objeto.`)
          for (const k of Object.keys(a)) if (!['name', 'description', 'kind', 'input', 'output'].includes(k)) errores.push(`${donde}.${k}: una acción solo acepta name, description, kind, input y output.`)
          if (typeof a.name !== 'string' || !NOMBRE_ACCION.test(a.name)) errores.push(`${donde}.name: "${a.name}" no cumple [a-z][a-z0-9_]{0,39}.`)
          else {
            if (vistos.has(a.name)) errores.push(`${donde}.name: "${a.name}" está repetido.`)
            vistos.add(a.name)
            const herramienta = `${String(m.id).replaceAll('-', '_')}__${a.name}`
            if (herramienta.length > 64) avisos.push(`${donde}: la herramienta "${herramienta}" pasa de 64 caracteres; solo se alcanzará con panel_action.`)
          }
          if (typeof a.description !== 'string' || LARGO(a.description) < 1 || LARGO(a.description) > 300) errores.push(`${donde}.description: de 1 a 300 caracteres (tiene ${typeof a.description === 'string' ? LARGO(a.description) : 0}).`)
          else if (INVISIBLE.test(a.description)) errores.push(`${donde}.description: texto plano, sin saltos de línea ni caracteres invisibles.`)
          if (!['read', 'write'].includes(a.kind)) errores.push(`${donde}.kind: debe ser "read" o "write".`)
          if (!a.input || a.input.type !== 'object') errores.push(`${donde}.input: la raíz debe ser un esquema de tipo object.`)
          else revisarEsquema(errores, a.input, `${donde}.input`, { nivel: 1, lado: 'input' })
          if (a.kind === 'read') {
            if (!a.output || a.output.type !== 'object') errores.push(`${donde}.output: obligatorio en un read, con raíz de tipo object.`)
            else revisarEsquema(errores, a.output, `${donde}.output`, { nivel: 1, lado: 'output' })
          }
          if (a.kind === 'write' && a.output !== undefined) errores.push(`${donde}.output: un write no lleva "output".`)
        })
        const listado = JSON.stringify(acciones.map((a) => sinDescripciones({ name: a.name, kind: a.kind, description: a.description, input: a.input, output: a.output })))
        const bytes = Buffer.byteLength(listado)
        if (bytes > 8192) avisos.push(`El listado de acciones pesa ${bytes} bytes; panels_connected reparte 8 KB entre todos los paneles y deja fuera lo que no quepa.`)
      }
    }
  }
  if (tiene('account') && !agente) {
    if (!m.account || typeof m.account.privacy !== 'string' || !m.account.privacy.startsWith('https://')) errores.push('El permiso "account" necesita "account.privacy" (https).')
    if (!red.length) errores.push('Sign in with Deska necesita al menos un host en "network".')
  }

  // sdk mínimo según lo declarado
  const necesita = [[1, 'un panel básico']]
  if (m.embeds !== undefined) necesita.push([2, '"embeds"'])
  if (c?.extras?.keepAlive !== undefined) necesita.push([3, '"contributes.extras.keepAlive"'])
  if (tiene('account') || m.account !== undefined) necesita.push([4, '"account"'])
  if (agente !== undefined) necesita.push([4, '"agent"'])
  if (c?.extras?.sizes !== undefined) necesita.push([5, '"contributes.extras.sizes"'])
  if (c?.files !== undefined) necesita.push([6, '"contributes.files"'])
  if (agente?.summary !== undefined) necesita.push([8, '"agent.summary"'])
  if (tiene('sync')) necesita.push([8, 'el permiso "sync"'])
  const [minimo, motivo] = necesita.reduce((a, b) => (b[0] > a[0] ? b : a))
  const sdk = m.sdk ?? 1
  if (!Number.isInteger(sdk) || sdk < 1) errores.push('"sdk" debe ser un entero desde 1.')
  else if (sdk < minimo) errores.push(`Un paquete con ${motivo} necesita "sdk": ${minimo} o posterior (declara ${sdk}).`)
  else if (sdk > minimo) avisos.push(`"sdk": ${sdk} es mayor que lo que el panel usa (${minimo}): un Deska anterior lo rechazará sin necesidad.`)

  return { errores, avisos }
}

/* ---------- Archivos y código ---------- */
async function listar(dir, base = '') {
  const salida = []
  for (const entrada of await readdir(join(dir, base), { withFileTypes: true })) {
    if (entrada.name.startsWith('.') || entrada.name === '__MACOSX') continue
    const rel = base ? `${base}/${entrada.name}` : entrada.name
    const info = await lstat(join(dir, rel))
    if (info.isDirectory()) salida.push(...(await listar(dir, rel)))
    else salida.push({ ruta: rel, plano: info.isFile(), bytes: info.size })
  }
  return salida
}

const PROHIBIDO = [
  [/\blocalStorage\b/, 'localStorage no existe en el sandbox: usar deska.storage'],
  [/\bsessionStorage\b/, 'sessionStorage no existe en el sandbox: usar deska.storage'],
  [/\bindexedDB\b/, 'indexedDB no existe en el sandbox: usar deska.storage o deska.files'],
  [/document\.cookie/, 'las cookies no se guardan en el sandbox'],
  [/(^|[^.\w])alert\s*\(/, 'alert() no hace nada en el sandbox'],
  [/(^|[^.\w])confirm\s*\(/, 'confirm() no hace nada en el sandbox'],
  [/(^|[^.\w])prompt\s*\(/, 'prompt() no hace nada en el sandbox'],
  [/\beval\s*\(/, 'eval está prohibido por la política del panel'],
  [/new\s+Function\b/, 'new Function está prohibido por la política del panel'],
  [/set(?:Timeout|Interval)\s*\(\s*['"`]/, 'los temporizadores con texto están prohibidos'],
  [/window\.open\s*\(/, 'window.open no hace nada: usar deska.openUrl'],
  [/target\s*=\s*["']_blank/, 'target="_blank" no hace nada: usar deska.openUrl'],
  [/<a\b[^>]*\sdownload\b/i, 'las descargas se rechazan: usar deska.files.save'],
  [/<(iframe|object|embed)\b/i, 'un panel no puede enmarcar nada: usar deska.embed'],
  [/navigator\.clipboard/, 'navigator.clipboard se rechaza: usar deska.clipboard.write'],
  [/execCommand\s*\(/, 'execCommand no copia sin permiso: usar deska.clipboard.write'],
  [/serviceWorker/, 'los service workers no están disponibles'],
  [/\bWebAssembly\b/, 'WebAssembly no está disponible'],
  [/\bRTCPeerConnection\b/, 'WebRTC se elimina en el sandbox'],
  [/location\.(href|assign|replace)\s*[=(]/, 'navegar el marco desconecta el panel'],
  [/<form\b[^>]*\saction\s*=/i, 'los formularios no navegan: manejar submit con script'],
  [/@import\b/, 'las hojas de estilo solo se cargan desde el paquete'],
  [/<script\b[^>]*\ssrc\s*=\s*["'](?:https?:)?\/\//i, 'los scripts solo se cargan desde el paquete (sin CDN)'],
  [/<link\b[^>]*\shref\s*=\s*["'](?:https?:)?\/\//i, 'las hojas de estilo y fuentes solo se cargan desde el paquete (sin CDN)'],
  [/\bimport\s*(?:\(|[^'"]*from\s*)\s*["'](?:https?:)?\/\//, 'los módulos solo se importan desde el paquete (sin CDN)'],
]
const USO_DE_PERMISO = [
  [/deska\.clipboard\./, 'clipboard-write', 'deska.clipboard'],
  [/deska\.notify\s*\(/, 'notify', 'deska.notify'],
  [/deska\.openUrl\s*\(/, 'open-url', 'deska.openUrl'],
  [/deska\.account\./, 'account', 'deska.account'],
  [/deska\.agent\./, 'agent', 'deska.agent'],
  [/deska\.sync\./, 'sync', 'deska.sync'],
]

async function revisarCarpeta(dir, m, errores, avisos) {
  const archivos = await listar(dir)
  const rutas = new Set(archivos.map((f) => f.ruta))
  if (archivos.length >= 5000) errores.push(`La carpeta tiene ${archivos.length} archivos; Deska rechaza 5,000 o más.`)
  const enMinusculas = new Map()
  let bytesCodigo = 0
  for (const f of archivos) {
    const ext = extname(f.ruta).slice(1).toLowerCase()
    if (f.ruta.startsWith('screenshots/')) continue
    if (!f.plano) errores.push(`${f.ruta}: solo archivos planos (sin enlaces simbólicos).`)
    if (f.ruta.length > 200) errores.push(`${f.ruta}: la ruta pasa de 200 caracteres.`)
    if (f.ruta.startsWith('__deska/')) errores.push(`${f.ruta}: nada puede vivir bajo __deska/.`)
    if (!TIPOS_ARCHIVO.includes(ext)) errores.push(`${f.ruta}: este tipo de archivo no se permite en un paquete.`)
    if (['mp3', 'ogg', 'wav', 'm4a', 'mp4', 'webm'].includes(ext)) avisos.push(`${f.ruta}: la guía del sandbox pide transmitir audio y video desde un host declarado, no empacarlos.`)
    if (f.ruta.split('/').some((s) => /[:*?"<>|\\]/.test(s) || /[. ]$/.test(s) || DISPOSITIVO_WINDOWS.test(s))) errores.push(`${f.ruta}: nombre que Windows no puede escribir.`)
    const baja = f.ruta.toLowerCase()
    if (enMinusculas.has(baja)) errores.push(`${f.ruta} y ${enMinusculas.get(baja)} solo difieren en mayúsculas.`)
    enMinusculas.set(baja, f.ruta)
    if (TIPOS_CODIGO.includes(ext)) bytesCodigo += f.bytes
  }
  if (bytesCodigo > 20 * 1024 * 1024) errores.push('Las páginas y el código pasan de 20 MB.')
  for (const ruta of [m.contributes?.panel?.entry, m.contributes?.extras?.view, m.icon].filter((r) => typeof r === 'string')) {
    if (ruta.startsWith('/') || ruta.includes('..') || ruta.includes('\\')) errores.push(`${ruta}: debe ser una ruta relativa dentro del paquete.`)
    else if (!rutas.has(ruta)) errores.push(`${ruta} se nombra en panel.json pero no está en el paquete.`)
  }
  const capturas = archivos.filter((f) => f.ruta.startsWith('screenshots/'))
  if (!capturas.length) avisos.push('Sin screenshots/: hacen falta de 1 a 5 capturas para ENVIAR al Marketplace (no para «Load a folder»).')
  else if (capturas.length > 5) errores.push('screenshots/: máximo 5 imágenes.')

  // Código
  const red = Array.isArray(m.network) ? m.network : []
  const permisos = Array.isArray(m.permissions) ? m.permissions : []
  const fuentes = {}
  for (const f of archivos) {
    const ext = extname(f.ruta).slice(1).toLowerCase()
    if (!['html', 'js', 'mjs', 'css', 'svg'].includes(ext) || !f.plano) continue
    const src = await readFile(join(dir, f.ruta), 'utf8')
    fuentes[f.ruta] = src
    src.split('\n').forEach((linea, i) => {
      const aqui = `${f.ruta}:${i + 1}`
      if (/http:\/\/(?!www\.w3\.org\/)/.test(linea)) errores.push(`${aqui}: «http://» no se permite; un panel solo alcanza hosts por https.`)
      for (const [patron, motivo] of PROHIBIDO) if (patron.test(linea)) errores.push(`${aqui}: ${motivo}.`)
      for (const h of linea.matchAll(/https:\/\/([A-Za-z0-9.-]+)/g)) {
        if (ext !== 'svg' && !red.includes(h[1].toLowerCase())) errores.push(`${aqui}: el host "${h[1]}" no está en "network" (si es solo documentación, quítalo del código).`)
      }
    })
    if (['js', 'mjs', 'html'].includes(ext)) {
      for (const [patron, permiso, nombre] of USO_DE_PERMISO) if (patron.test(src) && !permisos.includes(permiso)) errores.push(`${f.ruta}: usa ${nombre} sin el permiso "${permiso}" en panel.json.`)
      if (/\bfetch\s*\(/.test(src) && !red.length) errores.push(`${f.ruta}: usa fetch() pero "network" está vacío: el panel no alcanza internet.`)
      for (const imp of src.matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g)) {
        const destino = join(dirname(f.ruta), imp[1]).replaceAll('\\', '/')
        if (!rutas.has(destino)) errores.push(`${f.ruta}: importa ${imp[1]}, que no está en el paquete.`)
      }
    }
    if (ext === 'svg' && /<script\b|\son[a-z]+\s*=/i.test(src)) errores.push(`${f.ruta}: un icono no debe llevar script.`)
  }

  // Página de entrada: el SDK primero, como script clásico
  const entrada = m.contributes?.panel?.entry
  const html = fuentes[entrada]
  if (html) {
    const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)].map((s) => s[1])
    const sdk = scripts.findIndex((a) => /src\s*=\s*["']\/__deska\/sdk\.js["']/.test(a))
    if (sdk === -1) errores.push(`${entrada}: falta <script src="/__deska/sdk.js"></script>.`)
    else {
      if (sdk !== 0) errores.push(`${entrada}: /__deska/sdk.js debe ser el primer script.`)
      if (/type\s*=\s*["']module["']|\b(async|defer)\b/.test(scripts[sdk])) errores.push(`${entrada}: /__deska/sdk.js se carga como script clásico (sin type="module", async ni defer).`)
    }
    for (const ref of html.matchAll(/<(?:script|link)\b[^>]*\s(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
      if (ref[1] === '/__deska/sdk.js' || /^(https?:)?\/\//.test(ref[1])) continue
      if (!rutas.has(ref[1])) errores.push(`${entrada}: carga ${ref[1]}, que no está en el paquete.`)
    }
  }
  const js = Object.entries(fuentes).filter(([r]) => /\.m?js$/.test(r))
  if (!js.some(([, s]) => /deska\.ready\s*\(/.test(s)) && !/deska\.ready\s*\(/.test(html || '')) errores.push('Ningún script llama a deska.ready(): nada de Deska funciona antes.')

  // Panel con acciones: escuchar antes de ready, contestar, y cubrir cada acción declarada
  if (m.agent && Array.isArray(m.agent.actions)) {
    const conEscucha = js.find(([, s]) => /deska\.on\(\s*['"]agent\.action['"]/.test(s))
    if (!conEscucha) errores.push('Declara "agent" pero ningún script escucha deska.on(\'agent.action\', …).')
    else {
      const [ruta, conComentarios] = conEscucha
      const s = conComentarios.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '') // el orden se mide en el código, no en los comentarios
      const escucha = s.search(/deska\.on\(\s*['"]agent\.action['"]/)
      const listo = s.search(/deska\.ready\s*\(/)
      if (listo !== -1 && listo < escucha) errores.push(`${ruta}: deska.on('agent.action') debe registrarse ANTES de deska.ready().`)
      if (!js.some(([, x]) => /deska\.agent\.respond\s*\(/.test(x))) errores.push('Nadie llama a deska.agent.respond(callId, resultado).')
      if (!/deska\.place\s*[!=]==?\s*['"]connector['"]/.test(js.map(([, x]) => x).join('\n'))) avisos.push("El código no distingue deska.place === 'connector' (la página arrancada oculta).")
    }
    const todo = js.map(([, s]) => s).join('\n')
    for (const a of m.agent.actions) if (typeof a?.name === 'string' && !new RegExp(`\\b${a.name}\\b`).test(todo)) errores.push(`La acción "${a.name}" está declarada pero el código no la nombra.`)
  }

  // Host del servidor: un solo dato, en dos líneas que deben coincidir
  for (const [ruta, s] of js) {
    const host = s.match(/^const HOST = ['"]([^'"]+)['"]/m)
    if (!host) continue
    if (red.length !== 1 || red[0] !== host[1]) errores.push(`${ruta}: HOST es "${host[1]}" pero "network" es ${JSON.stringify(red)}; deben coincidir.`)
    if (host[1].endsWith('.example')) avisos.push(`El host sigue siendo el marcador "${host[1]}": cámbialo en ${ruta} y en panel.json tras el despliegue.`)
  }
}

/* ---------- Prueba de las acciones contra sus propios esquemas (sin Deska) ---------- */
function cumple(valor, esquema, donde, fallos) {
  if (esquema.type === 'object') {
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return fallos.push(`${donde}: se esperaba un objeto.`)
    const props = esquema.properties || {}
    for (const k of Object.keys(valor)) if (!(k in props)) fallos.push(`${donde}: propiedad "${k}" no listada.`)
    for (const r of esquema.required || []) if (valor[r] === undefined) fallos.push(`${donde}: falta "${r}".`)
    for (const [k, s] of Object.entries(props)) if (valor[k] !== undefined) cumple(valor[k], s, `${donde}.${k}`, fallos)
  } else if (esquema.type === 'string') {
    if (typeof valor !== 'string') return fallos.push(`${donde}: se esperaba texto.`)
    if (valor.length > esquema.maxLength) fallos.push(`${donde}: ${valor.length} caracteres; maxLength es ${esquema.maxLength}.`)
    if (esquema.enum && !esquema.enum.includes(valor)) fallos.push(`${donde}: "${valor}" no está en enum.`)
    if (/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(valor)) fallos.push(`${donde}: medio carácter (par sustituto incompleto).`)
  } else if (esquema.type === 'integer' || esquema.type === 'number') {
    if (typeof valor !== 'number' || (esquema.type === 'integer' && !Number.isInteger(valor))) return fallos.push(`${donde}: se esperaba ${esquema.type}.`)
    if (esquema.minimum !== undefined && valor < esquema.minimum) fallos.push(`${donde}: menor que minimum.`)
    if (esquema.maximum !== undefined && valor > esquema.maximum) fallos.push(`${donde}: mayor que maximum.`)
  } else if (esquema.type === 'boolean') {
    if (typeof valor !== 'boolean') fallos.push(`${donde}: se esperaba true o false.`)
  } else if (esquema.type === 'array') {
    if (!Array.isArray(valor)) return fallos.push(`${donde}: se esperaba una lista.`)
    if (valor.length > esquema.maxItems) fallos.push(`${donde}: ${valor.length} elementos; maxItems es ${esquema.maxItems}.`)
    valor.forEach((v, i) => cumple(v, esquema.items, `${donde}[${i}]`, fallos))
  }
}

function cumpleWrite(r, donde, fallos) {
  if (!r || typeof r !== 'object') return fallos.push(`${donde}: un write contesta { ok, revision?, error? }.`)
  for (const k of Object.keys(r)) if (!['ok', 'revision', 'error'].includes(k)) fallos.push(`${donde}: clave "${k}" no permitida en la respuesta de un write.`)
  if (typeof r.ok !== 'boolean') fallos.push(`${donde}: "ok" debe ser true o false.`)
  if (r.revision !== undefined && (typeof r.revision !== 'string' || !REVISION.test(r.revision))) fallos.push(`${donde}: "revision" de 1 a 64 letras, dígitos, punto, guion bajo o guion.`)
  if (r.error !== undefined && (r.ok !== false || !ERRORES_WRITE.includes(r.error))) fallos.push(`${donde}: "error" solo con ok:false y uno de ${ERRORES_WRITE.join(', ')}.`)
}

function memoria() {
  const datos = new Map()
  const copia = (v) => JSON.parse(JSON.stringify(v))
  return {
    get: async (k) => (datos.has(k) ? copia(datos.get(k)) : null),
    set: async (k, v) => {
      const json = JSON.stringify(v)
      if (Buffer.byteLength(json) > 64 * 1024) throw Object.assign(new Error('too_large'), { code: 'too_large' }) // límite por llamada con sdk < 7
      datos.set(k, copia(v))
      return true
    },
    remove: async (k) => (datos.delete(k), true),
  }
}

const largo = (n, base = 'año ñ ') => base.repeat(Math.ceil(n / base.length)).slice(0, n)
let ID_GUARDADO = 'e1'
const MUESTRAS = {
  verificar_anuncio: [
    { hechos: ['2 raquetas de tenis', '$3,500 las dos', 'Entrega en Zapopan'], texto: '2 raquetas por $3,500. Garantía de 6 meses.', espera: (r) => r.veredicto === 'rechazado' && r.cifras_sin_respaldo.length === 1 && r.cifras_sin_respaldo[0].cifra === '6' },
    { hechos: ['un par de aretes', '$250'], texto: 'Aretes, 2 piezas, $250.', espera: (r) => r.veredicto === 'aprobado' },
    { hechos: [], texto: Array.from({ length: 800 }, (_, i) => `${i + 11}`).join(' ').slice(0, 4000), espera: (r) => r.cifras_sin_respaldo.length === 100 },
    { hechos: Array.from({ length: 40 }, () => largo(300)), texto: `${largo(3990, '😀 ')} 7 😀`, espera: (r) => r.veredicto === 'rechazado' },
  ],
  plan_de_anuncio: [
    { tipo: 'producto', tiene_foto: true, tiene_precio: true, espera: (r) => r.partes.length === 4 && r.partes[0].parte === 'gancho' && r.montajes.length === 3 && r.montajes.every((x) => /foto real/.test(x.como_se_ve)) && r.tono === '' },
    { tipo: 'producto', tiene_foto: true, tiene_precio: false, tono: 'cercano', espera: (r) => r.reglas.some((x) => /No hay precio/.test(x)) && r.tono === 'Quiero un tono cercano.' && r.encargo.some((x) => x.includes(r.tono)) },
    { tipo: 'servicio', tiene_foto: false, tiene_precio: true, espera: (r) => r.partes.length === 4 && r.montajes.every((x) => !/foto/.test(x.como_se_ve)) && r.datos_a_pedir.some((x) => /Cita o contacto/.test(x)) && !r.datos_a_pedir.some((x) => /^La foto/.test(x)) },
    { tipo: 'servicio', tiene_foto: true, tiene_precio: false, tono: 'temporada', espera: (r) => r.partes.length === 4 && r.reglas.some((x) => /personaje es ficticio/.test(x)) },
  ],
  guardar_encargo: [
    { texto: 'Vendo 2 raquetas usadas, $3,500 las dos.', hechos: ['2 raquetas', '$3,500 las dos'], con_foto: true, espera: (r) => r.ok === true },
    { texto: 'Solo texto, sin hechos.', espera: (r) => r.ok === true },
    { texto: '   ', espera: (r) => r.ok === false && r.error === 'invalid' },
  ],
  // Los IDs son al azar (cada guardado tiene el suyo; no salen de un contador): el de «leer» se toma de lo que devolvió «listar».
  listar_encargos: [{ espera: (r) => { ID_GUARDADO = r.encargos[1]?.id; return r.total === 2 && r.encargos.every((e) => /^e\d{1,10}$/.test(e.id)) && r.encargos[0].id !== r.encargos[1].id && r.encargos[0].resumen.startsWith('Solo texto') && r.encargos[0].cifras === 'sin_hechos' && r.encargos[0].foto === 'sin_decir' && r.encargos[1].cifras === 'verificadas' && r.encargos[1].foto === 'con_foto' } }],
  leer_encargo: [
    { get id() { return ID_GUARDADO }, espera: (r) => r.encontrado === true && r.hechos.length === 2 && r.foto === 'con_foto' && r.cifras === 'verificadas' },
    { id: 'nada', espera: (r) => r.encontrado === false },
  ],
}

async function probarAcciones(dir, m, errores, avisos) {
  let modulo
  try {
    modulo = await import(pathToFileURL(join(dir, 'acciones.js')).href)
  } catch (err) {
    return avisos.push(`No se probaron las acciones: no pude importar acciones.js (${err.message}).`)
  }
  if (typeof modulo.ejecutar !== 'function' || typeof modulo.respuestaDeFallo !== 'function') return avisos.push('No se probaron las acciones: acciones.js no exporta ejecutar y respuestaDeFallo.')
  const almacen = memoria()
  let corridas = 0
  const responder = async (a, entrada, donde) => {
    const fallos = []
    cumple(entrada, a.input, `${donde} entrada`, fallos)
    const t0 = Date.now()
    let r
    try {
      r = await modulo.ejecutar(a.name, entrada, almacen)
    } catch (err) {
      fallos.push(`${donde}: lanzó un error (${err.message}).`)
    }
    if (r !== undefined) {
      if (a.kind === 'read') cumple(r, a.output, `${donde} respuesta`, fallos)
      else cumpleWrite(r, `${donde} respuesta`, fallos)
      if (JSON.stringify(r).length > 65536) fallos.push(`${donde}: la respuesta pasa de 65,536 caracteres de JSON.`)
    }
    if (Date.now() - t0 > 5000) fallos.push(`${donde}: tardó ${Date.now() - t0} ms; el límite de Deska es 30 s.`)
    errores.push(...fallos)
    corridas += 1
    return r
  }
  // En orden de dependencia: guardar antes de listar y leer.
  const orden = ['plan_de_anuncio', 'verificar_anuncio', 'guardar_encargo', 'listar_encargos', 'leer_encargo']
  const acciones = [...m.agent.actions].sort((a, b) => orden.indexOf(a.name) - orden.indexOf(b.name))
  for (const a of acciones) {
    const muestras = MUESTRAS[a.name]
    if (!muestras) {
      avisos.push(`La acción "${a.name}" no tiene muestras de prueba en este validador.`)
      continue
    }
    for (const [i, { espera, ...entrada }] of muestras.entries()) {
      const r = await responder(a, entrada, `${a.name} #${i + 1}`)
      if (r !== undefined && espera && !espera(r)) errores.push(`${a.name} #${i + 1}: la respuesta no es la esperada: ${JSON.stringify(r).slice(0, 300)}`)
    }
    const fallo = modulo.respuestaDeFallo(a.name)
    const fallos = []
    if (a.kind === 'read') cumple(fallo, a.output, `${a.name} respuesta de fallo`, fallos)
    else cumpleWrite(fallo, `${a.name} respuesta de fallo`, fallos)
    errores.push(...fallos)
  }
  // Carga máxima: llenar el panel de encargos del tamaño más grande que deja el esquema.
  const guardar = m.agent.actions.find((a) => a.name === 'guardar_encargo')
  const listarA = m.agent.actions.find((a) => a.name === 'listar_encargos')
  const leer = m.agent.actions.find((a) => a.name === 'leer_encargo')
  if (guardar && listarA && leer && Number.isInteger(modulo.MAX_ENCARGOS)) {
    let ultimo
    for (let i = 0; i < modulo.MAX_ENCARGOS + 1; i++) ultimo = await responder(guardar, { texto: largo(2000), hechos: Array.from({ length: 20 }, () => largo(300)) }, `guardar_encargo lleno #${i + 1}`)
    if (!ultimo || ultimo.ok !== false) errores.push('guardar_encargo: al pasar el máximo de encargos debe contestar ok:false.')
    const lista = await responder(listarA, {}, 'listar_encargos lleno')
    if (lista && lista.total !== modulo.MAX_ENCARGOS) errores.push(`listar_encargos: se esperaban ${modulo.MAX_ENCARGOS} encargos y hay ${lista.total}.`)
    if (lista?.encargos?.[0]) await responder(leer, { id: lista.encargos[0].id }, 'leer_encargo del tamaño máximo')
  }

  // Paridad con el guardia del producto: verificar_anuncio debe detectar lo mismo que checkFacts.
  if (typeof modulo.verificarAnuncio === 'function') {
    try {
      const { checkFacts } = await import(pathToFileURL(join(RAIZ, 'src/agent.mjs')).href)
      const casos = [
        [['2 raquetas', '$3,500 las dos'], 'Dos raquetas por $3,500. Año 2019, 10% menos.'],
        [['una vela', 'cuesta 120 pesos', 'un par de velas chicas'], 'Vela a $120.00, 2 chicas, 3 aromas. Llama al 33.'],
        [['consulta de 45 minutos', '$1,200.50'], '45 min por 1200.50, o 1,200.5; 24/7.'],
        [[], 'Sin números aquí.'],
      ]
      for (const [hechos, anuncio] of casos) {
        const plan = { headline: anuncio, price_label: '', scenes: [], listing: { marketplace_title: '', marketplace_description: '', whatsapp_message: '' } }
        const original = checkFacts(plan, hechos).map((p) => p.number).join('|')
        const copia = modulo.verificarAnuncio({ hechos, texto: anuncio }).cifras_sin_respaldo.map((p) => p.cifra).join('|')
        if (original !== copia) errores.push(`verificar_anuncio se apartó de checkFacts con «${anuncio}»: checkFacts=[${original}] panel=[${copia}].`)
        corridas += 1
      }
    } catch (err) {
      avisos.push(`No se comparó con checkFacts de src/agent.mjs (${err.message.split('\n')[0]}).`)
    }
  }

  // Paridad del plan con el producto real: mismas variantes de montaje, mismos tonos y mismo tope de palabras del guion.
  // Se leen los archivos como texto (importar el render cargaría sharp y ffmpeg sin necesidad).
  if (modulo.MONTAJES && modulo.TONOS && modulo.MAX_PALABRAS) {
    try {
      const [render, presenter, web] = await Promise.all(['src/ugc-render.mjs', 'src/presenter.mjs', 'web/app.js'].map((f) => readFile(join(RAIZ, f), 'utf8')))
      const variantes = (/export const VARIANTS = \[([^\]]*)\]/.exec(render)?.[1].match(/[a-z]+/g) || []).join('|')
      if (variantes !== Object.keys(modulo.MONTAJES).join('|')) errores.push(`plan_de_anuncio: los montajes [${Object.keys(modulo.MONTAJES).join('|')}] no son las variantes del render [${variantes}].`)
      const palabras = Number(/export const MAX_WORDS = (\d+)/.exec(presenter)?.[1])
      if (palabras !== modulo.MAX_PALABRAS) errores.push(`plan_de_anuncio: MAX_PALABRAS es ${modulo.MAX_PALABRAS} y el guionista usa ${palabras}.`)
      for (const [clave, frase] of Object.entries(modulo.TONOS)) {
        if (!web.includes(`${clave}: [`) || !web.includes(`'${frase}'`)) errores.push(`plan_de_anuncio: el tono «${clave}» («${frase}») no coincide con los tonos de web/app.js.`)
      }
      corridas += 1
    } catch (err) {
      avisos.push(`No se comparó el plan con src/ y web/ (${err.message.split('\n')[0]}).`)
    }
  }
  return corridas
}

/* ---------- Principal ---------- */
const carpetas = (process.argv.slice(2).length ? process.argv.slice(2) : POR_DEFECTO).map((c) => resolve(RAIZ, c))
let malos = 0
const ids = new Map()
for (const dir of carpetas) {
  const errores = []
  const avisos = []
  let m = null
  let pruebas = 0
  try {
    m = JSON.parse(await readFile(join(dir, 'panel.json'), 'utf8'))
  } catch (err) {
    errores.push(`panel.json: ${err.message}`)
  }
  if (m) {
    const r = revisarManifiesto(m)
    errores.push(...r.errores)
    avisos.push(...r.avisos)
    if (ids.has(m.id)) errores.push(`El id "${m.id}" ya lo usa ${ids.get(m.id)}.`)
    ids.set(m.id, dir)
    await revisarCarpeta(dir, m, errores, avisos)
    if (!r.errores.length && m.agent) pruebas = (await probarAcciones(dir, m, errores, avisos)) || 0
  }
  const nombre = dir.replace(`${RAIZ}/`, '')
  const acciones = m?.agent?.actions?.length
  console.log(`${errores.length ? 'FALLA' : 'OK   '} ${nombre}${m ? `  (id ${m.id}, v${m.version}, sdk ${m.sdk ?? 1}${acciones ? `, ${acciones} acciones, ${pruebas} llamadas de prueba` : ''})` : ''}`)
  for (const e of errores) console.log(`  error: ${e}`)
  for (const a of avisos) console.log(`  aviso: ${a}`)
  if (errores.length) malos += 1
}
console.log(malos ? `\n${malos} panel(es) con errores.` : '\nTodo pasa las reglas locales. (La carga real con «Load a folder» se probó en Deska Desktop 2.10.0.)')
process.exit(malos ? 1 : 0)
