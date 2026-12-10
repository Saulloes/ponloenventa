// Cerebro del agente. Dos backends con la misma interfaz:
//  - "claude-cli": usa `claude -p` (Claude Code headless) — útil en desarrollo local.
//  - "anthropic":  usa la API de Anthropic con ANTHROPIC_API_KEY.
//  - "vertex":     Gemini en Google Vertex AI (créditos de Google Cloud). Predeterminado.
// Ambos devuelven un objeto JSON validado contra `schema`.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { vfetch, openapiURL } from './vertex.mjs';

const BACKEND = process.env.PEV_LLM || 'vertex';
const MODEL = process.env.PEV_MODEL || (BACKEND === 'vertex' ? 'gemini-4-hydrogen' : 'claude-opus-5-5');

export async function askJSON({ system, prompt, images = [], schema, label = 'llm' }) {
  const t0 = Date.now();
  const out = BACKEND === 'vertex' ? await viaVertex({ system, prompt, images, schema })
    : BACKEND === 'anthropic' ? await viaApi({ system, prompt, images, schema })
    : await viaCli({ system, prompt, images, schema });
  return { data: out.data, meta: { backend: BACKEND, model: out.model || MODEL, ms: Date.now() - t0, usage: out.usage, label } };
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
    const p = spawn('claude', args, { stdio: ['ignore', 'pipe', 'pipe'], cwd: dirs[0] || process.cwd() });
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
  let j;
  for (let attempt = 0; ; attempt++) {
    try { j = await vfetch(openapiURL('global'), body); break; }
    catch (e) { if (attempt >= 2 || (e.status && e.status < 500 && e.status !== 429)) throw e; await new Promise((r) => setTimeout(r, 2000 * (attempt + 1))); }
  }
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
