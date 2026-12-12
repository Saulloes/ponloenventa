// El agente: mira la foto, entiende lo que el vendedor dijo, pregunta solo lo que
// afecta la venta y luego toma TODAS las decisiones creativas del video.
import { sinNombre, hechoNegocio, tieneNombre } from './negocio.mjs';
import { askJSON, validateSchema } from './llm.mjs';
import { numberWords, wordNumbers } from './numbers.mjs';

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
      description: 'Lo que se VE en la foto, descrito de forma NEUTRA y genérica: tipo de objeto, colores, partes, accesorios, desgaste. Sin nombres de marca o modelo ni especificaciones (eso va en unstated_specifics). No inventes.',
      items: { type: 'string' },
    },
    unstated_specifics: {
      type: 'array',
      description: 'Datos específicos que se ven o se suponen por la foto y que el vendedor NO dijo: marca, modelo, material, talla, capacidad, año, idioma u otra especificación. Uno por entrada. Vacío si no hay.',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['marca', 'modelo', 'material', 'talla', 'capacidad', 'año', 'idioma', 'otro'] },
          value: { type: 'string', description: 'Solo el nombre o valor, lo más corto posible, como se escribiría en un anuncio (ej. "Acme", "X200", "500 ml")' },
        },
        required: ['kind', 'value'],
        additionalProperties: false,
      },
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
      description: 'Sugerencias para que el vendedor venda mejor la PRÓXIMA vez o complete la publicación (dato que falta, mejor foto). Solo si de verdad ayudan; vacío si ya está muy bien. No inventes porcentajes ni estadísticas. Nunca nombres una marca, modelo o especificación que el vendedor no dijo.',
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
      description: 'Zonas de la foto que vale la pena mostrar de cerca (logo, desgaste, accesorio). En label y reason no escribas nombres de marca o modelo que el vendedor no dijo («el logo», no el nombre). Caja normalizada 0..1 sobre la imagen completa (x,y = esquina sup. izquierda).',
      items: {
        type: 'object',
        properties: { label: { type: 'string' }, reason: { type: 'string' }, box },
        required: ['label', 'reason', 'box'],
        additionalProperties: false,
      },
    },
  },
  required: ['item_name_guess', 'items_count_visible', 'visible_details', 'unstated_specifics', 'photo_quality', 'seller_facts', 'seller_wishes', 'tips', 'detail_regions'],
  additionalProperties: false,
};

const ANALYZE_SYSTEM = `Eres "Ponlo en venta", un asistente que ayuda a gente común (sin experiencia en diseño ni fotografía) a vender cosas usadas en Facebook Marketplace o WhatsApp.
Tu trabajo en este paso: mirar la foto real y leer lo que dijo el vendedor.
Reglas de fidelidad:
- Separa lo que VES de lo que el vendedor DIJO. Nunca conviertas una suposición en hecho.
- Marca, modelo, talla, estado, precio y entrega solo cuentan como hechos si el vendedor los dijo. Lo que solo ves NO es hecho de venta.
- Envíos, entrega, zona, formas de pago, garantía y «acepto ofertas» solo son hechos si el vendedor los dijo con sus palabras. Que quiera el anuncio para Facebook o WhatsApp NO significa que haga envíos: eso es un deseo (seller_wishes), no un hecho.
- DICHOS y VISTOS no se mezclan. seller_facts = solo lo que el vendedor dijo con sus palabras; nunca agregues ahí una marca, modelo, material, talla, capacidad, año o idioma que tú leíste o supusiste en la foto. item_name_guess, visible_details, tips y detail_regions son genéricos: tipo de objeto, color, partes visibles («guitarra acústica», «logo en el clavijero»), sin nombres de marca o modelo ni especificaciones que el vendedor no haya dicho. Todo dato específico que veas o supongas y que el vendedor NO dijo va en unstated_specifics, y solo ahí. Si el vendedor sí lo dijo, es un hecho suyo y no va en unstated_specifics.
- Si hay una marca o un modelo que el vendedor no dijo, NO lo nombres en tips: el sistema le sugiere por su cuenta que lo escriba.
- Si ves desgaste, raspones o detalles, anótalos: el comprador los va a ver.
- DOS PRECIOS: si el vendedor dice dos precios para lo mismo («400 o lo menos 350», «pido 5000 pero lo dejo en 4500»), el precio de venta es el PRIMERO que dijo. Anota como hecho solo ese («Precio: $400»). El segundo es su margen para negociar: NO lo anotes en seller_facts, ni lo promedies, ni elijas tú. (Precios de cosas distintas, como «una en 200 y el par en 350», sí se anotan los dos, cada uno con lo que cubre.)
- NO haces preguntas: el vendedor no quiere platicar con una máquina. Trabajas con la foto y lo que dijo.
- Si falta algo que vende (precio, zona de entrega, estado) o la foto se puede mejorar, déjalo como sugerencia en tips, amable y concreta. Si ya está muy bien, tips vacío.
- Si el vendedor pidió un estilo o dijo dónde lo va a publicar, anótalo en seller_wishes.
- Habla en español de México, cálido y directo, como un amigo que sabe vender.
- La foto sirve si el artículo completo se ve y está razonablemente enfocado; no exijas perfección.`;

export async function analyze({ imagePath, sellerText }) {
  const r = await askJSON({
    label: 'analyze',
    system: ANALYZE_SYSTEM,
    schema: ANALYZE_SCHEMA,
    images: [imagePath],
    prompt: `Lo que dijo el vendedor (texto o voz transcrita):\n"""${sellerText}"""\n\nAnaliza la foto y lo dicho. Devuelve el JSON.`,
  });
  return { ...r, data: neutralAnalysis(r.data, sellerText) };
}

// ---------- 1b. DICHOS vs VISTOS (sin modelo) ----------
// Un dato específico (marca, modelo, material, talla, capacidad, año, idioma…) que el analista vio o supuso y que NO está en las
// palabras del vendedor no se publica. Aquí se decide con texto, no con criterio de un modelo: «lo dijo» = aparece en sus palabras.
const squash = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]+/g, '');
const GENERIC = /^(marca|modelo|logo|talla|material|color|original|generic[oa]|desconocid[oa]|ilegible|no visible|n\/?a|ningun[oa]?)$/i;
// → términos vetados [{ value, kind }]: lo que el analista anotó como «visto pero no dicho» y que de verdad no está en lo que dijo el vendedor.
export function unstatedTerms(analysis, sellerText = '') {
  const said = squash(sellerText), out = [];
  for (const u of analysis?.unstated_specifics || []) {
    const v = String(u?.value || '').trim(), q = squash(v);
    if (q.length < 2 || GENERIC.test(v) || said.includes(q)) continue; // el vendedor sí lo dijo («Mac Book» = «MacBook»)
    if (!out.some((x) => squash(x.value) === q)) out.push({ value: v, kind: u.kind || 'otro' });
  }
  return out.sort((a, b) => b.value.length - a.value.length);
}
// Posiciones de `term` como palabra completa en `text`, sin distinguir mayúsculas ni acentos.
function termHits(text, term) {
  const t = String(text || ''), hits = [];
  const one = (ch) => { const x = ch.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return x.length === 1 ? x : ch; }; // una unidad por carácter: las posiciones valen en el texto original
  const hay = t.split('').map(one).join(''), needle = String(term).trim().split('').map(one).join('');
  if (!needle) return hits;
  const edge = (c) => !c || !/[a-z0-9ñ]/.test(c);
  const dec = (a, b) => /[.,]/.test(a || '') && /\d/.test(b || ''); // «27» no es «27.5» ni «1,27»
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    const e = at + needle.length;
    if (edge(hay[at - 1]) && edge(hay[e]) && !(/^\d/.test(needle) && dec(hay[at - 1], hay[at - 2])) && !(/\d$/.test(needle) && dec(hay[e], hay[e + 1]))) hits.push({ start: at, end: e });
  }
  return hits;
}
export const hasTerm = (text, term) => termHits(text, term).length > 0;
// Quita el término (y un «de la marca / modelo / talla…» que quedaría colgando) conservando el resto del texto y sus saltos de línea.
export function cutTerm(text, term, { keepLabel = false } = {}) {
  let t = String(text || '');
  for (let h = termHits(t, term)[0], n = 0; h && n < 20; h = termHits(t, term)[0], n++) {
    const pre = keepLabel ? t.slice(0, h.start) : t.slice(0, h.start).replace(/(?:\b(?:de|es|son|en)\s+)?(?:\b(?:la|el|un|una)\s+)?\b(?:marca|modelo|talla|material|año|idioma|capacidad)\s*:?[ \t]*$/i, '');
    t = pre + ' ' + t.slice(h.end);
  }
  return t.replace(/\(\s*\)/g, '').replace(/[ \t]+([,.;:!?])/g, '$1').replace(/([,;:])(?=[,.;:!?])/g, '').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/gm, '').replace(/^[ \t,;:]+/gm, '').replace(/[\s,;:–—-]+$/, '').replace(/\s+(y|e|o|con|de|en)$/i, '').trim();
}
const isName = (t) => t.kind === 'marca' || t.kind === 'modelo'; // nombre propio: se puede quitar la palabra sin romper la frase
// Deja el análisis en términos neutros: nada de lo que el director recibe como «visto» nombra una marca, modelo o especificación
// que el vendedor no dijo. Un hecho «del vendedor» que la nombre se descarta (el analista lo sacó de la foto, no de sus palabras).
export function neutralAnalysis(analysis, sellerText = '') {
  const a = { ...analysis, unstated_specifics: analysis.unstated_specifics || [] };
  const terms = unstatedTerms(a, sellerText);
  if (!terms.length) return a;
  const has = (s, list = terms) => list.some((t) => hasTerm(s, t.value));
  const names = terms.filter(isName), specs = terms.filter((t) => !isName(t));
  // Nombres propios: se quita solo el nombre («logo ___ en el clavijero»). Otras especificaciones (material, talla…): quitar la
  // palabra rompe la frase, así que los detalles vistos que la traen se descartan y los rótulos cortos se dejan (son internos).
  const clean = (s) => names.reduce((t, x) => (hasTerm(t, x.value) ? cutTerm(t, x.value, { keepLabel: true }) : t), String(s || ''));
  a.item_name_guess = clean(a.item_name_guess) || 'Artículo';
  a.visible_details = (a.visible_details || []).filter((s) => !has(s, specs)).map(clean).filter((s) => s.length > 2);
  a.seller_facts = (a.seller_facts || []).filter((f) => !has(f));
  a.tips = (a.tips || []).filter((t) => !has(t.tip) && !has(t.why));
  a.detail_regions = (a.detail_regions || []).map((r) => ({ ...r, label: clean(r.label) || 'Detalle', reason: clean(r.reason) }));
  if (a.photo_quality) a.photo_quality = { ...a.photo_quality, issues: (a.photo_quality.issues || []).map(clean).filter(Boolean), retake_tip: clean(a.photo_quality.retake_tip) };
  return a;
}
export const BRAND_TIP = { tip: 'Si quieres que diga la marca o el modelo, escríbenoslos', why: 'Solo publicamos lo que tú nos dices: lo que nada más se alcanza a ver en la foto no lo damos por hecho.' };
// Términos vetados que todavía aparecen en lo que ve el comprador. → [{ phrase, field, kind }]
// kind 'dato' (marca/modelo): al limpiar se quita solo el nombre; 'frase' (material, talla…): se quita la viñeta o el inciso.
export function checkUnstated(planData, terms = []) {
  const out = [];
  for (const t of planTexts(planData)) for (const term of terms) if (hasTerm(t.text, term.value)) out.push({ phrase: term.value, field: t.field, kind: isName(term) ? 'dato' : 'frase' });
  return out;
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
        marketplace_title: { type: 'string', maxLength: 80, description: 'Título corto: qué es + lo que lo distingue. Sin emojis ni hashtags.' },
        post: {
          type: 'object',
          description: 'Pie de publicación para Facebook/Instagram, por partes. El programa las une con saltos de línea: no pongas saltos de línea ni viñetas dentro de cada parte.',
          properties: {
            hook: { type: 'string', maxLength: 90, description: 'Primera línea: una pregunta que se haría el cliente o el beneficio más concreto que sale de lo que dijo el vendedor. Una sola oración.' },
            body: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', maxLength: 120 }, description: '2 o 3 líneas cortas, una idea por línea, con lo que lo hace especial. Solo hechos del vendedor, reescritos. 1 sola línea si el vendedor casi no dio hechos.' },
            practical: { type: 'string', maxLength: 140, description: 'Dato práctico en una línea: precio (siempre si lo dio), horario, zona, cómo se pide o entrega. Solo lo que dijo. "" si no dijo ninguno.' },
            cta: { type: 'string', maxLength: 80, description: 'Llamada a la acción neutra, en plural o impersonal. Sin canal ni compromiso que el vendedor no dijo.' },
            hashtags: { type: 'array', minItems: 3, maxItems: 5, items: { type: 'string', maxLength: 28 }, description: 'De 3 a 5, sin el signo #, sin espacios ni cifras: tipo de producto o servicio y la ciudad o zona SOLO si el vendedor la dijo.' },
          },
          required: ['hook', 'body', 'practical', 'cta', 'hashtags'],
          additionalProperties: false,
        },
      },
      required: ['marketplace_title', 'post'],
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
2. detail: lo más bonito o lo que da confianza, de cerca (lo hecho a mano, el logo, o el desgaste real: la honestidad vende y evita reclamos). Debe mostrar una zona DISTINTA al encuadre del hero.
3. facts: 2–4 datos que contestan lo que la gente pregunta primero.
4. (opcional) otro detail solo si enseña algo nuevo y la zona se ve bien en la foto. Si dudas, no lo pongas.
5. cta: cierre. El precio ya se muestra grande automáticamente; title = invitación corta ("Mándame mensaje"); subtitle = zona/entrega si se confirmó, o algo útil que sí dijo.
El video se ve SIN SONIDO la mayoría de las veces: todo debe entenderse leyendo. Texto mínimo, grande, 5–7 palabras por pantalla.

LUGAR (scene): elige dónde se vería mejor este artículo según lo que es y lo que pidió el vendedor (temporada, ocasión, para quién). Si pidió dos opciones ("navideña o de otoño"), elige UNA y explica por qué. El escenario se genera vacío y el artículo real se pone encima: el ángulo de la escena debe ser el mismo de la foto, y los colores del fondo deben hacer resaltar el artículo (no competir con él).

DATOS:
- Usa SOLO hechos confirmados por el vendedor. No inventes cifras, tallas, años, garantías ni accesorios. Cualquier número (en el video Y en la publicación) debe aparecer literalmente en HECHOS CONFIRMADOS. Los números que solo se ven en la foto NO se escriben: un revisor automático rechaza el plan si aparecen.
- Lo que el vendedor no dijo (zona, envío, medidas) no se menciona ni se insinúa.
- DOS PRECIOS: si en sus palabras aparecen dos precios para lo mismo («400 o lo menos 350»), se publica el PRIMERO y solo ese, en el video y en la publicación. El segundo no se menciona ni se insinúa («negociable», «desde…»): no está en HECHOS CONFIRMADOS y el revisor automático rechaza el plan si aparece.

ESTADO Y CALIDAD (regla dura; un revisor automático rechaza el plan si la rompes):
- Los rótulos del video y la publicación solo pueden AFIRMAR estado, condición, calidad, funcionamiento, limpieza, uso, autenticidad o cuidado del artículo si el VENDEDOR lo dijo (está en HECHOS CONFIRMADOS o en sus palabras). Usa su misma idea, sin subirle: si dijo «casi no la usé», no escribas «como nueva»; si dijo «funciona», no escribas «funciona perfecto».
- Lo que solo se VE en la foto se puede describir de forma NEUTRA y genérica: tipo de objeto, color, partes y accesorios visibles («color azul», «con su cable»). NUNCA como juicio de estado: prohibido «sin desgaste», «sin rayones», «impecable», «en muy buen estado», «como nuevo», «bien cuidado», «teclas limpias», «pantalla intacta», «de excelente calidad», «resistente», «original», si el vendedor no lo dijo. Que algo se vea bien en la foto no lo vuelve un hecho.
- Si el vendedor PIDIÓ que el video transmita algo («que se vea que está bien cuidada»), eso es un deseo de estilo, no un hecho: lógralo con el encuadre, el lugar y sus hechos reales, no escribiendo la afirmación.
- Si no dijo nada del estado, no hables del estado: describe qué es y deja que la foto hable.

MARCA, MODELO Y ESPECIFICACIONES (regla dura; el mismo revisor rechaza el plan si la rompes):
- Marca, modelo, línea, material, talla, medida, capacidad, año, idioma, compatibilidad o cualquier otro dato específico solo se escribe si el VENDEDOR lo dijo con sus palabras. Si lo dijo, úsalo tal cual: es de lo que más vende.
- Si no lo dijo, NO se escribe en ningún lado (rótulos, título, publicación, hashtags), aunque se lea en la foto o tú reconozcas el producto. Un detail puede enseñar el logo de cerca con un rótulo genérico («Mira el detalle»), sin nombrarlo.
- Tampoco lo insinúes («de marca reconocida», «de buena marca», «original»).

VOZ DE LOS RÓTULOS DEL VIDEO:
- Suenan a quien vende, no a un catálogo. Conserva sus palabras cuando son más cálidas o más claras ("calabacitas y hojitas", "huele bien rico"), corrigiendo solo ortografía.
- Nada de frases vacías ("¡increíble oportunidad!") ni tono de catálogo ("tengo disponible", "elaborada con").
- Sin emojis en el video.

PUBLICACIÓN (listing): es el pie de publicación que el negocio pega junto al video en Facebook o Instagram. NO es una ficha ni un resumen del encargo: si solo repite lo que el vendedor escribió, no sirve. Quien lo lee no conoce el negocio y decide en la primera línea si sigue leyendo. Lo escribes por partes (listing.post) y el programa las une con saltos de línea:
- marketplace_title: corto y claro (qué es + lo que lo distingue). Sin emojis ni hashtags.
- post.hook (gancho): UNA oración que detiene a quien va pasando: una pregunta que se haría el cliente («¿Buscas un detalle hecho a mano para regalar?») o el beneficio más concreto que se desprende de lo que dijo el vendedor («Conchas que salen del horno el mismo día»). Sin clickbait, sin mayúsculas sostenidas, sin «¡increíble!», sin promesas ni superlativos («el mejor», «único en la ciudad»). No empieces con «Vendo», «Se vende», «Tenemos» ni con el nombre del negocio.
- post.body: 2 o 3 líneas cortas, una idea por línea, con lo que lo hace especial. Usa SOLO hechos del vendedor, pero REESCRITOS con oficio: no copies su frase tal cual ni los enlistes como ficha; cuenta el mismo hecho desde quien compra («Se piden un día antes» → «Pídelas un día antes y se hornean para ti»). Reescribir no es agregar: ninguna cifra, cualidad, ingrediente, resultado ni promesa que él no haya dicho; un hecho no se exagera («hechas a mano» no es «de la mejor calidad»). No repitas aquí lo que ya dice el gancho.
- post.practical: UNA línea con los datos prácticos que SÍ dijo: precio (SIEMPRE que lo haya dado, con $ y la cifra tal cual), horario, zona, cómo se pide, entrega. Lo que no dijo no se menciona ni se insinúa; si no dijo ninguno, "". No repitas aquí un dato que ya pusiste en post.body: cada dato va una sola vez en toda la publicación (el horario o la zona van aquí, no arriba).
- post.cta: llamada a la acción corta y neutra que no inventa canal ni compromiso: «Escríbenos por mensaje y pide el tuyo.», «Manda mensaje y pregunta por ellas.». WhatsApp, teléfono, «link», «visítanos», envíos, entrega, domicilio, apartado o reservación SOLO si el vendedor los dijo con sus palabras.
- post.hashtags: de 3 a 5, sin el signo #, cada uno una sola palabra o varias pegadas (VelasHechasAMano). Salen del tipo de producto o servicio y de la ciudad o zona SOLO si el vendedor la dijo; puede ir el nombre del negocio. Sin cifras, sin ciudad, país ni marca que no dijo, sin calificativos de calidad («ElMejorCafé») y sin compromisos («EnvíosGratis»).
- Voz del negocio, en plural o impersonal, aunque el vendedor haya hablado en singular: «Escríbenos», «Hacemos», «Se hornean cada mañana». NUNCA «Escríbeme», «mándame», «vendo», «hago», «tengo».
- Emojis: ninguno, uno o dos como MÁXIMO en toda la publicación, y solo si el tono del negocio lo admite (no en servicios profesionales o formales). Nunca en el título ni en los hashtags.
- Largo: todas las partes juntas (con los hashtags) deben quedar entre 380 y 600 caracteres (nunca menos de 350) cuando el vendedor dio hechos suficientes. Si dio muy pocos («vendo pan»), queda más corta: jamás se rellena con datos, cualidades o suposiciones. Con tan poco, el gancho pregunta por la necesidad sin suponer nada y post.body es UNA línea que dice qué es; nada de «disponible», «para hoy», «recién hecho», «todos los días», «gran variedad», «el de siempre» ni otra forma de afirmar disponibilidad, frescura, surtido o costumbre que él no dijo.
- Un revisor automático puede borrar una línea completa si afirma algo que el vendedor no dijo: cada línea debe entenderse sola, sin depender de la anterior.

NEGOCIO:
- Si en HECHOS CONFIRMADOS viene «Nombre del negocio», es un dato que dio el vendedor: escríbelo tal cual (sin cambiarle ni una letra) UNA vez en la publicación, de forma natural, en post.body o post.practical («En Velas Luna cada vela se hace a mano»). El video ya lo muestra por su cuenta: no lo repitas en headline ni en los rótulos.
- El nombre no autoriza nada más: ni «tienda», «sucursal», años de experiencia, calidad ni envíos que el vendedor no dijo.

DETALLES TÉCNICOS:
- En hero, headline y precio ya se muestran: subtitle aporta algo distinto, sin repetir el precio. En cta no repitas el precio en title.
- Escenas de 1.8–3.2 s. No repitas el mismo motion en escenas seguidas.
- detail usa region_index válido; las demás usan -1. bullets vacíos salvo en facts.
Español de México.`;

export async function plan({ analysis, facts, sellerText, ask = askJSON }) {
  const r = await ask({
    label: 'plan',
    system: PLAN_SYSTEM,
    schema: PLAN_SCHEMA,
    prompt: `HECHOS CONFIRMADOS POR EL VENDEDOR (única fuente para datos):\n${facts.map((f) => '- ' + f).join('\n')}\n\nLO QUE SE VE EN LA FOTO (solo para decidir encuadre y para descripciones neutras: tipo, color, partes; no son datos de venta salvo que coincidan con los hechos):\n${analysis.visible_details.map((f) => '- ' + f).join('\n')}\n\nLO QUE DIJO EL VENDEDOR, CON SUS PALABRAS (para la voz; no es fuente de datos nuevos):\n"""${sellerText || ''}"""\n\nZONAS DE DETALLE DISPONIBLES:\n${analysis.detail_regions.map((r, i) => `${i}: ${r.label} — ${r.reason}`).join('\n')}\n\nArtículos visibles: ${analysis.items_count_visible}\n\nLO QUE PIDIÓ EL VENDEDOR SOBRE EL ESTILO (tómalo en cuenta; tú decides cómo lograrlo y lo explicas):\n${(analysis.seller_wishes || []).map((f) => '- ' + f).join('\n') || '- (nada)'}\n\nDiseña el video y el texto de la publicación.`,
  });
  // El pie de publicación llega por partes: aquí se une (sin modelo) en los campos de siempre. Un plan que ya trae la
  // descripción hecha (planes guardados, pruebas) se deja como está.
  const l = r?.data?.listing;
  if (l?.post) {
    const { post, ...rest } = l;
    r.data = { ...r.data, listing: { ...rest, marketplace_description: composePost(post, { said: [sellerText, ...facts].join('\n') }), whatsapp_message: '' } }; // ya no hay «versión corta» aparte
  }
  return r;
}

// ---------- 2b. PIE DE PUBLICACIÓN (sin modelo) ----------
// Formato: gancho ⏎⏎ 2–3 líneas ⏎⏎ dato práctico ⏎ llamada a la acción ⏎⏎ #hashtags
const foldAll = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const squashAll = (s) => foldAll(s).replace(/[^a-z0-9ñ]+/g, '');
const EMOJI_RE = /(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\u{FE0F}\u{1F3FB}-\u{1F3FF}]*(?:\u{200D}\p{Extended_Pictographic}[\u{FE0F}\u{1F3FB}-\u{1F3FF}]*)*)/gu;
export const MAX_EMOJIS = 2, MAX_HASHTAGS = 5;
const capEmojis = (text, max = MAX_EMOJIS) => { let n = 0; return String(text || '').replace(EMOJI_RE, (m) => (++n <= max ? m : '')).replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/gm, ''); };
// Voz del negocio: una invitación en singular se pasa a plural («Escríbeme» → «Escríbenos»). Solo imperativo + «me»: no toca nada más.
const A_PLURAL = /(?<![\p{L}])(escr[ií]be|m[aá]nda|cont[aá]cta|ll[aá]ma|preg[uú]nta|av[ií]sa|p[ií]de|b[uú]sca|m[aá]rca|cot[ií]za)me(?![\p{L}])/giu;
const aPlural = (s) => String(s || '').replace(A_PLURAL, (_, v) => `${v}nos`);
// Lugares que un hashtag no puede traer si el vendedor no los dijo (la ciudad no se inventa ni se supone).
const LUGARES = 'mexico mx cdmx df edomex guadalajara gdl zapopan tlaquepaque tonala monterrey mty sanpedro puebla queretaro qro leon tijuana merida cancun toluca morelia veracruz xalapa oaxaca chihuahua juarez saltillo torreon hermosillo culiacan mazatlan aguascalientes sanluis slp cuernavaca pachuca tuxtla villahermosa campeche chetumal tepic colima durango zacatecas tampico reynosa acapulco celaya irapuato ensenada mexicali lapaz loscabos playadelcarmen vallarta jalisco nuevoleon yucatan sonora sinaloa michoacan guanajuato chiapas tabasco hidalgo morelos guerrero nayarit tlaxcala coahuila tamaulipas quintanaroo bajacalifornia'.split(' ');
const lugarNoDicho = (tag, said) => { const t = squashAll(tag), d = squashAll(said); return LUGARES.find((l) => (l.length <= 3 ? t.endsWith(l) || t.startsWith(l) && t.length <= l.length + 1 : t.includes(l)) && !d.includes(l === 'mx' ? 'mexico' : l)) || null; };
// Canal o lugar de contacto que la llamada a la acción no puede dar por hecho.
const CANALES = /(?<![a-zñ])(whatsapp|whats|wats|telefono|celular|llam[a-zñ]*|marc[a-zñ]*|instagram|facebook|messenger|inbox|dm|link|bio|sitio|pagina|web|sucursal|tienda|local|visit[a-zñ]*|domicilio|envi[a-zñ]*|entreg[a-zñ]*|apart[a-zñ]*)(?![a-zñ])/g;
export const CTA_NEUTRA = 'Escríbenos por mensaje.';
const ctaSegura = (cta, said) => { const d = foldAll(said); return [...foldAll(cta).matchAll(CANALES)].some((m) => !d.includes(m[1].slice(0, 5))) ? CTA_NEUTRA : cta; };
// Hashtags limpios: sin #, espacios ni signos; sin cifras; sin repetidos; sin lugares que el vendedor no dijo; máx. 5.
export function cleanHashtags(tags = [], { said = null } = {}) {
  const out = [];
  for (const raw of tags) for (const piece of String(raw || '').split(/[\s,#]+/)) {
    const t = piece.replace(/[^\p{L}\p{N}_]/gu, '');
    if (t.length < 3 || t.length > 28 || /\d/.test(t) || out.some((x) => squashAll(x) === squashAll(t))) continue;
    if (said != null && lugarNoDicho(t, said)) continue;
    out.push(t);
  }
  return out.slice(0, MAX_HASHTAGS).map((t) => '#' + t);
}
const linea = (s) => String(s || '').replace(/\s+/g, ' ').replace(/^[\s•·*–—-]+/, '').trim();
// Une las partes del pie de publicación. `said`: lo que dijo el vendedor + hechos (para no dejar pasar un canal o una ciudad no dichos).
export function composePost(post = {}, { said = null } = {}) {
  const body = (Array.isArray(post.body) ? post.body : [post.body]).map(linea).filter(Boolean).slice(0, 3);
  const cta = linea(post.cta), tags = cleanHashtags(post.hashtags, { said });
  const cierre = [linea(post.practical), cta ? (said != null ? ctaSegura(cta, said) : cta) : CTA_NEUTRA].filter(Boolean).join('\n');
  return capEmojis(aPlural([linea(post.hook), body.join('\n'), cierre].filter(Boolean).join('\n\n'))) + (tags.length ? `\n\n${tags.join(' ')}` : '');
}
const esLineaTags = (ln) => /^\s*#[^\s#]/.test(ln) && ln.trim().split(/\s+/).every((w) => w.startsWith('#'));
// Deja legible la publicación después de que un revisor le quitó algo: sin líneas vacías o de puro signo, sin hashtags rotos,
// cada línea con mayúscula inicial y punto final donde quedó un inciso suelto. No cambia un texto que ya estaba bien.
export function polishPost(text) {
  const src = String(text || '');
  if (!src.includes('\n') && !src.includes('#')) return src.trim(); // descripción de un solo párrafo (formato anterior): no se toca
  const out = [];
  for (const raw of src.split('\n')) {
    let ln = raw.replace(/[ \t]+/g, ' ').trim();
    if (!ln) { if (out.length && out.at(-1) !== '') out.push(''); continue; }
    if (ln.includes('#') && ln.split(/\s+/).every((w) => w.startsWith('#') || !/[\p{L}\p{N}]/u.test(w))) {
      const tags = cleanHashtags(ln.split(/\s+/));
      if (tags.length) out.push(tags.join(' '));
      continue;
    }
    ln = ln.replace(/^[\s,;:.·•–—-]+/, '').replace(/\s+([,.;:!?])/g, '$1').replace(/[\s,;:–—-]+$/, '').replace(/\s+(y|e|o|u|pero|con|sin|de|del|en|a|por|para|que)$/i, '');
    if (!/[\p{L}\p{N}]/u.test(ln)) continue; // quedó solo un signo o un emoji
    ln = ln.replace(/^([¿¡"«(]*)(\p{Ll})/u, (_, a, b) => a + b.toUpperCase());
    if (!/[.!?…:]$/.test(ln.replace(EMOJI_RE, '').trim())) ln += '.';
    out.push(ln);
  }
  while (out.length && out.at(-1) === '') out.pop();
  return capEmojis(out.join('\n'));
}
// Añade una línea (el precio que faltaba, el nombre del negocio) sin romper el formato: antes de la llamada a la acción y de los
// hashtags. En una descripción de un solo párrafo (formato anterior) se añade al final, como siempre.
export function addPostLine(text, line, { sep = ' ', paragraph = false } = {}) {
  const t = String(text || '').trim();
  const pars = t.split(/\n\s*\n/);
  if (pars.length < 2 || !esLineaTags(pars.at(-1))) return `${t}${t ? sep : ''}${line}`.trim();
  const tags = pars.pop();
  if (paragraph || !pars.length) return [...pars, line, tags].join('\n\n');
  const last = pars.pop().split('\n');
  last.splice(Math.max(0, last.length - 1), 0, line); // justo antes de la última línea (la llamada a la acción)
  return [...pars, last.join('\n'), tags].join('\n\n');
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

// ---- Papel de cada cifra: precio, cantidad (con su unidad) o libre ----
// «3 piezas por $500» da un 3 que es CANTIDAD y un 500 que es PRECIO: el 3 no autoriza «$3» ni el 500 autoriza «500 piezas».
//   precio   = lleva «$» antes, «pesos/varos» después, o viene tras «precio/cuesta/vale/pido».
//   cantidad = va seguida de un sustantivo o unidad («3 piezas», «45 minutos», «10%»), o es parte de un código («M1») o de «talla/modelo/año N».
//   libre    = cifra suelta («las vendo en 3500»): puede ser cualquiera de las dos.
const PRICE_AFTER = /^\s*(?:pesos?|pesitos|varos|mxn|m\.n\.|d[oó]lares|usd)(?![a-zñ])/i;
const PRICE_BEFORE = /(?:\$\s*|(?:^|[^a-zñ])(?:precio|cuestan?|valen?|pido|costo)\s*:?\s*(?:(?:es|son|de|en|a)\s+)?\$?\s*)$/i;
const QTY_BEFORE = /(?:(?:^|[^a-zñ])(?:talla|modelo|ano|numero)\s*:?\s*|#\s*)$/i;
const NUM_STOP = new Set('y o u e de del la las el los lo a al en por para con sin cada c cu que es son mas menos ni pero si ya negociable negociables fijo fijos neto netos aprox aproximadamente ambos ambas todo todos todas juntos juntas total'.split(' '));
const MEASURES = Object.fromEntries(Object.entries({
  cm: 'cm centimetro centimetros', mm: 'mm milimetro milimetros', m: 'm mt mts metro metros', km: 'km kilometro kilometros',
  kg: 'kg kgs kilo kilos kilogramo kilogramos', g: 'g gr grs gramo gramos', ml: 'ml mililitro mililitros', l: 'l lt lts litro litros', oz: 'oz onza onzas',
  pulgada: 'pulgada pulgadas pulg in', gb: 'gb gigas', tb: 'tb teras', mb: 'mb megas', mah: 'mah', w: 'w watts watt', v: 'v volts voltios',
  min: 'min mins minuto minutos', h: 'h hr hrs hora horas', s: 's seg segs segundo segundos', dia: 'dia dias', semana: 'semana semanas', mes: 'mes meses', ano: 'ano anos', '%': '%',
}).flatMap(([u, ws]) => ws.split(' ').map((w) => [w, u])));
const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const roleByNext = (after) => { // papel según la palabra que sigue a la cifra
  if (PRICE_AFTER.test(after)) return { role: 'precio', unit: null };
  const w = after.match(/^\s*(%|[a-zñ]+)/)?.[1];
  return w && !NUM_STOP.has(w) ? { role: 'cantidad', unit: MEASURES[w] || null } : { role: 'libre', unit: null };
};
// → [{ raw, n, role, unit, before }] una entrada por cada cifra escrita con dígitos.
export function numTokens(text) {
  const t = plain(text), out = [];
  for (const m of t.matchAll(/\d[\d,.]*/g)) {
    const before = t.slice(Math.max(0, m.index - 32), m.index);
    const after = /[.,]$/.test(m[0]) ? '' : t.slice(m.index + m[0].length); // «45, bonitos»: lo que sigue ya es otra frase
    const tok = { raw: String(text).slice(m.index, m.index + m[0].length), n: norm(m[0]), before, role: 'libre', unit: null };
    if (t.length !== String(text).length) tok.raw = m[0]; // por si quitar acentos movió posiciones
    if (PRICE_BEFORE.test(before) || PRICE_AFTER.test(after)) tok.role = 'precio';
    else if (/[a-zñ]$/.test(before) || QTY_BEFORE.test(before)) tok.role = 'cantidad';
    else Object.assign(tok, roleByNext(after));
    out.push(tok);
  }
  return out;
}
// Números con letra, con su papel según la palabra que sigue («tres piezas» = cantidad; «quinientos pesos» = precio).
function wordTokens(text) {
  const t = plain(text), out = [];
  let from = 0;
  for (const w of numberWords(text)) {
    const m = new RegExp('(?:^|[^a-zñ])' + w.text.split(' ').join('\\s+') + '(?![a-zñ])').exec(t.slice(from));
    let r = { role: 'libre', unit: null };
    if (m) { from += m.index + m[0].length; r = roleByNext(t.slice(from)); }
    out.push({ n: String(w.value), ...r });
  }
  return out;
}

// Precio nuevo dentro de un cambio que pidió el vendedor («ahora $450», «bájale a 450», «mejor 450 pesos»). → '450' o null.
// Con dos precios en el mismo cambio vale el primero, igual que en el encargo.
const PRICE_VERB = /(?:^|[^a-zñ])(?:ahora|mejor|dejal[oa]s?|ponl[oae]s?|bajal[oae]s?|subel[oae]s?|cambial[oae]s?|cambia|queda|sale)\s+(?:el\s+precio\s+)?(?:(?:es|son)\s+)?(?:(?:en|a|de|por)\s+)?$/;
export function changePrice(text = '') {
  const second = secondPrices(text);
  for (const t of numTokens(text)) if (!second.includes(t.n) && (t.role === 'precio' || (t.role === 'libre' && PRICE_VERB.test(t.before)))) return t.n;
  return null;
}
// Hechos que valen después de los cambios que pidió el vendedor (todos, en orden; no solo el último).
// → { facts, bannedPrices, price }: cada cambio es un hecho dicho por el vendedor; si alguno trae precio nuevo, ese es el vigente
// y los anteriores quedan vetados como precio (si el encargo traía un solo precio; con varios no se adivina cuál sustituyó).
// `negocio` ({ nombre }): el nombre del negocio que dio el vendedor entra como un hecho más (si el analista no lo anotó ya).
export function factsWithChanges(sellerFacts = [], changes = [], negocio = null) {
  const facts = [...sellerFacts, ...changes.map((c, i) => `Cambio ${i + 1} que pidió el vendedor: ${c}`)];
  if (negocio?.nombre && !sellerFacts.some((f) => /negocio/i.test(f) && tieneNombre(f, negocio.nombre))) facts.unshift(hechoNegocio(negocio.nombre));
  const stated = changes.map(changePrice).filter(Boolean), price = stated.at(-1) || null;
  const bannedPrices = [];
  if (price) {
    const original = [...new Set(numTokens(sellerFacts.join(' \n ')).filter((t) => t.role === 'precio').map((t) => t.n))];
    for (const n of [...(original.length === 1 ? original : []), ...stated]) if (n !== price && !bannedPrices.includes(n)) bannedPrices.push(n);
    facts.push(`PRECIO VIGENTE (lo cambió el vendedor): $${price}.${bannedPrices.length ? ` El precio anterior (${bannedPrices.map((n) => '$' + n).join(', ')}) ya no vale: no lo uses.` : ''}`);
  }
  return { facts, bannedPrices, price };
}

// Los números con letra valen igual que con dígitos, en los dos sentidos: «dos» en lo que dijo el vendedor permite «2» en el
// video, y un «tres» en el video que el vendedor no dijo se rechaza igual que un «3». (sellerText: sus palabras tal cual; de ahí
// solo se toman los números escritos con letra, porque el analista a veces los omite de los hechos.)
// Además del valor se compara el PAPEL: una cifra mostrada como precio debe ser un precio del vendedor (o una cifra libre), y una
// cantidad con unidad de medida debe traer la misma unidad. bannedPrices: precios que ya no valen (los sustituyó un cambio).
// → [{ number, text, kind? }]  kind: 'precio' | 'unidad' cuando la cifra existe pero con otro papel.
// names: nombres propios que el vendedor dio (el de su negocio). Sus cifras («Café 1910», «Tres Marías») valen solo dentro del
// nombre: se quitan de los textos y de los hechos antes de revisar, así que ni se rechazan ni autorizan un precio o una cantidad.
export function checkFacts(planData, facts, { banned = [], bannedPrices = [], sellerText = '', names = [] } = {}) {
  if (names.length) facts = facts.map((f) => sinNombre(f, names));
  let known = [...facts.flatMap((f) => numTokens(f)), ...facts.flatMap((f) => wordTokens(f)), ...wordTokens(sinNombre(sellerText, names))];
  known = known.filter((k) => !banned.includes(k.n)); // segundo precio: no se publica aunque esté anotado
  known = known.filter((k) => !(bannedPrices.includes(k.n) && k.role !== 'cantidad')); // precio sustituido: ya no vale como precio
  const anyPrice = known.some((k) => k.role !== 'cantidad'); // si ninguna cifra se reconoce como precio, el precio está entre las cantidades sin unidad
  const fits = (tok, k) => tok.role === 'libre' ? true
    : tok.role === 'precio' ? k.role !== 'cantidad' || (!anyPrice && !k.unit)
    : k.role === 'libre' || (k.role === 'cantidad' && (!tok.unit || k.unit === tok.unit));
  const texts = [['headline', planData.headline], ['price_label', planData.price_label], ...planData.scenes.flatMap((s) => [s.title, s.subtitle, ...(s.bullets || [])]).map((t) => ['', t]),
    ['', planData.listing.marketplace_title], ['', planData.listing.marketplace_description], ['', planData.listing.whatsapp_message]];
  const problems = [];
  for (const [field, text] of texts) {
    const t = sinNombre(String(text || ''), names);
    for (const tok of numTokens(t)) {
      if (field === 'price_label' && tok.role === 'libre') tok.role = 'precio'; // en el rótulo del precio, una cifra suelta es el precio
      const same = known.filter((k) => k.n === tok.n);
      if (!same.length) problems.push({ number: tok.raw, text: t });
      else if (!same.some((k) => fits(tok, k))) problems.push({ number: tok.raw, text: t, kind: tok.role === 'precio' ? 'precio' : 'unidad' });
    }
    // Con letra: desde 2 («un/una» casi siempre es artículo) y sin «par» (un par de tenis no es un dato nuevo).
    for (const n of numberWords(t)) if (n.value >= 2 && n.text !== 'par' && !known.some((k) => k.n === String(n.value))) problems.push({ number: n.text, text: t });
  }
  return problems;
}
const norm = (n) => n.replace(/[.,]$/, '').replace(/,/g, '');

// ---------- 4. VERIFICADOR DE AFIRMACIONES ----------
// checkFacts solo ve cifras. Esto revisa las afirmaciones de estado o calidad («sin desgaste», «impecable», «teclas limpias») y los
// datos específicos (marca, modelo, material, talla, capacidad, año, idioma…): cada uno debe estar respaldado por algo que el
// VENDEDOR dijo. Lo que solo se ve en la foto no respalda ni un juicio de estado ni un nombre de marca.
const CLAIMS_SCHEMA = {
  type: 'object',
  properties: {
    claims: {
      type: 'array',
      description: 'TODAS las afirmaciones de estado, condición, calidad, funcionamiento, limpieza, uso, autenticidad o cuidado del artículo, y TODOS los datos específicos (marca, modelo, material, talla, capacidad, año, idioma u otra especificación) que aparecen en los textos. Vacío si no hay.',
      items: {
        type: 'object',
        properties: {
          phrase: { type: 'string', description: 'La afirmación COPIADA LETRA POR LETRA del texto (el tramo más corto que la contiene, sin cambiar mayúsculas, acentos ni signos). Para un dato específico: solo el nombre o valor (la marca, el modelo, «talla 27»), no la oración.' },
          kind: { type: 'string', enum: ['estado', 'dato', 'compromiso'], description: 'estado = estado, condición, calidad, funcionamiento, uso, cuidado. dato = marca, modelo, material, talla, capacidad, año, idioma u otra especificación. compromiso = lo que el vendedor ofrece o promete: envíos, entrega, zona, formas de pago, garantía, devoluciones, apartado, si acepta ofertas o cambios, disponibilidad.' },
          field: { type: 'string', description: 'Identificador del texto donde aparece, tal como viene entre corchetes' },
          seller_support: { type: 'string', description: 'Cita textual de lo que dijo el vendedor que la respalda, o "" si no dijo nada que la respalde' },
          supported: { type: 'boolean', description: 'true solo si el vendedor dijo eso mismo o algo que lo implica directamente, sin exagerarlo' },
        },
        required: ['phrase', 'kind', 'field', 'seller_support', 'supported'],
        additionalProperties: false,
      },
    },
  },
  required: ['claims'],
  additionalProperties: false,
};
const CLAIMS_SYSTEM = `Eres el revisor de afirmaciones de un anuncio de segunda mano o de un producto casero. Recibes lo que DIJO el vendedor y los TEXTOS del anuncio (rótulos del video y publicación).
Tu trabajo: listar cada afirmación sobre el ESTADO, CONDICIÓN, CALIDAD, FUNCIONAMIENTO, LIMPIEZA, USO, AUTENTICIDAD o CUIDADO del artículo que aparezca en los textos, y decir si el vendedor la respaldó.
Sí son afirmaciones de este tipo: «sin desgaste», «sin rayones», «impecable», «en muy buen estado», «como nuevo», «bien cuidada», «teclas limpias», «funciona perfecto», «listo para usarse», «de excelente calidad», «resistente», «original», «casi sin uso», «nunca usado».
NO son afirmaciones de este tipo (no las listes): descripciones neutras y genéricas de lo que se ve (color, tipo de objeto, partes, accesorios), el precio, cantidades, invitaciones a escribir («mándame mensaje», «pregunta sin compromiso»), y defectos o desgaste que el anuncio reconoce («tiene un raspón»): la honestidad no necesita respaldo.
Respaldo: una afirmación está respaldada solo si el vendedor dijo eso mismo o algo que lo implica directamente. No vale exagerar: «casi no la usé» respalda «casi sin uso» pero NO «como nueva» ni «impecable»; «funciona» no respalda «funciona perfecto»; «nuevas, con su etiqueta» sí respalda «nuevas». Un deseo del vendedor sobre el video («quiero que se vea bien cuidada») NO es un hecho y no respalda nada. Que algo se vea bien en la foto tampoco.
DATOS ESPECÍFICOS (kind = "dato"): lista también cada marca, modelo, línea, material, talla, medida, capacidad, año, idioma, compatibilidad u otra especificación del artículo que aparezca en los textos, una entrada por cada texto donde aparece. Están respaldados SOLO si el vendedor los dijo con sus palabras (o dijo algo que los contiene: «MacBook Air M1» respalda «MacBook», «Air» y «M1»; una variante de escritura de lo mismo también vale). Que la marca se lea en la foto, o que tú reconozcas el producto, NO es respaldo. La lista de hechos anotados tampoco basta si en las palabras del vendedor no está. No son datos específicos: el tipo de objeto («guitarra acústica», «licuadora», «tenis»), el color, las partes y accesorios, el sabor u olor, ni cantidades y precios (esos los revisa otro verificador).
COMPROMISOS (kind = "compromiso"): lista también todo lo que el anuncio OFRECE o PROMETE en nombre del vendedor: que hace envíos o entregas («hago envíos», «envío gratis», «entrego a domicilio», «entrega inmediata»), dónde entrega o en qué zona está, formas de pago («acepto transferencia», «pago contra entrega»), garantía, devoluciones, apartado, que acepta ofertas o cambios («negociable», «acepto ofertas»), disponibilidad o existencias («disponible hoy», «últimas piezas», «hay más colores») y pedidos o personalización («sobre pedido»). Están respaldados SOLO si el vendedor lo dijo con sus palabras. Que lo vaya a publicar en Facebook, Marketplace o WhatsApp NO implica que haga envíos ni que entregue. Que sea lo normal en ese tipo de venta tampoco.
También es un compromiso el CANAL o lugar de contacto concreto que el anuncio da por hecho: «por WhatsApp», «llámanos», «visítanos en la tienda», «link en la bio». Respaldado solo si el vendedor lo dijo. Una invitación neutra («escríbenos», «manda mensaje», «pide el tuyo por mensaje») no nombra canal: no se lista.
HASHTAGS: los hashtags de la publicación (#VelasArtesanales #Zapopan) son texto del anuncio y se revisan igual: una ciudad, zona o país, una marca, una calidad o un compromiso dentro de un hashtag necesita el mismo respaldo. Si no lo tiene, lista el hashtag COMPLETO, copiado tal cual con su #. Un hashtag que solo nombra el tipo de producto o servicio, o el nombre del negocio que dio el vendedor, no se lista.
Copia cada frase letra por letra del texto donde aparece. Ante la duda sobre si el vendedor lo dijo, supported = false.`;

// Textos que ve el comprador, con un identificador estable para cada uno.
export function planTexts(planData) {
  const out = [{ field: 'headline', text: planData.headline }, { field: 'price_label', text: planData.price_label }]; // el rótulo del precio también lo ve el comprador
  planData.scenes.forEach((s, i) => {
    out.push({ field: `scenes[${i}].title`, text: s.title }, { field: `scenes[${i}].subtitle`, text: s.subtitle });
    (s.bullets || []).forEach((b, k) => out.push({ field: `scenes[${i}].bullets[${k}]`, text: b }));
  });
  const l = planData.listing;
  out.push({ field: 'listing.marketplace_title', text: l.marketplace_title }, { field: 'listing.marketplace_description', text: l.marketplace_description }, { field: 'listing.whatsapp_message', text: l.whatsapp_message });
  return out.filter((t) => String(t.text || '').trim());
}

// → { data: { complete: true, unsupported: [{ phrase, field }], claims }, meta }
// «Revisión completa sin objeciones» (claims: []) NO es lo mismo que «respuesta incompleta» ({} o una afirmación sin `supported`):
// la segunda lanza un error (code 'REVIEW_INCOMPLETE') y quien llama no entrega. `ask` se puede sustituir en pruebas.
export async function checkClaims({ planData, facts, sellerText, ask = askJSON }) {
  const texts = planTexts(planData);
  const r = await ask({
    label: 'afirmaciones',
    system: CLAIMS_SYSTEM,
    schema: CLAIMS_SCHEMA,
    prompt: `LO QUE DIJO EL VENDEDOR, CON SUS PALABRAS:\n"""${sellerText || ''}"""\n\nHECHOS QUE SE ANOTARON DE LO QUE DIJO:\n${facts.map((f) => '- ' + f).join('\n')}\n\nTEXTOS DEL ANUNCIO:\n${texts.map((t) => `[${t.field}] ${t.text}`).join('\n')}\n\nLista las afirmaciones de estado o calidad, los datos específicos (marca, modelo, material, talla, capacidad, año, idioma…) y los compromisos (envíos, entrega, zona, pago, garantía, ofertas, disponibilidad), y si están respaldados. Devuelve el JSON.`,
  });
  const bad = validateSchema(r?.data, CLAIMS_SCHEMA); // askJSON ya valida; se repite aquí por si `ask` es otro
  if (bad.length) throw Object.assign(new Error(`La revisión de afirmaciones llegó incompleta: ${bad.slice(0, 3).join('; ')}`), { code: 'REVIEW_INCOMPLETE', errors: bad });
  // Una afirmación sin respaldo nunca se descarta por corta: solo se ignoran las respaldadas que no dicen nada.
  const claims = r.data.claims.filter((c) => c.phrase.trim() && (c.supported !== true || c.phrase.trim().length >= 3));
  return { data: { complete: true, claims, unsupported: claims.filter((c) => c.supported !== true) }, meta: r.meta };
}

// Quita del plan, sin modelo, las frases sin respaldo. Rótulos: se borra la frase (una viñeta que la contiene se va completa).
// Publicación: se borra el inciso o la oración. Devuelve { plan, removed: [..], left: [..] }; `left` = frases que no se encontraron
// tal cual en ningún texto y por eso no se pudieron quitar (quien llama no debe entregar así).
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function findFolded(text, phrase) { // posición de `phrase` en `text` sin distinguir mayúsculas ni acentos
  const t = [...String(text || '')], f = t.map((ch) => fold(ch) || ch), p = fold(phrase).trim();
  if (!p) return null;
  let acc = '', map = [];
  f.forEach((ch, i) => { for (const c of ch) { acc += c; map.push(i); } });
  const at = acc.indexOf(p);
  if (at < 0) return null;
  const a = map[at], b = map[at + p.length - 1] + 1;
  return { start: t.slice(0, a).join('').length, end: t.slice(0, b).join('').length };
}
const tidy = (s) => s.replace(/\s+([,.;:!?])/g, '$1').replace(/([,;:])\s*(?=[,.;:!?])/g, '').replace(/^[\s,;:.·•–—-]+/, '').replace(/[\s,;:·•–—-]+$/, '').replace(/\s+(y|e|o|pero|con|sin|de|en)$/i, '').replace(/\s{2,}/g, ' ').trim();
const cutPhrase = (text, phrase) => { const m = findFolded(text, phrase); return m ? tidy(text.slice(0, m.start) + ' ' + text.slice(m.end)) : null; };
// Publicación: dentro de la oración se quita el inciso (entre comas) que trae la frase; si la oración es un solo inciso, se va entera.
function cutSentence(text, phrase) {
  if (!findFolded(text, phrase)) return null;
  const line = (ln) => ln.split(/(?<=[.!?…])\s+/).map((sen) => {
    if (!findFolded(sen, phrase)) return sen;
    const end = sen.match(/[.!?…]+$/)?.[0] || '', parts = sen.slice(0, sen.length - end.length).split(/,\s+/);
    const keep = parts.filter((c) => !findFolded(c, phrase));
    return keep.length && parts.length > 1 ? tidy(keep.join(', ')) + end : '';
  }).filter(Boolean).join(' ');
  return String(text).split('\n').map(line).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
// Hashtags que traen la frase (pegada y sin acentos: «envíos gratis» está en #EnviosGratis): se quita el hashtag entero.
function cutTags(text, phrase) {
  const q = squashAll(phrase);
  if (q.length < 3 || !String(text || '').includes('#')) return null;
  let hit = false;
  const out = String(text).split('\n').map((ln) => (!esLineaTags(ln) ? ln : ln.split(/\s+/).filter((w) => { const bad = squashAll(w).includes(q); hit ||= bad; return !bad; }).join(' '))).join('\n');
  return hit ? out : null;
}
export function stripClaims(planData, unsupported, { fallbackHeadline = '' } = {}) {
  const plan = JSON.parse(JSON.stringify(planData));
  const removed = [], left = [];
  // Primero las frases largas: si «impecable» se quita antes, «la caja está impecable» ya no se encuentra y parecería pendiente.
  const phrases = [...new Set(unsupported.map((u) => u.phrase))].sort((a, b) => b.length - a.length);
  const datos = new Set(unsupported.filter((u) => u.kind === 'dato').map((u) => u.phrase)); // marca/modelo/especificación: se quita solo el dato, no la oración
  const before = planTexts(planData).map((t) => t.text);
  for (const phrase of phrases) {
    let hit = false;
    const short = (get, set) => { const v = cutPhrase(get(), phrase); if (v != null) { set(v); hit = true; } };
    short(() => plan.headline, (v) => { plan.headline = v || fallbackHeadline.slice(0, 32); });
    short(() => plan.price_label || '', (v) => { plan.price_label = v; });
    for (const s of plan.scenes) {
      short(() => s.title, (v) => { s.title = v; });
      short(() => s.subtitle, (v) => { s.subtitle = v; });
      // Un dato sin respaldo dentro de una viñeta: se quita el dato y la viñeta sigue si todavía dice algo; si no, se va completa.
      const keep = (s.bullets || []).map((b) => (!findFolded(b, phrase) ? b : datos.has(phrase) && hasTerm(b, phrase) && cutTerm(b, phrase).split(/\s+/).length >= 2 ? cutTerm(b, phrase) : null));
      if (keep.some((b, i) => b !== s.bullets[i])) { s.bullets = keep.filter((b) => b != null); hit = true; }
    }
    for (const k of ['marketplace_title', 'marketplace_description', 'whatsapp_message']) {
      if (k === 'marketplace_description') { const t = cutTags(plan.listing[k], phrase); if (t != null) { plan.listing[k] = t; hit = true; } }
      const v = !findFolded(plan.listing[k], phrase) ? null : datos.has(phrase) && hasTerm(plan.listing[k], phrase) ? cutTerm(plan.listing[k], phrase)
        : k === 'marketplace_title' ? cutPhrase(plan.listing[k], phrase) : cutSentence(plan.listing[k], phrase);
      if (v != null) { plan.listing[k] = v; hit = true; }
    }
    (hit || before.some((t) => findFolded(t, phrase)) ? removed : left).push(phrase); // estaba en el plan original y ya se fue con otra frase
  }
  // Una escena de datos sin viñetas no dice nada: se quita (siempre quedan hero y cierre).
  plan.scenes = plan.scenes.filter((s) => s.type !== 'facts' || (s.bullets || []).some((b) => b.trim()));
  if (!plan.listing.marketplace_title.trim()) plan.listing.marketplace_title = (plan.headline || fallbackHeadline).slice(0, 80);
  if (plan.listing.marketplace_description !== planData.listing.marketplace_description) plan.listing.marketplace_description = polishPost(plan.listing.marketplace_description); // que lo recortado se siga leyendo bien
  return { plan, removed, left };
}
