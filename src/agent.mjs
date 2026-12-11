// El agente: mira la foto, entiende lo que el vendedor dijo, pregunta solo lo que
// afecta la venta y luego toma TODAS las decisiones creativas del video.
import { askJSON } from './llm.mjs';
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

ESTADO Y CALIDAD (regla dura; un revisor automático rechaza el plan si la rompes):
- Los rótulos del video y la publicación solo pueden AFIRMAR estado, condición, calidad, funcionamiento, limpieza, uso, autenticidad o cuidado del artículo si el VENDEDOR lo dijo (está en HECHOS CONFIRMADOS o en sus palabras). Usa su misma idea, sin subirle: si dijo «casi no la usé», no escribas «como nueva»; si dijo «funciona», no escribas «funciona perfecto».
- Lo que solo se VE en la foto se puede describir de forma NEUTRA: color, tipo, material evidente, partes y accesorios visibles, textos o marcas legibles («color azul», «con su cable», «teclado en español»). NUNCA como juicio de estado: prohibido «sin desgaste», «sin rayones», «impecable», «en muy buen estado», «como nuevo», «bien cuidado», «teclas limpias», «pantalla intacta», «de excelente calidad», «resistente», «original», si el vendedor no lo dijo. Que algo se vea bien en la foto no lo vuelve un hecho.
- Si el vendedor PIDIÓ que el video transmita algo («que se vea que está bien cuidada»), eso es un deseo de estilo, no un hecho: lógralo con el encuadre, el lugar y sus hechos reales, no escribiendo la afirmación.
- Si no dijo nada del estado, no hables del estado: describe qué es y deja que la foto hable.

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

// Los números con letra valen igual que con dígitos, en los dos sentidos: «dos» en lo que dijo el vendedor permite «2» en el
// video, y un «tres» en el video que el vendedor no dijo se rechaza igual que un «3». (sellerText: sus palabras tal cual; de ahí
// solo se toman los números escritos con letra, porque el analista a veces los omite de los hechos.)
export function checkFacts(planData, facts, { banned = [], sellerText = '' } = {}) {
  const joined = facts.join(' ').toLowerCase();
  const factNums = new Set((joined.match(/\d[\d,.]*/g) || []).map(norm));
  for (const n of [...wordNumbers(joined), ...wordNumbers(sellerText)]) factNums.add(n);
  for (const b of banned) factNums.delete(b); // segundo precio: no se publica aunque esté anotado
  const texts = [planData.headline, planData.price_label, ...planData.scenes.flatMap((s) => [s.title, s.subtitle, ...s.bullets]),
    planData.listing.marketplace_title, planData.listing.marketplace_description, planData.listing.whatsapp_message];
  const problems = [];
  for (const t of texts) {
    for (const n of t.match(/\d[\d,.]*/g) || []) if (!factNums.has(norm(n))) problems.push({ number: n, text: t });
    // Con letra: desde 2 («un/una» casi siempre es artículo) y sin «par» (un par de tenis no es un dato nuevo).
    for (const n of numberWords(t)) if (n.value >= 2 && n.text !== 'par' && !factNums.has(String(n.value))) problems.push({ number: n.text, text: t });
  }
  return problems;
}
const norm = (n) => n.replace(/[.,]$/, '').replace(/,/g, '');

// ---------- 4. VERIFICADOR DE AFIRMACIONES ----------
// checkFacts solo ve cifras. Esto revisa las afirmaciones de estado o calidad («sin desgaste», «impecable», «teclas limpias»):
// cada una debe estar respaldada por algo que el VENDEDOR dijo. Lo que solo se ve en la foto no respalda un juicio de estado.
const CLAIMS_SCHEMA = {
  type: 'object',
  properties: {
    claims: {
      type: 'array',
      description: 'TODAS las afirmaciones de estado, condición, calidad, funcionamiento, limpieza, uso, autenticidad o cuidado del artículo que aparecen en los textos. Vacío si no hay.',
      items: {
        type: 'object',
        properties: {
          phrase: { type: 'string', description: 'La afirmación COPIADA LETRA POR LETRA del texto (el tramo más corto que la contiene, sin cambiar mayúsculas, acentos ni signos)' },
          field: { type: 'string', description: 'Identificador del texto donde aparece, tal como viene entre corchetes' },
          seller_support: { type: 'string', description: 'Cita textual de lo que dijo el vendedor que la respalda, o "" si no dijo nada que la respalde' },
          supported: { type: 'boolean', description: 'true solo si el vendedor dijo eso mismo o algo que lo implica directamente, sin exagerarlo' },
        },
        required: ['phrase', 'field', 'seller_support', 'supported'],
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
NO son afirmaciones de este tipo (no las listes): descripciones neutras de lo que se ve (color, tipo, material, partes, accesorios, marcas o textos legibles), el precio, cantidades, la zona o la entrega, invitaciones («mándame mensaje»), y defectos o desgaste que el anuncio reconoce («tiene un raspón»): la honestidad no necesita respaldo.
Respaldo: una afirmación está respaldada solo si el vendedor dijo eso mismo o algo que lo implica directamente. No vale exagerar: «casi no la usé» respalda «casi sin uso» pero NO «como nueva» ni «impecable»; «funciona» no respalda «funciona perfecto»; «nuevas, con su etiqueta» sí respalda «nuevas». Un deseo del vendedor sobre el video («quiero que se vea bien cuidada») NO es un hecho y no respalda nada. Que algo se vea bien en la foto tampoco.
Copia cada frase letra por letra del texto donde aparece. Ante la duda sobre si el vendedor lo dijo, supported = false.`;

// Textos que ve el comprador, con un identificador estable para cada uno.
export function planTexts(planData) {
  const out = [{ field: 'headline', text: planData.headline }];
  planData.scenes.forEach((s, i) => {
    out.push({ field: `scenes[${i}].title`, text: s.title }, { field: `scenes[${i}].subtitle`, text: s.subtitle });
    (s.bullets || []).forEach((b, k) => out.push({ field: `scenes[${i}].bullets[${k}]`, text: b }));
  });
  const l = planData.listing;
  out.push({ field: 'listing.marketplace_title', text: l.marketplace_title }, { field: 'listing.marketplace_description', text: l.marketplace_description }, { field: 'listing.whatsapp_message', text: l.whatsapp_message });
  return out.filter((t) => String(t.text || '').trim());
}

// → { data: { unsupported: [{ phrase, field }], claims }, meta }
export async function checkClaims({ planData, facts, sellerText }) {
  const texts = planTexts(planData);
  const r = await askJSON({
    label: 'afirmaciones',
    system: CLAIMS_SYSTEM,
    schema: CLAIMS_SCHEMA,
    prompt: `LO QUE DIJO EL VENDEDOR, CON SUS PALABRAS:\n"""${sellerText || ''}"""\n\nHECHOS QUE SE ANOTARON DE LO QUE DIJO:\n${facts.map((f) => '- ' + f).join('\n')}\n\nTEXTOS DEL ANUNCIO:\n${texts.map((t) => `[${t.field}] ${t.text}`).join('\n')}\n\nLista las afirmaciones de estado o calidad y si están respaldadas. Devuelve el JSON.`,
  });
  const claims = (r.data.claims || []).filter((c) => c.phrase && c.phrase.trim().length >= 3);
  return { data: { claims, unsupported: claims.filter((c) => c.supported !== true) }, meta: r.meta };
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
export function stripClaims(planData, unsupported, { fallbackHeadline = '' } = {}) {
  const plan = JSON.parse(JSON.stringify(planData));
  const removed = [], left = [];
  // Primero las frases largas: si «impecable» se quita antes, «la caja está impecable» ya no se encuentra y parecería pendiente.
  const phrases = [...new Set(unsupported.map((u) => u.phrase))].sort((a, b) => b.length - a.length);
  const before = planTexts(planData).map((t) => t.text);
  for (const phrase of phrases) {
    let hit = false;
    const short = (get, set) => { const v = cutPhrase(get(), phrase); if (v != null) { set(v); hit = true; } };
    short(() => plan.headline, (v) => { plan.headline = v || fallbackHeadline.slice(0, 32); });
    for (const s of plan.scenes) {
      short(() => s.title, (v) => { s.title = v; });
      short(() => s.subtitle, (v) => { s.subtitle = v; });
      const keep = (s.bullets || []).filter((b) => !findFolded(b, phrase));
      if (keep.length !== (s.bullets || []).length) { s.bullets = keep; hit = true; }
    }
    for (const k of ['marketplace_title', 'marketplace_description', 'whatsapp_message']) {
      const v = k === 'marketplace_title' ? cutPhrase(plan.listing[k], phrase) : cutSentence(plan.listing[k], phrase);
      if (v != null) { plan.listing[k] = v; hit = true; }
    }
    (hit || before.some((t) => findFolded(t, phrase)) ? removed : left).push(phrase); // estaba en el plan original y ya se fue con otra frase
  }
  // Una escena de datos sin viñetas no dice nada: se quita (siempre quedan hero y cierre).
  plan.scenes = plan.scenes.filter((s) => s.type !== 'facts' || (s.bullets || []).some((b) => b.trim()));
  if (!plan.listing.marketplace_title.trim()) plan.listing.marketplace_title = (plan.headline || fallbackHeadline).slice(0, 80);
  return { plan, removed, left };
}
