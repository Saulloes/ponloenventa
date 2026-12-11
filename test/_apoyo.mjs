// Apoyo común de las pruebas: nada de red, nada de llaves, nada cobrado. Datos ficticios.
// Se importa ANTES que el código del producto (import dinámico en cada prueba) para dejar el entorno limpio.
for (const k of ['VERTEX_API_KEY', 'VERTEX_KEY_REF', 'VERTEX_PROJECT', 'PEV_KEY_AGENT', 'ANTHROPIC_API_KEY', 'PEV_LLM', 'PEV_CLAIMS']) delete process.env[k];
Object.assign(process.env, { PEV_STUDIO: 'off', PEV_SCENE: 'off', PEV_CUTOUT_REVIEW: 'off' });
globalThis.fetch = async () => { throw new Error('red prohibida en las pruebas'); };

export const planBase = (over = {}) => ({
  headline: 'Velas de soya', price_label: '$500', accent_color: '#aa5500', background_style: 'warm_studio',
  scene: { setting: 'sobre una mesa de madera', veo_prompt: 'empty wooden table', camera_angle: 'eye_level' },
  scenes: [
    { type: 'hero', duration: 2, motion: 'push_in', title: 'Velas de soya', subtitle: 'Hechas a mano', bullets: [], region_index: -1 },
    { type: 'facts', duration: 2, motion: 'still', title: 'Lo que incluye', subtitle: '', bullets: ['3 piezas'], region_index: -1 },
    { type: 'cta', duration: 2, motion: 'pull_out', title: 'Mándame mensaje', subtitle: '', bullets: [], region_index: -1 },
  ],
  listing: { marketplace_title: 'Velas de soya', marketplace_description: 'Son 3 piezas por $500. Escríbeme.', whatsapp_message: 'Hola, vendo 3 velas en $500.' },
  decisions: ['Puse el precio grande al final.'],
  ...over,
});
export const analysisBase = (seller_facts) => ({
  item_name_guess: 'Velas', items_count_visible: 3, visible_details: ['velas color crema'], unstated_specifics: [],
  photo_quality: { score: 4, usable: true, issues: [], retake_tip: '' }, seller_facts, seller_wishes: [], tips: [], detail_regions: [],
});
// Proveedor simulado con la firma de askJSON: contesta según la etiqueta y guarda lo que le pidieron.
export function askSimulado(respuestas) {
  const llamadas = [];
  const ask = async (req) => {
    llamadas.push(req);
    const r = respuestas[req.label];
    const data = typeof r === 'function' ? r(req, llamadas.filter((c) => c.label === req.label).length) : r;
    return { data, meta: { label: req.label, model: 'simulado', ms: 0, usage: {} } };
  };
  return { ask, llamadas };
}
