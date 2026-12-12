// Costos ESTIMADOS por llamada a un modelo. No son la factura: son precios de lista aproximados
// (dic-2026) para poder decir «este video costó más o menos tanto». Edita la tabla si cambian.
export const PRICES = {
  // Texto / visión: US$ por millón de tokens (entrada, salida). ESTIMADO.
  llm: {
    'gemini-4-hydrogen': { in: 1.5, out: 7.5 },
    default: { in: 1.5, out: 7.5 },
  },
  // Imagen: US$ por imagen generada. ESTIMADO.
  image: {
    'gemini-3-pro-image': 0.134,
    default: 0.134,
  },
  // Video: US$ por segundo generado, a 720p. Precio de LISTA publicado (consultado el 11-dic-2026 en
  // https://cloud.google.com/vertex-ai/generative-ai/pricing, tabla «Veo»; la página dice «/ 1 count», que aquí se toma como
  // un segundo de video). Sigue siendo una ESTIMACIÓN: no está cotejado contra Billing.
  veo: {
    fast: { silent: 0.08, audio: 0.10 },
    lite: { silent: 0.03, audio: 0.05 },
    standard: { silent: 0.20, audio: 0.40 }, // no se usa en el pipeline; referencia
  },
};

const r4 = (n) => +n.toFixed(4);

// meta = lo que devuelve askJSON/transcribe: { model, usage }. Acepta el formato de Vertex (prompt_tokens/completion_tokens)
// y el de Anthropic (input_tokens/output_tokens). Si el backend ya reporta su costo, se usa ese.
export function llmCost(meta = {}) {
  const u = meta.usage || {};
  if (typeof u.cost_usd === 'number') return r4(u.cost_usd);
  const name = String(meta.model || '').split('/').pop();
  const p = PRICES.llm[name] || PRICES.llm.default;
  if (u.promptTokenCount != null) return r4((u.promptTokenCount * p.in + Math.max(0, (u.totalTokenCount || 0) - u.promptTokenCount) * p.out) / 1e6); // formato generateContent
  const tin = u.prompt_tokens ?? u.input_tokens ?? 0;
  // En Vertex los tokens de razonamiento se cobran como salida: total - entrada los incluye.
  const tout = u.total_tokens && u.prompt_tokens != null ? Math.max(u.total_tokens - u.prompt_tokens, u.completion_tokens || 0) : (u.completion_tokens ?? u.output_tokens ?? 0);
  return r4((tin * p.in + tout * p.out) / 1e6);
}

export const imageCost = (model, n = 1) => r4((PRICES.image[model] ?? PRICES.image.default) * n);

export function veoCost({ tier = 'fast', seconds = 4, audio = false } = {}) {
  const p = PRICES.veo[tier] || PRICES.veo.fast;
  return r4(seconds * (audio ? p.audio : p.silent));
}
