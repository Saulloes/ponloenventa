// Cerebro del agente. Tres backends con la misma interfaz:
//  - "claude-cli": usa `claude -p` (Claude Code headless) — útil en desarrollo local.
//  - "anthropic":  usa la API de Anthropic con ANTHROPIC_API_KEY.
//  - "vertex":     Gemini en Google Vertex AI (créditos de Google Cloud). Predeterminado.
// Los tres devuelven un objeto JSON validado contra `schema`.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { vfetch, openapiURL } from './vertex.mjs';
import { currentSignal } from './cancel.mjs';

// Proveedores admitidos. Un nombre mal escrito en PEV_LLM NO cae en la CLI local: se rechaza con un error claro.
export const BACKENDS = ['vertex', 'anthropic', 'claude-cli'];
export function resolveBackend(name = process.env.PEV_LLM) {
  const b = String(name ?? '').trim() || 'vertex';
  if (!BACKENDS.includes(b)) throw new Error(`PEV_LLM="${b}" no es un proveedor admitido. Usa uno de: ${BACKENDS.join(', ')}.`);
  return b;
}
const BACKEND = String(process.env.PEV_LLM ?? '').trim() || 'vertex'; // se valida al llamar (resolveBackend), no al importar
const MODEL = process.env.PEV_MODEL || (BACKEND === 'vertex' ? 'gemini-4-hydrogen' : 'claude-opus-5-5');
const RETRIES = /^[0-3]$/.test(process.env.PEV_LLM_RETRIES || '') ? +process.env.PEV_LLM_RETRIES : 1; // reintentos si la respuesta no cumple el schema

// Validación LOCAL de la respuesta contra el schema original (el proveedor puede no respetarlo): tipos, campos requeridos,
// enum, y lo mismo dentro de objetos y listas. → lista de errores («$.claims[0].supported: falta»); vacía = válida.
// No revisa longitudes ni rangos (maxLength, minimum…): eso lo recorta o lo decide quien usa el dato.
export function validateSchema(data, schema, at = '$') {
  const errs = [];
  const is = (t, v) => t === 'object' ? v !== null && typeof v === 'object' && !Array.isArray(v) : t === 'array' ? Array.isArray(v)
    : t === 'string' ? typeof v === 'string' : t === 'boolean' ? typeof v === 'boolean' : t === 'number' ? typeof v === 'number' && Number.isFinite(v)
    : t === 'integer' ? Number.isInteger(v) : t === 'null' ? v === null : true;
  if (!schema || typeof schema !== 'object') return errs;
  if (schema.type && !is(schema.type, data)) return [`${at}: se esperaba ${schema.type} y llegó ${data === null ? 'null' : Array.isArray(data) ? 'array' : typeof data}`];
  if (schema.enum && !schema.enum.includes(data)) errs.push(`${at}: valor fuera de las opciones admitidas`);
  if (schema.type === 'object') {
    for (const k of schema.required || []) if (data[k] === undefined) errs.push(`${at}.${k}: falta`);
    for (const [k, sub] of Object.entries(schema.properties || {})) if (data[k] !== undefined) errs.push(...validateSchema(data[k], sub, `${at}.${k}`));
  }
  if (schema.type === 'array' && schema.items) data.forEach((v, i) => errs.push(...validateSchema(v, schema.items, `${at}[${i}]`)));
  return errs;
}

// `provider` (solo pruebas): función con la misma firma que los proveedores reales; así se simula sin red ni llaves.
// Respuesta que no cumple el schema → se vuelve a pedir (PEV_LLM_RETRIES, 1 por defecto); si sigue mal, error explícito
// (code 'LLM_SCHEMA'): nunca se devuelve un dato inválido a quien llama.
export async function askJSON({ system, prompt, images = [], schema, label = 'llm', provider, retries = RETRIES }) {
  const t0 = Date.now();
  const backend = provider ? 'simulado' : resolveBackend(BACKEND);
  const call = provider || (backend === 'vertex' ? viaVertex : backend === 'anthropic' ? viaApi : viaCli);
  let errors = [];
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    const out = await call({ system, prompt, images, schema });
    errors = validateSchema(out?.data, schema);
    if (!errors.length) return { data: out.data, meta: { backend, model: out.model || MODEL, ms: Date.now() - t0, usage: out.usage, label, attempts: attempt } };
  }
  throw Object.assign(new Error(`Respuesta inválida del modelo en «${label}» después de ${retries + 1} intento(s): ${errors.slice(0, 3).join('; ')}`), { code: 'LLM_SCHEMA', errors });
}

function viaCli({ system, prompt, images, schema }) {
  const dirs = [...new Set(images.map((p) => path.dirname(path.resolve(p))))];
  const fullPrompt = images.length
    ? `${prompt}\n\nImágenes (léelas con la herramienta Read antes de responder):\n${images.map((p) => '- ' + path.resolve(p)).join('\n')}`
    : prompt;
  const args = [
    '-p', fullPrompt,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--model', process.env.PEV_CLI_MODEL || 'sonnet',
    '--system-prompt', system,
    '--tools', 'Read',
    '--allowedTools', 'Read',
    '--no-session-persistence',
    '--strict-mcp-config',
    ...dirs.flatMap((d) => ['--add-dir', d]),
  ];
  return new Promise((resolve, reject) => {
    const p = spawn('claude', args, { stdio: ['ignore', 'pipe', 'pipe'], cwd: dirs[0] || process.cwd(), signal: currentSignal(), killSignal: 'SIGKILL' });
    // Sin esto, un `claude` que no existe (o la cancelación del trabajo) dejaba un evento 'error' sin manejar.
    p.on('error', (e) => reject(e.name === 'AbortError' ? e : new Error(`claude -p: no pude arrancarlo (${e.code || e.message})`)));
    let so = '', se = '';
    p.stdout.on('data', (d) => (so += d));
    p.stderr.on('data', (d) => (se += d));
    p.on('close', (code) => {
      try {
        const res = JSON.parse(so);
        if (res.is_error) return reject(new Error('claude -p error: ' + (res.result || se)));
        let data = res.structured_output;
        if (!data) data = extractJSON(res.result);
        resolve({ data, usage: { cost_usd: res.total_cost_usd, ...res.usage }, model: 'claude-cli/' + (process.env.PEV_CLI_MODEL || 'sonnet') });
      } catch (e) {
        reject(new Error(`claude -p falló (code ${code}): ${se || so}`.slice(0, 2000)));
      }
    });
  });
}

async function viaApi({ system, prompt, images, schema }) {
  const content = [];
  for (const img of images) {
    const buf = await readFile(img);
    const media_type = img.endsWith('.png') ? 'image/png' : 'image/jpeg';
    content.push({ type: 'image', source: { type: 'base64', media_type, data: buf.toString('base64') } });
  }
  content.push({ type: 'text', text: prompt });
  const body = {
    model: MODEL,
    max_tokens: 4000,
    system,
    messages: [{ role: 'user', content }],
    tools: [{ name: 'responder', description: 'Entrega la respuesta estructurada.', input_schema: schema }],
    tool_choice: { type: 'tool', name: 'responder' },
  };
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(body),
    signal: currentSignal(),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Anthropic API: ' + JSON.stringify(j).slice(0, 500));
  const tool = j.content.find((c) => c.type === 'tool_use');
  return { data: tool.input, usage: j.usage, model: j.model };
}

function extractJSON(text) {
  try { return JSON.parse(text); } catch {}
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Sin JSON en la respuesta');
  return JSON.parse(m[0]);
}

// Gemini vía endpoint compatible con OpenAI de Vertex (funciona con llave de API).
async function viaVertex({ system, prompt, images, schema }) {
  const content = [];
  for (const img of images) {
    const buf = await readFile(img);
    const mt = img.endsWith('.png') ? 'image/png' : 'image/jpeg';
    content.push({ type: 'image_url', image_url: { url: `data:${mt};base64,${buf.toString('base64')}` } });
  }
  content.push({ type: 'text', text: prompt });
  const body = {
    model: 'google/' + MODEL,
    messages: [{ role: 'system', content: system }, { role: 'user', content }],
    response_format: { type: 'json_schema', json_schema: { name: 'respuesta', schema: simplify(schema) } },
    reasoning_effort: process.env.PEV_EFFORT || 'low',
  };
  const j = await vfetch(openapiURL('global'), body); // vfetch ya reintenta 429, 5xx y errores de red
  const text = j.choices?.[0]?.message?.content || '';
  return { data: extractJSON(text), usage: j.usage, model: 'vertex/' + MODEL };
}

// Gemini acepta un subconjunto de JSON Schema: quita palabras clave que rechaza.
function simplify(node) {
  if (Array.isArray(node)) return node.map(simplify);
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (['additionalProperties', '$schema'].includes(k)) continue;
    out[k] = simplify(v);
  }
  return out;
}
