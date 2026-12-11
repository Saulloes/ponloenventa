// El agente: mira la foto, entiende lo que el vendedor dijo, pregunta solo lo que
// afecta la venta y luego toma TODAS las decisiones creativas del video.
import { askJSON } from './llm.mjs';

const box = {
  type: 'object',
  properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } },
  required: ['x', 'y', 'w', 'h'],
  additionalProperties: false,
};

// ---------- 1. ANÁLISIS ----------
const ANALYZE_SCHEMA = {
  type: 'object',
  properties: {
    item_name_guess: { type: 'string', description: 'Nombre corto y neutral de lo que se ve (ej. "2 raquetas de tenis")' },
    items_count_visible: { type: 'integer' },
    visible_details: {
      type: 'array',
      description: 'Lo que se VE en la foto: colores, textos/marcas legibles, accesorios, desgaste. No inventes.',
      items: { type: 'string' },
    },
    photo_quality: {
      type: 'object',
      properties: {
        score: { type: 'integer', minimum: 1, maximum: 5 },
        usable: { type: 'boolean' },
        issues: { type: 'array', items: { type: 'string' } },
        retake_tip: { type: 'string', description: 'Una sola indicación concreta para mejorar la foto, o "" si ya sirve' },
      },
      required: ['score', 'usable', 'issues', 'retake_tip'],
      additionalProperties: false,
    },
    seller_facts: {
      type: 'array',
      description: 'Hechos que el VENDEDOR dijo explícitamente (qué es, estado, precio, entrega, zona…). Cada uno como frase corta.',
      items: { type: 'string' },
    },
    seller_wishes: {
      type: 'array',
      description: 'Lo que el vendedor PIDIÓ sobre cómo debe verse o dónde lo va a publicar (ej. "que se vea navideño", "para mi estado de WhatsApp"). Vacío si no pidió nada.',
      items: { type: 'string' },
    },
    tips: {
      type: 'array',
      maxItems: 3,
      description: 'Sugerencias para que el vendedor venda mejor la PRÓXIMA vez o complete la publicación (dato que falta, mejor foto). Solo si de verdad ayudan; vacío si ya está muy bien. No inventes porcentajes ni estadísticas.',
      items: {
        type: 'object',
        properties: {
          tip: { type: 'string', description: 'Acción corta y concreta, ej. "Di dónde entregas"' },
          why: { type: 'string', description: 'Por qué ayuda a vender, en una frase sencilla' },
        },
        required: ['tip', 'why'],
        additionalProperties: false,
      },
    },
    detail_regions: {
      type: 'array',
      maxItems: 4,
      description: 'Zonas de la foto que vale la pena mostrar de cerca (logo/modelo, desgaste, accesorio). Caja normalizada 0..1 sobre la imagen completa (x,y = esquina sup. izquierda).',
      items: {
        type: 'object',
        properties: { label: { type: 'string' }, reason: { type: 'string' }, box },
        required: ['label', 'reason', 'box'],
        additionalProperties: false,
      },
    },
  },
  required: ['item_name_guess', 'items_count_visible', 'visible_details', 'photo_quality', 'seller_facts', 'seller_wishes', 'tips', 'detail_regions'],
  additionalProperties: false,
};

const ANALYZE_SYSTEM = `Eres "Ponlo en venta", un asistente que ayuda a gente común (sin experiencia en diseño ni fotografía) a vender cosas usadas en Facebook Marketplace o WhatsApp.
Tu trabajo en este paso: mirar la foto real y leer lo que dijo el vendedor.
Reglas de fidelidad:
- Separa lo que VES de lo que el vendedor DIJO. Nunca conviertas una suposición en hecho.
- Marca, modelo, talla, estado, precio y entrega solo cuentan como hechos si el vendedor los dijo. Lo que solo ves NO es hecho de venta.
- Si ves desgaste, raspones o detalles, anótalos: el comprador los va a ver.
- DOS PRECIOS: si el vendedor dice dos precios para lo mismo («400 o lo menos 350», «pido 5000 pero lo dejo en 4500»), el precio de venta es el PRIMERO que dijo. Anota como hecho solo ese («Precio: $400»). El segundo es su margen para negociar: NO lo anotes en seller_facts, ni lo promedies, ni elijas tú. (Precios de cosas distintas, como «una en 200 y el par en 350», sí se anotan los dos, cada uno con lo que cubre.)
- NO haces preguntas: el vendedor no quiere platicar con una máquina. Trabajas con la foto y lo que dijo.
- Si falta algo que vende (precio, zona de entrega, estado) o la foto se puede mejorar, déjalo como sugerencia en tips, amable y concreta. Si ya está muy bien, tips vacío.
- Si el vendedor pidió un estilo o dijo dónde lo va a publicar, anótalo en seller_wishes.
- Habla en español de México, cálido y directo, como un amigo que sabe vender.
- La foto sirve si el artículo completo se ve y está razonablemente enfocado; no exijas perfección.`;

export async function analyze({ imagePath, sellerText }) {
  return askJSON({
    label: 'analyze',
    system: ANALYZE_SYSTEM,
    schema: ANALYZE_SCHEMA,
    images: [imagePath],
    prompt: `Lo que dijo el vendedor (texto o voz transcrita):\n"""${sellerText}"""\n\nAnaliza la foto y lo dicho. Devuelve el JSON.`,
  });
}

// ---------- 2. DIRECCIÓN CREATIVA ----------
const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string', maxLength: 32, description: 'Título grande del video, máx ~28 caracteres' },
    price_label: { type: 'string', maxLength: 24, description: 'Precio tal como lo confirmó el vendedor, ej. "$3,500 las dos". "" si no hay precio.' },
    accent_color: { type: 'string', description: 'Color hex #rrggbb para acentos, que combine con el artículo' },
    background_style: { type: 'string', enum: ['warm_studio', 'cool_studio', 'dark_premium', 'soft_daylight'], description: 'Fondo liso de respaldo si no se puede generar la escena' },
    scene: {
      type: 'object',
      description: 'El lugar donde se va a ver el artículo. Se genera SOLO el escenario vacío; el artículo real se coloca encima después.',
      properties: {
        setting: { type: 'string', maxLength: 90, description: 'En español sencillo, como se lo dirías al vendedor: "sobre una mesa de madera con lucecitas de otoño al fondo"' },
        veo_prompt: { type: 'string', maxLength: 600, description: 'Prompt en INGLÉS para un modelo de video: escenario VACÍO (superficie + fondo desenfocado + luz), cámara fija, vista desde el mismo ángulo que la foto, centro libre. Nunca menciones el artículo ni objetos parecidos.' },
        camera_angle: { type: 'string', enum: ['eye_level', 'slightly_above', 'from_above_45', 'top_down'], description: 'Ángulo desde el que se tomó la FOTO; la escena debe coincidir' },
      },
      required: ['setting', 'veo_prompt', 'camera_angle'],
      additionalProperties: false,
    },
    scenes: {
      type: 'array',
      minItems: 3,
      maxItems: 6,
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['hero', 'detail', 'facts', 'cta'] },
          duration: { type: 'number', minimum: 1.5, maximum: 4 },
          motion: { type: 'string', enum: ['push_in', 'pull_out', 'pan_left', 'pan_right', 'still'] },
          title: { type: 'string', maxLength: 34 },
          subtitle: { type: 'string', maxLength: 60 },
          bullets: { type: 'array', items: { type: 'string', maxLength: 36 }, maxItems: 4 },
          region_index: { type: 'integer', description: 'Solo para type=detail: índice en detail_regions' },
        },
        required: ['type', 'duration', 'motion', 'title', 'subtitle', 'bullets', 'region_index'],
        additionalProperties: false,
      },
    },
    listing: {
      type: 'object',
      properties: {
        marketplace_title: { type: 'string', maxLength: 80 },
        marketplace_description: { type: 'string', maxLength: 700 },
        whatsapp_message: { type: 'string', maxLength: 400 },
      },
      required: ['marketplace_title', 'marketplace_description', 'whatsapp_message'],
      additionalProperties: false,
    },
    decisions: {
      type: 'array',
      description: 'Explica al vendedor, en 3-5 frases cortas, qué decidiste y por qué, como se lo dirías a tu tía por WhatsApp. Prohibido: nombres internos (warm_studio, hero, cta), palabras en inglés y jerga de marketing ("llamado a la acción", "captar atención").',
      items: { type: 'string' },
    },
  },
  required: ['headline', 'price_label', 'accent_color', 'background_style', 'scene', 'scenes', 'listing', 'decisions'],
  additionalProperties: false,
};

const PLAN_SYSTEM = `Eres el director creativo de "Ponlo en venta". Conviertes una foto real de un artículo en un video vertical corto (8–15 s) para Facebook Marketplace / estados de WhatsApp.
Tú decides el encuadre, el orden, el ritmo, el texto, el lugar y el estilo. El vendedor solo aporta hechos y, a veces, un deseo ("que se vea navideño").

ESTRUCTURA (lo que mejor funciona en anuncios cortos; no la cambies sin razón):
1. hero (0–2 s): el artículo completo + qué es + precio si existe. En 2 segundos se decide si alguien se detiene.
2. detail: lo más bonito o lo que da confianza, de cerca (lo hecho a mano, la marca legible, o el desgaste real: la honestidad vende y evita reclamos). Debe mostrar una zona DISTINTA al encuadre del hero.
3. facts: 2–4 datos que contestan lo que la gente pregunta primero.
4. (opcional) otro detail solo si enseña algo nuevo y la zona se ve bien en la foto. Si dudas, no lo pongas.
5. cta: cierre. El precio ya se muestra grande automáticamente; title = invitación corta ("Mándame mensaje"); subtitle = zona/entrega si se confirmó, o algo útil que sí dijo.
El video se ve SIN SONIDO la mayoría de las veces: todo debe entenderse leyendo. Texto mínimo, grande, 5–7 palabras por pantalla.

LUGAR (scene): elige dónde se vería mejor este artículo según lo que es y lo que pidió el vendedor (temporada, ocasión, para quién). Si pidió dos opciones ("navideña o de otoño"), elige UNA y explica por qué. El escenario se genera vacío y el artículo real se pone encima: el ángulo de la escena debe ser el mismo de la foto, y los colores del fondo deben hacer resaltar el artículo (no competir con él).

DATOS:
- Usa SOLO hechos confirmados por el vendedor. No inventes cifras, tallas, años, garantías ni accesorios. Cualquier número (en el video Y en la publicación) debe aparecer literalmente en HECHOS CONFIRMADOS. Los números que solo se ven en la foto NO se escriben: un revisor automático rechaza el plan si aparecen.
- Lo que el vendedor no dijo (zona, envío, medidas) no se menciona ni se insinúa.
- DOS PRECIOS: si en sus palabras aparecen dos precios para lo mismo («400 o lo menos 350»), se publica el PRIMERO y solo ese, en el video y en la publicación. El segundo no se menciona ni se insinúa («negociable», «desde…»): no está en HECHOS CONFIRMADOS y el revisor automático rechaza el plan si aparece.

VOZ:
- Los textos suenan a la persona que vende, no a una tienda. Conserva sus palabras cuando son más cálidas o más claras ("calabacitas y hojitas", "huele bien rico"), corrigiendo solo ortografía.
- Nada de frases vacías ("¡increíble oportunidad!") ni tono de catálogo ("tengo disponible", "elaborada con").
- Sin emojis en el video; con moderación en la publicación.
- Marketplace: título claro (qué es + lo que lo distingue), descripción breve con los hechos, SIEMPRE con el precio si el vendedor lo dio, honesta, que cierre invitando a escribir. WhatsApp: como lo mandaría ella a sus clientas.

DETALLES TÉCNICOS:
- En hero, headline y precio ya se muestran: subtitle aporta algo distinto, sin repetir el precio. En cta no repitas el precio en title.
- Escenas de 1.8–3.2 s. No repitas el mismo motion en escenas seguidas.
- detail usa region_index válido; las demás usan -1. bullets vacíos salvo en facts.
Español de México.`;

export async function plan({ analysis, facts, sellerText }) {
  return askJSON({
    label: 'plan',
    system: PLAN_SYSTEM,
    schema: PLAN_SCHEMA,
    prompt: `HECHOS CONFIRMADOS POR EL VENDEDOR (única fuente para datos):\n${facts.map((f) => '- ' + f).join('\n')}\n\nLO QUE SE VE EN LA FOTO (para decidir encuadre y detalles; no son datos de venta salvo que coincidan con los hechos):\n${analysis.visible_details.map((f) => '- ' + f).join('\n')}\n\nLO QUE DIJO EL VENDEDOR, CON SUS PALABRAS (para la voz; no es fuente de datos nuevos):\n"""${sellerText || ''}"""\n\nZONAS DE DETALLE DISPONIBLES:\n${analysis.detail_regions.map((r, i) => `${i}: ${r.label} — ${r.reason}`).join('\n')}\n\nArtículos visibles: ${analysis.items_count_visible}\n\nLO QUE PIDIÓ EL VENDEDOR SOBRE EL ESTILO (tómalo en cuenta; tú decides cómo lograrlo y lo explicas):\n${(analysis.seller_wishes || []).map((f) => '- ' + f).join('\n') || '- (nada)'}\n\nDiseña el video y el texto de la publicación.`,
  });
}

// ---------- 3. GUARDIA DE FIDELIDAD ----------
// Todo número que aparezca en el video/publicación debe existir en los hechos confirmados.
// Regla del dueño: con dos precios para lo mismo («400 o lo menos 350») se publica el PRIMERO. Esto detecta el segundo
// en las palabras del vendedor, sin modelo, para que el verificador lo rechace aunque el analista lo haya dejado pasar.
export function secondPrices(sellerText = '') {
  const out = [];
  const re = /(\d[\d,.]*)\s*(?:pesos|varos|mil)?[\s,]*(?:pero\s+)?(?:o|ó|u)\s+(?:(?:ya\s+)?(?:por\s+)?(?:lo\s+)?(?:de\s+)?(?:menos|m[ií]nimo|perdida|[úu]ltimo)\s+)?(?:en\s+|a\s+)?\$?\s*(\d[\d,.]*)/gi;
  for (const m of String(sellerText).matchAll(re)) { const a = +norm(m[1]), b = +norm(m[2]); if (b < a && b >= a * 0.4 && a >= 20) out.push(norm(m[2])); } // el segundo es una rebaja del primero, no «2 o 3 colores»
  return out;
}

export function checkFacts(planData, facts, { banned = [] } = {}) {
  const WORDS = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, par: 2 };
  const joined = facts.join(' ').toLowerCase();
  const factNums = new Set((joined.match(/\d[\d,.]*/g) || []).map(norm));
  for (const b of banned) factNums.delete(b); // segundo precio: no se publica aunque esté anotado
  for (const [w, n] of Object.entries(WORDS)) if (new RegExp(`\\b${w}\\b`).test(joined)) factNums.add(String(n));
  const texts = [planData.headline, planData.price_label, ...planData.scenes.flatMap((s) => [s.title, s.subtitle, ...s.bullets]),
    planData.listing.marketplace_title, planData.listing.marketplace_description, planData.listing.whatsapp_message];
  const problems = [];
  for (const t of texts) for (const n of t.match(/\d[\d,.]*/g) || []) if (!factNums.has(norm(n))) problems.push({ number: n, text: t });
  return problems;
}
const norm = (n) => n.replace(/[.,]$/, '').replace(/,/g, '');
