// Plantillas con PERSONAJE (decisión de Saúl, 11-dic): un personaje ficticio habla a cámara ~8 s.
//   ugc          (con foto)  el personaje presenta el artículo y la FOTO REAL del vendedor aparece en una tarjeta y en el cierre.
//   presentador  (sin foto)  servicios y negocios: el personaje presenta; cierre con tarjeta de texto.
// Agentes: analista → director ⇄ verificador de hechos  ∥  guionista ⇄ verificador de hechos (+ honestidad del personaje)
//          → casting (imagen del personaje, revisada) → actuación (Veo anima esa imagen con voz)
//          → revisor del clip (transcribe lo dicho y mira los cuadros) → render (src/ugc-render.mjs).
// Reglas que se hacen cumplir aquí:
//   - Fidelidad: el personaje NO sostiene ni muestra el artículo; lo que se ve del artículo es la foto del vendedor tal cual.
//   - Honestidad: el personaje presenta; no dice ser el vendedor, quien lo hizo ni un cliente, salvo pedido explícito (con cita).
//   - Datos: el guion pasa por los mismos verificadores que los rótulos (cifras, afirmaciones, compromisos, marca no dicha),
//     y el clip se transcribe de vuelta: las cifras dichas deben ser exactamente las del guion.
//   - Respaldo: con foto, si este camino falla se entrega con la plantilla `producto` (y se anota); sin foto, error claro.
// Todos los proveedores se pueden sustituir (`deps`) para probar sin red ni llaves.
// Algunas notas llevan `ver`: piezas para ENSEÑAR en la pantalla de espera (el servidor las sanea y sirve solo archivos de su lista blanca):
//   { guion } · { imagen: 'personaje.png' } · { veredicto: 'pasa' | 'rechazado', revisa: <agente revisado>, comparacion?: 'ugc/…_lado_a_lado.jpg' }
import { mkdir, writeFile, readFile, access } from 'node:fs/promises';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import { analyze, checkFacts, checkClaims, stripClaims, secondPrices, factsWithChanges, unstatedTerms, checkUnstated, cutTerm, numTokens, BRAND_TIP } from './agent.mjs';
import { askJSON } from './llm.mjs';
import { cutout } from './cutout.mjs';
import { start, finish, direct, nota, notaNegocio, marcaDe, MUSIC_TIP } from './pipeline.mjs';
import { sinNombre, dichoConNegocio, nombresDe } from './negocio.mjs';
import { transcribe } from './transcribe.mjs';
import { animate } from './veo.mjs';
import { vfetch, publisherURL } from './vertex.mjs';
import { STUDIO_MODEL } from './studio.mjs';
import { llmCost, veoCost, imageCost } from './costs.mjs';
import { runProc, checkAbort, isAbort } from './cancel.mjs';
import { numberWords } from './numbers.mjs';
import { renderUgc, ugcTexts } from './ugc-render.mjs';
import { checkSameItem, sameItemSummary } from './fidelity.mjs';

const exists = (p) => access(p).then(() => true, () => false);
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const squash = (s) => fold(s).replace(/[^a-z0-9ñ]+/g, '');
const VEO_LOC = process.env.PEV_VEO_LOC || 'global';
const CLIP_SECONDS = 8, CLIP_TIER = process.env.PEV_AVATAR_TIER || 'lite'; // Lite: US$0.05/s con voz (decisión de Saúl, 11-dic); 'fast' para comparar
export const MAX_WORDS = 22, HARD_MAX_WORDS = 26;
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);

// ---------- Reglas sin modelo ----------
// ¿El vendedor pidió de forma explícita que no salga nadie / que sea solo el producto?
export function wantsNoPerson(text) {
  const t = fold(text);
  return /\b(sin|no quiero|no pongas|no pongan|que no salga|no salga|nada de)\s+(que salga\s+)?(a\s+)?(ningun[ao]?\s+|una?\s+|l[ao]s?\s+|el\s+)?(persona|personas|gente|avatar|avatares|presentador|presentadora|personaje|personajes|nadie)\b/.test(t)
    || /\bsolo (el|la|los|las|mi|mis) (producto|productos|articulo|articulos|foto|fotos)\b/.test(t) || /\bsolo (del|de mi|de la|de los|de las) (producto|productos|articulo|articulos)\b/.test(t);
}
// Frases en las que quien habla se presenta como el vendedor, el fabricante, el profesional o un cliente. → palabras encontradas.
const PERSONA = [
  /\b(yo|soy|somos|conmigo|mi|mis|mio|mia|mios|mias|nuestr[oa]s?)\b/g,
  /\b(vendo|vendemos|ofrezco|ofrecemos|hago|hacemos|hice|hicimos|preparo|preparamos|cocino|cocinamos|fabrico|fabricamos|reparo|reparamos|atiendo|atendemos|asesoro|asesoramos|entrego|entregamos|instalo|instalamos|rento|rentamos|tengo|tenemos|doy|damos|dejo|dejamos|recomiendo|recomendamos|garantizo|garantizamos|contamos|estamos|estoy)\b/g,
  /\b(manda|escribe|llama|contacta|pregunta|busca|marca|avisa|pide|habla|visita|cotiza|sigue|encuentra|di)(me|nos)\b/g,
  /\b(me|nos)\s+(mandas|escribes|llamas|dices|avisas|buscas|contactas|preguntas|marcas|encuentras|pides)\b/g,
];
const PERSONA_ACENTO = /(?<![a-zñáéíóú])(compré|usé|probé|estrené|quedé|encantó|encantaron)(?![a-zñáéíóú])/gi; // «la compré», «me encantó»: testimonio de cliente
// names: el nombre del negocio no cuenta («Mi Tiendita» no es el personaje diciendo «mi»).
export function personaClaims(script, names = []) {
  script = sinNombre(script, names);
  const t = fold(script), out = [];
  for (const re of PERSONA) for (const m of t.matchAll(re)) out.push(m[0]);
  for (const m of String(script || '').matchAll(PERSONA_ACENTO)) out.push(m[0].toLowerCase());
  if (/\bme\s+(encanta|encantan|gusta|gustan|funciono|sirvio|salvo)\b/.test(t)) out.push(t.match(/\bme\s+\w+/)[0]);
  return [...new Set(out)];
}
// El vendedor pidió que el personaje hable como él: solo vale si la cita está de verdad en sus palabras.
export function sellerAskedFirstPerson(g, sellerText) {
  const q = squash(g?.cita_vendedor);
  return !!(g?.personaje_es_vendedor && q.length >= 8 && squash(sellerText).includes(q));
}
// Cifras de un texto, con dígitos o con letra, como conjunto ordenado («2 vasos» = «dos vasos»).
export function spokenNumbers(text) {
  const a = numTokens(text).map((x) => x.n.replace(/[.,]+$/, ''));
  const b = numberWords(text).filter((n) => n.value >= 2 && n.text !== 'par').map((n) => String(n.value));
  return [...new Set([...a, ...b])].sort();
}
// Cifras que son parte del nombre del negocio; «1910» también se dice «diecinueve diez».
const ownNumbers = (names = []) => new Set(names.flatMap((n) => spokenNumbers(n)).flatMap((n) => (/^\d{4}$/.test(n) ? [n, String(+n.slice(0, 2)), String(+n.slice(2))] : [n])));
// Lo dicho contra el guion: cifras idénticas y, además, que de verdad sea el mismo texto (palabras del guion que se oyen).
// names: las cifras que son parte del nombre del negocio («Café 1910») no se comparan: la voz puede decirlas de varias formas.
export function compareSpoken(script, heard, { names = [] } = {}) {
  const propias = ownNumbers(names);
  const a = spokenNumbers(script).filter((n) => !propias.has(n)), b = spokenNumbers(heard).filter((n) => !propias.has(n));
  const sw = [...new Set(fold(script).match(/[a-zñ]{4,}/g) || [])], hw = new Set(fold(heard).match(/[a-zñ]{4,}/g) || []);
  const overlap = sw.length ? sw.filter((w) => hw.has(w)).length / sw.length : 1;
  const numbersOk = a.length === b.length && a.every((n, i) => n === b[i]);
  // Tartamudeo o palabra deformada («Conchanchas» por «Conchas»): una palabra oída que no está en el guion, empieza igual que una del guion y es 2+ letras más larga.
  const stutter = [...hw].filter((w) => !sw.includes(w) && sw.some((x) => w.length >= x.length + 2 && w.slice(0, 4) === x.slice(0, 4) && !sw.some((y) => y.startsWith(w.slice(0, x.length + 1)))));
  return { ok: numbersOk && overlap >= 0.6 && !stutter.length, numbersOk, script_numbers: a, heard_numbers: b, overlap: +overlap.toFixed(2), ...(stutter.length ? { stutter } : {}) };
}
// El guion con la forma de un plan, para pasarlo por checkFacts / checkClaims / stripClaims tal cual existen.
const scriptPlan = (guion) => ({ headline: '', price_label: '', scenes: [{ type: 'hero', title: guion, subtitle: '', bullets: [] }], listing: { marketplace_title: '', marketplace_description: '', whatsapp_message: '' } });

// ---------- Lo DICHO en el clip contra los hechos del vendedor (sin modelo) ----------
// El modelo de video puede AÑADIR algo al guion («con garantía», «envíos a todo México»). Compromisos por familia: cada término
// oído vale solo si el guion ya aprobado trae uno de la misma familia con la misma raíz (el transcriptor cambia terminaciones:
// «entregan el centro» por «entrega en el centro») o si el vendedor lo dijo con sus palabras y sin negarlo («no hago envíos»).
const COMPROMISOS = [
  ['envíos', /(?<![a-zñ0-9])(envios?|enviamos|envian|enviarl[oa]s?|se envian?|paqueteria|mensajeria|a todo mexico|a toda la republica|a todo el pais)(?![a-zñ0-9])/g],
  ['entrega', /(?<![a-zñ0-9])(entregas?|entregan|entregamos|entrego|entregar|a domicilio|punto medio)(?![a-zñ0-9])/g],
  ['garantía', /(?<![a-zñ0-9])(garantias?|garantizad[oa]s?|garantizan?|devolucion(?:es)?|reembolsos?)(?![a-zñ0-9])/g],
  ['formas de pago', /(?<![a-zñ0-9])(transferencias?|tarjetas?|efectivo|meses sin intereses|contra entrega|depositos?|pagos? con|pagos? en|se aceptan? pagos?)(?![a-zñ0-9])/g],
  ['ofertas', /(?<![a-zñ0-9])(ofertas?|negociables?|descuentos?|promocion(?:es)?|rebajas?|gratis|de regalo|2x1|dos por uno)(?![a-zñ0-9])/g],
];
const raiz = (w) => w.replace(/^se /, '').slice(0, 4);
// → [{ tipo, frase, at }] términos de compromiso en un texto (posición en el texto sin acentos).
export function commitments(text) {
  const t = fold(text), out = [];
  for (const [tipo, re] of COMPROMISOS) for (const m of t.matchAll(re)) out.push({ tipo, frase: m[0], at: m.index });
  return out;
}
const NEGADO = /(?<![a-zñ])(no|sin|ni|tampoco|nunca)(?![a-zñ])[^.,;!?\n]{0,24}$/;
// La oración de `text` que trae `needle` (ya sin acentos) como palabra completa, acotada para citarla en una nota.
function oracion(text, needle) {
  const re = new RegExp(`(?<![a-zñ0-9])${needle.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![a-zñ0-9])`);
  const s = String(text || '').split(/(?<=[.!?…])\s+/).find((x) => re.test(fold(x))) || String(text || '');
  const t = s.replace(/["“”«»]/g, '').replace(/\s+/g, ' ').trim();
  return t.length > 120 ? t.slice(0, 117).replace(/\s+\S*$/, '') + '…' : t;
}
// Lo que se OYE y el vendedor no dio: cifras (checkFacts), compromisos, marca/modelo no dichos (checkUnstated) y primera persona.
// Lo que ya venía en el guion aprobado no se vuelve a juzgar aquí (eso ya pasó su revisión); solo lo añadido.
// → { ok, cifras, compromisos: [{ tipo, frase }], datos, persona, citas: [oraciones oídas con el problema] }
export function spokenUnsaid({ guion, heard, facts = [], sellerText = '', numOpts = {}, names = [], vetados = [], allowFirstPerson = false }) {
  const propias = ownNumbers(names), delGuion = new Set(spokenNumbers(guion));
  const cifras = [...new Set(checkFacts(scriptPlan(heard), facts, numOpts).map((x) => String(x.number)))]
    .filter((n) => { const v = spokenNumbers(n); return !v.length || !v.every((x) => propias.has(x) || delGuion.has(x)); });
  const enGuion = commitments(sinNombre(guion, names));
  const dichoV = fold([sellerText, ...facts].join(' \n '));
  const delVendedor = commitments(dichoV).filter((c) => !NEGADO.test(dichoV.slice(Math.max(0, c.at - 40), c.at)));
  const cubre = (lista, c) => lista.some((x) => x.tipo === c.tipo && raiz(x.frase) === raiz(c.frase));
  const compromisos = commitments(sinNombre(heard, names)).filter((c) => !cubre(enGuion, c) && !cubre(delVendedor, c)).map(({ tipo, frase }) => ({ tipo, frase }));
  const antes = new Set(checkUnstated(scriptPlan(guion), vetados).map((x) => fold(x.phrase)));
  const datos = [...new Set(checkUnstated(scriptPlan(heard), vetados).map((x) => x.phrase))].filter((x) => !antes.has(fold(x)));
  const persona = allowFirstPerson ? [] : personaClaims(heard, names).filter((w) => !personaClaims(guion).includes(w));
  const citas = [...new Set([...cifras, ...compromisos.map((c) => c.frase), ...datos, ...persona].map((w) => oracion(heard, fold(w))))];
  return { ok: !cifras.length && !compromisos.length && !datos.length && !persona.length, cifras, compromisos, datos, persona, citas };
}
const cutSentences = (script, bad) => String(script).split(/(?<=[.!?…])\s+/).filter((s) => !bad.some((w) => new RegExp(`(?<![a-zñ])${w.replace(/\s+/g, '\\s+')}(?![a-zñ])`).test(fold(s)))).join(' ').trim();

// ---------- Analista sin foto (servicios) ----------
const SERVICE_SCHEMA = {
  type: 'object',
  properties: {
    item_name_guess: { type: 'string', description: 'Nombre corto y neutral de lo que se ofrece (ej. "Asesoría legal", "Plomería a domicilio"), solo con palabras del vendedor' },
    seller_facts: { type: 'array', items: { type: 'string' }, description: 'Hechos que el VENDEDOR dijo explícitamente (qué ofrece, precio, zona, horario, experiencia…). Cada uno como frase corta.' },
    seller_wishes: { type: 'array', items: { type: 'string' }, description: 'Lo que pidió sobre cómo debe ser el video o dónde lo va a publicar. Vacío si nada.' },
    tips: { type: 'array', maxItems: 3, items: { type: 'object', properties: { tip: { type: 'string' }, why: { type: 'string' } }, required: ['tip', 'why'], additionalProperties: false }, description: 'Sugerencias concretas para completar el anuncio (dato que falta). Sin porcentajes ni estadísticas inventadas. Vacío si ya está bien.' },
  },
  required: ['item_name_guess', 'seller_facts', 'seller_wishes', 'tips'],
  additionalProperties: false,
};
const SERVICE_SYSTEM = `Eres "Ponlo en venta". Una persona quiere un video corto para anunciar un SERVICIO o un negocio y no mandó foto. Lee lo que dijo.
- seller_facts = SOLO lo que dijo con sus palabras. No completes ni supongas nada: precio, zona, horario, años de experiencia, títulos, garantía, formas de pago y entrega solo si los dijo.
- DOS PRECIOS para lo mismo («400 o lo menos 350»): se anota solo el PRIMERO.
- Que quiera el anuncio para Facebook o WhatsApp es un deseo (seller_wishes), no un hecho, y no implica atención a domicilio ni envíos.
- No haces preguntas. Lo que falta y ayudaría a vender va en tips, amable y concreto.
Español de México.`;
const NO_PHOTO_NOTE = '(NO HAY FOTO: es un servicio o un negocio. El video es una persona ficticia hablando a cámara y un cierre con texto; de este plan solo se usan headline, price_label, el título del cierre y la publicación. No inventes nada sobre cómo se ve.)';

export async function startService({ sellerText, audioPath, workDir, log = () => {}, onNote, d = { ask: askJSON, transcribe }, negocio = null }) {
  await mkdir(workDir, { recursive: true });
  const state = { imagePath: null, sellerText, workDir, trace: [], bitacora: [], onNote, cutout: null, cutout_check: { ok: true, sin_foto: true }, ...(negocio ? { negocio } : {}) };
  if (audioPath) {
    log('Escuchando tu audio…');
    const t = await d.transcribe(audioPath);
    state.sellerText = sellerText = t.text;
    state.trace.push({ label: 'oído', ms: t.ms, model: t.model, usage: t.usage, cost_usd: llmCost(t) });
    nota(state, 'oido', `Transcribí el audio: «${t.text.slice(0, 140)}${t.text.length > 140 ? '…' : ''}»`, 'El vendedor habla; no tiene que escribir ni saber pedirle cosas a una IA.', { ms: t.ms });
  }
  log('Leyendo lo que ofreces…');
  const a = await d.ask({ label: 'analista (sin foto)', system: SERVICE_SYSTEM, schema: SERVICE_SCHEMA, prompt: `Lo que dijo (texto o voz transcrita):\n"""${dichoConNegocio(sellerText, negocio)}"""\n\nDevuelve el JSON.` });
  state.analysis = { ...a.data, items_count_visible: 0, visible_details: [NO_PHOTO_NOTE], unstated_specifics: [], photo_quality: { score: 0, usable: false, issues: ['sin foto'], retake_tip: '' }, detail_regions: [], sin_foto: true };
  state.trace.push({ ...a.meta, label: 'analista', cost_usd: llmCost(a.meta) });
  nota(state, 'analista', `Sin foto: leí el encargo (${a.data.item_name_guess}). El vendedor dijo ${a.data.seller_facts.length} hechos${a.data.seller_wishes?.length ? ` y pidió: ${a.data.seller_wishes.join('; ')}` : ''}.`,
    'Solo lo que el vendedor dijo cuenta como dato; como no hay foto, nada se supone por lo que «se ve».', { ms: a.meta.ms });
  notaNegocio(state);
  await writeFile(path.join(workDir, 'analysis.json'), JSON.stringify(state, null, 2));
  return state;
}

// ---------- Guionista ----------
const SCRIPT_SCHEMA = {
  type: 'object',
  properties: {
    guion: { type: 'string', description: `Lo que dice el personaje, en español de México. Máximo ${MAX_WORDS} palabras.` },
    personaje: { type: 'string', description: 'In ENGLISH, one or two sentences for an image model: gender, approximate age, hair, everyday clothes, expression. A fictional ordinary adult Mexican/Latino person.' },
    lugar: { type: 'string', description: 'In ENGLISH: the place where the selfie video is recorded, without the product in view and without signs or text.' },
    decisiones: { type: 'array', items: { type: 'string' }, description: '2 a 4 frases cortas para el vendedor, sin jerga ni inglés.' },
    sin_persona: { type: 'boolean' },
    cambiar_personaje: { type: 'boolean' },
    personaje_es_vendedor: { type: 'boolean' },
    cita_vendedor: { type: 'string', description: 'Palabras EXACTAS del vendedor donde pide que el personaje hable como si fuera él; "" si no lo pidió.' },
  },
  required: ['guion', 'personaje', 'lugar', 'decisiones', 'sin_persona', 'cambiar_personaje', 'personaje_es_vendedor', 'cita_vendedor'],
  additionalProperties: false,
};
const SCRIPT_SYSTEM = `Eres el guionista de «Ponlo en venta». Escribes lo que dice a cámara un PERSONAJE FICTICIO (creado con IA) que presenta el anuncio de un vendedor, en un video vertical de 8 segundos estilo UGC (alguien grabándose con su teléfono), y describes a ese personaje.

GUION (campo guion):
- Español de México, hablado, natural, como alguien que se lo cuenta a un conocido. MÁXIMO ${MAX_WORDS} palabras en total: tienen que caber en 8 segundos dichas sin prisa. Frases cortas.
- Primera frase = gancho: que quien lo oye sepa de inmediato qué es o qué problema resuelve («Mira esta licuadora Philips.», «¿Problemas con tu contrato de renta?»).
- Si el vendedor dio precio, dilo. Las cifras van con dígitos y la palabra «pesos» («600 pesos»), sin el signo $.
- Cierra con una llamada a la acción corta.
- Solo lo que se dice en voz alta: sin emojis, hashtags, acotaciones ni comillas.

DATOS (un revisor automático rechaza el guion si rompes esto):
- SOLO hechos confirmados por el vendedor. Ninguna cifra que no esté en HECHOS CONFIRMADOS. Con dos precios para lo mismo se dice el primero y el segundo no se insinúa.
- Estado, calidad, marca, modelo y especificaciones: solo si el vendedor lo dijo, sin subirle («casi no la usé» no es «como nueva»).
- Envíos, entrega, zona, formas de pago, garantía, «acepto ofertas», disponibilidad: solo si el vendedor lo dijo con sus palabras.
- Lo que solo se ve en la foto no es un hecho.

HONESTIDAD DEL PERSONAJE (regla dura; se revisa palabra por palabra):
- El personaje PRESENTA. No es el vendedor, ni quien hizo el producto, ni quien da el servicio, ni un cliente. Habla del artículo o del negocio en tercera persona.
- Prohibido hablar en primera persona: «yo la hice», «los hago», «la compré», «me encantó», «vendo», «ofrezco», «soy abogada», «mi negocio», «nuestros», «tenemos», «te lo recomiendo».
- La llamada a la acción no lo hace pasar por el vendedor: «Manda mensaje y pregunta por ella», «Escribe y pide informes», «Pide los tuyos por mensaje». NUNCA «mándame», «escríbeme», «llámame», «contáctanos».
- ÚNICA excepción: que el vendedor haya pedido de forma explícita que el personaje hable como si fuera él («que diga que yo los hago», «que hable como si fuera yo»). Entonces personaje_es_vendedor = true y cita_vendedor = sus palabras exactas. Si no lo pidió: false y "".

NEGOCIO:
- Si en HECHOS CONFIRMADOS viene «Nombre del negocio», dilo UNA vez, tal cual y de forma natural, para que se sepa quién vende: «En Velas Luna hay velas de soya…», «Clases de inglés con Miss Karla.», «Pide la tuya a Velas Luna por mensaje.».
- Nombrar el negocio no es hablar por él: el personaje lo presenta en tercera persona. Sigue prohibido «tenemos», «nuestro», «soy la dueña», «mi negocio».
- Si no viene nombre de negocio, no inventes ninguno.

PERSONAJE (campos personaje y lugar, en INGLÉS, para un modelo de imagen):
- Una persona adulta (entre 25 y 60 años), mexicana/latina creíble, común y corriente (no modelo), que encaje con lo que se vende y con quien lo compraría. Describe género, edad aproximada, cabello, ropa de diario y expresión.
- Manos vacías: NO sostiene, muestra ni tiene cerca el artículo. Sin uniforme ni ropa que la haga pasar por quien da el servicio (nada de bata, toga, overol, mandil de cocina): es alguien que lo presenta.
- lugar: dónde se graba (sala, cocina, patio, calle de colonia…), creíble para ese anuncio, SIN el artículo a la vista y sin letreros ni texto.
- Si el vendedor pidió algo sobre la persona (mujer, joven, señora, formal), respétalo.

OTROS CAMPOS:
- sin_persona = true solo si el vendedor pidió de forma explícita que NO salga ninguna persona o que el video sea solo del producto.
- cambiar_personaje = true solo si, en los CAMBIOS que pidió después de ver el video, pide otra persona o cambiarle algo a la persona o al lugar.
- decisiones: 2 a 4 frases cortas para el vendedor, como por WhatsApp, sin jerga ni palabras en inglés: quién presenta y por qué, qué dice y por qué. Di que la persona es un personaje creado con IA que presenta el anuncio y no se hace pasar por él.`;

async function askScript({ state, facts, prev, note, ask }) {
  const a = state.analysis, sinFoto = !state.imagePath;
  const visto = sinFoto ? '' : `\n\nLO QUE SE VE EN LA FOTO (no son datos de venta; sirve para elegir al personaje y el lugar):\n- ${a.item_name_guess}\n${(a.visible_details || []).map((f) => '- ' + f).join('\n')}`;
  return ask({
    label: 'guion', system: SCRIPT_SYSTEM, schema: SCRIPT_SCHEMA,
    prompt: `TIPO DE ANUNCIO: ${sinFoto ? 'servicio o negocio, SIN foto (solo se ve al personaje y un cierre con texto)' : 'artículo CON foto (la foto real del vendedor aparece en pantalla mientras el personaje habla)'}\n\nHECHOS CONFIRMADOS POR EL VENDEDOR (única fuente de datos):\n${facts.map((f) => '- ' + f).join('\n')}\n\nLO QUE DIJO EL VENDEDOR, CON SUS PALABRAS:\n"""${dichoConNegocio(state.sellerText, state.negocio)}"""\n\nLO QUE PIDIÓ SOBRE EL VIDEO:\n${(a.seller_wishes || []).map((f) => '- ' + f).join('\n') || '- (nada)'}${visto}${prev?.guion ? `\n\nGUION DEL VIDEO ANTERIOR (el vendedor ya lo vio y pidió los cambios de arriba):\n"""${prev.guion}"""\nPERSONAJE ANTERIOR: ${prev.personaje} LUGAR: ${prev.lugar}` : ''}${note ? `\n\n${note}` : ''}\n\nEscribe el guion y describe al personaje. Devuelve el JSON.`,
  });
}

// Guionista ⇄ verificadores. → { ok, guion, data, review } o { ok: false, motivo }. Con sin_persona devuelve { sinPersona: true }.
async function writeScript({ state, log, ask, prev }) {
  const { facts, bannedPrices } = factsWithChanges(state.analysis.seller_facts, state.changes || [], state.negocio);
  const names = nombresDe(state.negocio), dicho = dichoConNegocio(state.sellerText, state.negocio);
  const numOpts = { banned: secondPrices(state.sellerText), bannedPrices, sellerText: state.sellerText, names };
  const vetados = unstatedTerms(state.analysis, dicho);
  // Revisión de UN guion: cifras, marca/modelo no dichos, honestidad del personaje y largo (sin modelo) + afirmaciones y compromisos (revisor).
  const local = (guion, g) => {
    const cifras = checkFacts(scriptPlan(guion), facts, numOpts).map((x) => x.number);
    const datos = checkUnstated(scriptPlan(guion), vetados);
    const persona = sellerAskedFirstPerson(g, state.sellerText) ? [] : personaClaims(guion, names);
    const n = words(guion).length;
    return { cifras, datos, persona, largo: n > HARD_MAX_WORDS ? n : 0, palabras: n };
  };
  const review = async (guion, g, label) => {
    const r = { ...local(guion, g), afirmaciones: [], checked: false };
    if (process.env.PEV_CLAIMS !== 'off') {
      const c = await checkClaims({ planData: scriptPlan(guion), facts, sellerText: dicho, ask });
      state.trace.push({ ...c.meta, label, cost_usd: llmCost(c.meta) });
      r.afirmaciones = c.data.unsupported.map((x) => ({ phrase: x.phrase, field: 'scenes[0].title', kind: x.kind === 'dato' ? 'dato' : 'estado' }));
      r.checked = true;
    }
    return r;
  };
  const bad = (r) => r.cifras.length || r.datos.length || r.persona.length || r.largo || r.afirmaciones.length;
  const lista = (r) => [
    r.cifras.length ? `cifras que el vendedor no dio (${r.cifras.join(', ')})` : '',
    r.afirmaciones.length ? `afirmaciones o compromisos que el vendedor no dijo (${r.afirmaciones.map((x) => `«${x.phrase}»`).join(', ')})` : '',
    r.datos.length ? `marca, modelo o especificación que el vendedor no dijo (${r.datos.map((x) => `«${x.phrase}»`).join(', ')})` : '',
    r.persona.length ? `el personaje hablaba como si fuera el vendedor, quien lo hizo o un cliente (${r.persona.map((x) => `«${x}»`).join(', ')})` : '',
    r.largo ? `era demasiado largo para 8 segundos (${r.largo} palabras; máximo ${MAX_WORDS})` : '',
  ].filter(Boolean).join('; ');

  try {
    log('Escribiendo lo que va a decir…');
    let s = await askScript({ state, facts, prev, ask });
    state.trace.push({ ...s.meta, label: 'guionista', cost_usd: llmCost(s.meta) });
    if (s.data.sin_persona) return { sinPersona: true, data: s.data };
    let guion = s.data.guion.replace(/["“”«»]/g, '').replace(/\s+/g, ' ').trim();
    let r = await review(guion, s.data, 'verificador del guion');
    const first = r;
    let fixed = [];
    if (bad(r)) {
      nota(state, 'hechos', `Rechacé el guion: ${lista(r)}. Se lo regresé al guionista.`, 'Lo que se DICE en el video pasa por la misma revisión que lo que se escribe: ni datos inventados ni un personaje que se haga pasar por el vendedor.', { ok: false, ver: { veredicto: 'rechazado', revisa: 'guionista' } });
      const s2 = await askScript({ state, facts, prev, ask, note: `NOTA INTERNA: un revisor rechazó tu guion anterior («${guion}») por esto: ${lista(r)}. Escribe otro que no repita NINGUNO de esos problemas ni nada parecido.` });
      state.trace.push({ ...s2.meta, label: 'guionista (2.º intento)', cost_usd: llmCost(s2.meta) });
      s = { ...s2, data: { ...s2.data, sin_persona: false } };
      guion = s.data.guion.replace(/["“”«»]/g, '').replace(/\s+/g, ' ').trim();
      r = await review(guion, s.data, 'verificador del guion (2.º intento)');
      if (bad(r)) {
        // Insistió: lo que se pueda quitar sin modelo se quita; las cifras inventadas o un guion que ya no dice nada no tienen arreglo.
        const before = guion;
        if (r.afirmaciones.length || r.datos.length) {
          const st = stripClaims(scriptPlan(guion), [...r.afirmaciones, ...r.datos.map((x) => ({ ...x, kind: 'dato' }))]);
          guion = st.plan.scenes[0]?.title || '';
          if (st.left.length) return { ok: false, motivo: `el guion insistía en afirmar algo que el vendedor no dijo (${st.left.map((x) => `«${x}»`).join(', ')})` };
        }
        if (r.persona.length) guion = cutSentences(guion, r.persona);
        for (const v of vetados) guion = cutTerm(guion, v.value);
        if (r.largo) guion = words(guion).length > HARD_MAX_WORDS ? guion.split(/(?<=[.!?…])\s+/).reduce((acc, sen) => (words(acc + ' ' + sen).length <= MAX_WORDS ? (acc + ' ' + sen).trim() : acc), '') : guion;
        guion = guion.replace(/\s+/g, ' ').trim();
        const l2 = local(guion, s.data);
        if (l2.cifras.length || l2.datos.length || l2.persona.length || l2.largo || l2.palabras < 6) return { ok: false, motivo: `el guion no pasó la revisión ni después de corregirlo (${lista({ ...l2, afirmaciones: [] }) || 'quedó demasiado corto'})` };
        fixed = [before, guion];
        r = { ...l2, afirmaciones: [], checked: r.checked };
      }
    }
    nota(state, 'guionista', `Guion (${words(guion).length} palabras): «${guion}»`, (s.data.decisiones || []).join(' '), { ms: s.meta.ms, ver: { guion } });
    nota(state, 'hechos', !bad(first) ? 'El guion solo dice cifras y datos que el vendedor dio, no promete envíos, entrega ni garantía que no dijo, y el personaje no se hace pasar por el vendedor.'
      : fixed.length ? `El guionista insistió; quité yo mismo lo que no tenía respaldo. Quedó: «${guion}».` : `Después de 1 corrección, el guion ya pasa (antes: ${lista(first)}).`,
      sellerAskedFirstPerson(s.data, state.sellerText) ? `El vendedor pidió que el personaje hable como él («${s.data.cita_vendedor}»): se permite la primera persona.` : 'Regla: lo que se dice en voz alta cumple lo mismo que los rótulos, y el personaje presenta, no afirma «yo lo hice» ni «yo lo compré».', { ok: true, ver: { veredicto: 'pasa', revisa: 'guionista' } });
    return { ok: true, guion, data: s.data, review: { ok: true, first, final: r, fixed, primera_persona_pedida: sellerAskedFirstPerson(s.data, state.sellerText) } };
  } catch (e) {
    if (isAbort(e)) throw e;
    nota(state, 'guionista', 'No pude dejar un guion revisado.', `Motivo: ${String(e.message).slice(0, 160)}`, { ok: false });
    return { ok: false, motivo: 'no se pudo escribir o revisar el guion', error: String(e.message).slice(0, 200) };
  }
}

// ---------- Casting ----------
// El molde: encuadre, luz y pose fijos (con aire arriba para la tarjeta de la foto). Cambian la persona y el lugar.
export const castPrompt = (persona, lugar) => `Photorealistic vertical 9:16 still frame from a casual selfie video recorded with a phone front camera held at arm's length (UGC style, not a studio portrait). ${String(persona).trim()} Both hands are empty: the person is not holding, showing or touching any object, and there is no product anywhere in the frame. ONE single continuous photograph that fills the whole frame: no split screen, no panels, no bands, no collage, no duplicated or ghosted person. Framing: the phone is held a little low and far, so it is a chest-up shot with a lot of headroom: the top of the hair is at about 38% of the frame height from the top and the eyes at about half the frame height; above the head there is simply more of the same room (the same wall and ceiling, continuous with the rest of the picture). Eyes looking straight at the lens, relaxed natural expression. Soft natural daylight. Background: ${String(lugar).trim()}, softly out of focus, with no signs, posters or readable text. Real skin texture, no retouching, everyday look. No text, no captions, no logos, no watermark, no phone camera interface, no buttons, no borders. This is a fictional adult person.`;

async function castImage({ prompt, outPath, reference }) {
  const t0 = Date.now();
  checkAbort();
  const parts = [...(reference ? [{ inlineData: { mimeType: 'image/jpeg', data: (await readFile(reference)).toString('base64') } }] : []), { text: prompt }];
  const r = await vfetch(publisherURL(STUDIO_MODEL, 'generateContent', 'global'), { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '9:16' } } });
  const part = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
  if (!part) throw new Error('el modelo de imagen no devolvió imagen: ' + JSON.stringify(r).slice(0, 200));
  const { default: sharp } = await import('sharp');
  await sharp(Buffer.from(part.inlineData.data, 'base64')).resize(1080, 1920, { fit: 'cover' }).png({ compressionLevel: 4 }).toFile(outPath);
  return { path: outPath, model: STUDIO_MODEL, ms: Date.now() - t0, cost_usd: imageCost(STUDIO_MODEL) };
}
const CAST_CHECK = {
  type: 'object',
  properties: {
    adulto: { type: 'boolean', description: 'La persona se ve claramente adulta (no menor de edad)' },
    una_persona: { type: 'boolean', description: 'Hay exactamente una persona' },
    objeto_en_manos: { type: 'boolean', description: 'Sostiene, muestra o toca algún objeto (un teléfono fuera de cuadro no cuenta)' },
    texto_o_interfaz: { type: 'boolean', description: 'Hay texto legible, letreros, subtítulos, logos, marca de agua o botones/interfaz de cámara' },
    franjas_o_collage: { type: 'boolean', description: 'La imagen NO es una sola foto continua: está partida en franjas o paneles, tiene una banda desenfocada o lisa con un corte recto, o la persona aparece duplicada o como silueta fantasma' },
    cabeza_arriba: { type: 'number', description: 'Posición vertical del punto más alto del cabello, de 0 (borde superior) a 1 (borde inferior)' },
    nota: { type: 'string' },
  },
  required: ['adulto', 'una_persona', 'objeto_en_manos', 'texto_o_interfaz', 'franjas_o_collage', 'cabeza_arriba', 'nota'],
  additionalProperties: false,
};
// Copia reducida para los revisores: mandar el PNG completo hacía lenta cada revisión.
async function small(imagePath) {
  const out = imagePath.replace(/\.png$/, '_rev.jpg');
  const { default: sharp } = await import('sharp');
  await sharp(imagePath).resize(540, 960, { fit: 'inside' }).jpeg({ quality: 85 }).toFile(out);
  return out;
}
async function reviewCast({ imagePath, ask, held = false }) {
  imagePath = await small(imagePath);
  const c = await ask({ label: 'revisión del personaje', system: 'Revisas la imagen de un personaje ficticio para un anuncio. Contesta solo lo que se ve, sin suponer.', schema: CAST_CHECK, images: [imagePath], prompt: 'Revisa la imagen completa, de borde a borde (también la parte de arriba), y devuelve el JSON.' });
  const x = c.data, problems = [];
  if (!x.adulto) problems.push('no se ve claramente adulta');
  if (!x.una_persona) problems.push('no hay exactamente una persona');
  if (x.objeto_en_manos && !held) problems.push('sostiene o muestra un objeto');
  if (x.texto_o_interfaz) problems.push('trae texto, letreros o interfaz de cámara');
  if (x.franjas_o_collage) problems.push('no es una sola foto continua (franjas, paneles o persona duplicada)');
  return { ok: !problems.length, problems, faceTop: Math.max(0, Math.min(1, +x.cabeza_arriba || 0)), meta: c.meta };
}
async function casting({ state, g, prev, d, log }) {
  const dir = state.workDir, img = path.join(dir, 'personaje.png');
  if (prev?.image && !g.data.cambiar_personaje && (await exists(img))) {
    nota(state, 'casting', 'Reusé el mismo personaje del video anterior.', 'El vendedor pidió un cambio, no otra persona: la cara de su anuncio no cambia de una versión a otra y la imagen no se vuelve a cobrar.', { ver: { imagen: 'personaje.png' } });
    state.trace.push({ label: 'casting', ms: 0, method: 'personaje reusado', cost_usd: 0 });
    return { ok: true, image: img, personaje: prev.personaje, lugar: prev.lugar, faceTop: prev.faceTop ?? 0.3, reused: true };
  }
  for (let attempt = 1; attempt <= 2; attempt++) {
    checkAbort();
    log(attempt === 1 ? 'Creando al personaje que lo presenta…' : 'Repitiendo al personaje…');
    try {
      const im = await d.image({ prompt: castPrompt(g.data.personaje, g.data.lugar) + (attempt > 1 ? ' IMPORTANT: a previous attempt was rejected. Empty hands, exactly one adult person, absolutely no text, signs or interface elements.' : ''), outPath: img });
      state.trace.push({ label: `casting${attempt > 1 ? ' (2.º intento)' : ''}`, ms: im.ms, model: im.model, cost_usd: im.cost_usd ?? imageCost(STUDIO_MODEL) });
      const c = await reviewCast({ imagePath: img, ask: d.ask });
      state.trace.push({ ...c.meta, label: 'revisión del personaje', cost_usd: llmCost(c.meta) });
      nota(state, 'casting', c.ok ? `Creé al personaje (ficticio): ${g.data.personaje} Lugar: ${g.data.lugar}. Revisado: una sola foto continua, una sola persona adulta, manos vacías, sin texto ni botones de cámara.` : `La imagen del personaje no sirve (${c.problems.join('; ')})${attempt === 1 ? ': la repito.' : '.'}`,
        'Primero se fija la imagen del personaje y luego se anima: así la cara no cambia a medio video. No sostiene el artículo porque un modelo que lo dibuja en su mano lo deforma.', { ok: c.ok, ms: im.ms, ...(c.ok ? { ver: { imagen: 'personaje.png' } } : {}) });
      if (c.ok) return { ok: true, image: img, personaje: g.data.personaje, lugar: g.data.lugar, faceTop: c.faceTop };
    } catch (e) {
      if (isAbort(e)) throw e;
      state.trace.push({ label: `casting${attempt > 1 ? ' (2.º intento)' : ''}`, ms: 0, method: 'falló', cost_usd: 0 });
      nota(state, 'casting', `No pude crear la imagen del personaje (intento ${attempt}).`, `Motivo: ${String(e.message).slice(0, 140)}`, { ok: false });
    }
  }
  return { ok: false, motivo: 'no se pudo crear una imagen del personaje que pasara la revisión' };
}

// ---------- Actuación + revisor del clip ----------
// Sonido del clip: SOLO la voz. En un video real salió música/ruido de fondo además de la voz; se pide de forma explícita en el
// prompt y en el negativo (Veo en Vertex admite `negativePrompt`). La música se sugiere al vendedor, no se añade (AGENTS.md).
export const SOLO_VOZ = 'Audio: only the voice of the person speaking, recorded clean and close with the phone microphone in a quiet room. No background music, no soundtrack, no jingle, no singing, no sound effects, no ambient noise, no crowd or street sounds, no other voices: quiet room tone only.';
export const AUDIO_NEGATIVE = 'background music, soundtrack, score, jingle, singing, humming, sound effects, ambient noise, street noise, crowd noise, applause, laughter, other voices, echo, reverb';
export const clipPrompt = (guion) => `The person in the image keeps exactly the same face, hair, clothes and background during the whole shot. Handheld selfie video with small natural head movements; the framing does not change and there are no cuts. The person is a native Spanish speaker born and raised in Mexico. They look at the camera and say, with an authentic native accent from central Mexico (clear Spanish vowels, rolled r, never an English or foreign accent), in a warm, natural, conversational tone: "${guion}" Then keeps smiling at the camera. The hands stay empty: the person does not hold, pick up or show any object. No on-screen text, no subtitles, no captions. ${SOLO_VOZ}`;
export const CLIP_NEGATIVE = `${AUDIO_NEGATIVE}, American accent, English accent, foreign accent, robotic voice, subtitles, captions, on-screen text, letters, logo, watermark, different person, extra people, holding an object, product in hands, cuts, transitions`;
const CLIP_CHECK = {
  type: 'object',
  properties: {
    misma_persona: { type: 'boolean', description: 'En los cuadros del video es la misma persona de la imagen de referencia (misma cara, cabello y ropa)' },
    texto_en_pantalla: { type: 'boolean', description: 'En algún cuadro hay subtítulos, letras, logos o marca de agua' },
    objeto_en_manos: { type: 'boolean', description: 'En algún cuadro la persona sostiene, levanta o muestra un objeto' },
    otra_persona: { type: 'boolean', description: 'Aparece alguien más' },
    nota: { type: 'string' },
  },
  required: ['misma_persona', 'texto_en_pantalla', 'objeto_en_manos', 'otra_persona', 'nota'],
  additionalProperties: false,
};
const ffmpeg = (args) => runProc(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { name: 'ffmpeg' });

// `held`: el personaje SOSTIENE el artículo (Camino A). Entonces el objeto en las manos es lo esperado, y lo que se revisa es que
// sea EL MISMO artículo de la foto del vendedor, en 3 momentos del clip, con el verificador de fidelidad (medición + juez).
async function reviewClip({ state, clipPath, guion, refImage, held = false, allowFirstPerson, d, n, tag = 'clip' }) {
  const dir = path.join(state.workDir, 'ugc');
  const t0 = Date.now();
  const audio = path.join(dir, `voz_${tag}_${n}.m4a`);
  const times = held ? [1.2, 4.2, 7.3] : [1.0, 4.0, 7.2];
  const frames = times.map((at) => path.join(dir, `${tag}_${n}_${at.toFixed(1)}s.jpg`));
  await ffmpeg(['-i', clipPath, '-vn', '-c:a', 'aac', '-b:a', '96k', audio]);
  await Promise.all(times.map((at, i) => ffmpeg(['-ss', String(at), '-i', clipPath, '-frames:v', '1', '-vf', 'scale=540:-2', '-q:v', '3', frames[i]])));
  const sys = held
    ? 'Revisas un clip de un personaje ficticio que habla a cámara SOSTENIENDO un producto. ' + (refImage ? 'La primera imagen es la referencia (primer cuadro aprobado); las demás son cuadros del clip.' : 'Las imágenes son cuadros del clip, en orden.') + ' Contesta solo lo que se ve. Para objeto_en_manos responde true si sostiene algo DISTINTO o ADICIONAL al producto que presenta (otro objeto, una segunda unidad, una caja, un regalo).'
    : 'Revisas un clip de un personaje ficticio hablando a cámara. La primera imagen es la referencia del personaje; las demás son cuadros del clip. Contesta solo lo que se ve.';
  let [t, v, fid] = await Promise.all([
    d.transcribe(audio),
    d.ask({ label: 'revisión del clip', system: sys, schema: held ? HELD_CHECK : CLIP_CHECK, images: [...(refImage ? [await small(refImage)] : []), ...frames], prompt: 'Revisa los cuadros y devuelve el JSON.' }),
    held ? itemFidelity({ state, clipPath, times, d, name: `${tag}_${n}` }) : null,
  ]);
  state.trace.push({ label: 'revisor del clip: transcripción', ms: t.ms, model: t.model, usage: t.usage, cost_usd: llmCost(t) }, { ...v.meta, label: 'revisor del clip: cuadros', cost_usd: llmCost(v.meta) });
  const names = nombresDe(state.negocio);
  let cmp = compareSpoken(guion, t.text, { names });
  // El transcriptor a veces contesta que «no hay audio» aunque sí lo hay (visto el 11-dic): antes de tirar un clip pagado, se oye otra vez.
  if (cmp.overlap < 0.3) {
    const t2 = await d.transcribe(audio);
    state.trace.push({ label: 'revisor del clip: transcripción (2.ª escucha)', ms: t2.ms, model: t2.model, usage: t2.usage, cost_usd: llmCost(t2) });
    const c2 = compareSpoken(guion, t2.text, { names });
    if (c2.overlap > cmp.overlap) { t = t2; cmp = c2; }
  }
  // Lo dicho contra los HECHOS del vendedor (no solo contra el guion): lo que el modelo de video haya añadido por su cuenta.
  const { facts, bannedPrices } = factsWithChanges(state.analysis?.seller_facts || [], state.changes || [], state.negocio);
  const dicho = dichoConNegocio(state.sellerText, state.negocio);
  const extra = spokenUnsaid({ guion, heard: t.text, facts, sellerText: dicho, names, allowFirstPerson, vetados: unstatedTerms(state.analysis, dicho),
    numOpts: { banned: secondPrices(state.sellerText), bannedPrices, sellerText: state.sellerText, names } });
  const persona = extra.persona;
  const problems = [];
  if (extra.cifras.length) problems.push(`se oye una cifra que el vendedor no dio (${extra.cifras.join(', ')})`);
  if (extra.compromisos.length) problems.push(`se oye un compromiso que el vendedor no dijo (${extra.compromisos.map((c) => `${c.tipo}: «${c.frase}»`).join(', ')})`);
  if (extra.datos.length) problems.push(`se oye una marca, modelo o especificación que el vendedor no dijo (${extra.datos.map((x) => `«${x}»`).join(', ')})`);
  if (!cmp.numbersOk) problems.push(`las cifras dichas (${cmp.heard_numbers.join(', ') || 'ninguna'}) no son las del guion (${cmp.script_numbers.join(', ') || 'ninguna'})`);
  if (cmp.stutter?.length) problems.push(`el personaje se trabó o deformó una palabra (${cmp.stutter.join(', ')})`);
  if (cmp.overlap < 0.6) problems.push(`lo que se oye no es el guion (coincide ${Math.round(cmp.overlap * 100)} % de las palabras)`);
  if (persona.length) problems.push(`se oye una frase en primera persona que no estaba en el guion (${persona.join(', ')})`);
  if (v.data.misma_persona === false) problems.push('la persona cambió a medio clip');
  if (v.data.texto_en_pantalla) problems.push('el clip trae texto o subtítulos que nadie revisó');
  if (v.data.objeto_en_manos) problems.push(held ? 'aparece otro objeto además del artículo' : 'el personaje sostiene o muestra un objeto');
  if (v.data.otra_persona) problems.push('aparece otra persona');
  if (held) {
    if (v.data.articulo_duplicado) problems.push('aparece una segunda unidad del artículo');
    if (v.data.articulo_en_uso) problems.push('el artículo aparece encendido, abierto o en uso, y en la foto no lo está');
    if (v.data.utileria_que_implica_hechos) problems.push('aparece utilería que nadie dijo (cajas, moños, regalos, paquetes, etiquetas)');
    if (!fid.ok) problems.push(`el artículo que sostiene NO es el de la foto (${fid.resumen})`);
  }
  const ok = !problems.length;
  // En llano y primero (la pantalla de espera enseña el principio de la nota): qué dijo el personaje que el vendedor no dijo.
  const llano = !extra.ok ? `El personaje dijo algo que tú no dijiste: ${extra.citas.slice(0, 2).map((c) => `“${c}”`).join(' y ')}; descartamos esa toma. `
    : cmp.stutter?.length ? `El personaje se trabó al decir ${cmp.stutter.slice(0, 2).map((w) => `“${w}”`).join(' y ')}; descartamos esa toma. ` : '';
  nota(state, 'escucha', `${llano}Transcribí el clip: «${t.text.slice(0, 200)}». Cifras del guion: ${cmp.script_numbers.join(', ') || 'ninguna'}; cifras dichas: ${cmp.heard_numbers.join(', ') || 'ninguna'}; coincide ${Math.round(cmp.overlap * 100)} % del texto. Cuadros: ${v.data.misma_persona === false ? 'OTRA persona' : 'misma persona'}, ${v.data.texto_en_pantalla ? 'CON texto' : 'sin texto'}${held ? '' : `, ${v.data.objeto_en_manos ? 'CON un objeto en las manos' : 'manos vacías'}`}. ${ok ? 'El clip se usa.' : 'El clip NO se usa: ' + problems.join('; ') + '.'}`,
    'Un modelo de video puede decir otro precio, escribir letras o inventar objetos. Por eso lo dicho se transcribe y se compara con el guion ya revisado y con lo que el vendedor dijo (cifras, envíos, entrega, garantía, pagos, ofertas, primera persona), y los cuadros se miran uno por uno.', { ok, ms: Date.now() - t0, ver: { veredicto: ok ? 'pasa' : 'rechazado', revisa: 'actor' } });
  if (held) nota(state, 'fidelidad', `Artículo en manos del personaje contra la foto ORIGINAL, en ${fid.frames.length} momentos del clip: ${fid.frames.map((f) => `${f.at} s → ${f.resumen}`).join(' | ')}. ${fid.ok ? 'Es el mismo artículo: pasa.' : 'NO pasa: este clip no se usa.'}`,
    'Aquí un modelo SÍ redibujó el artículo, así que solo se usa si la medición (proporción ±8 %) y el juez de detalles confirman, contra la foto del vendedor, que es el mismo. Si no, se usa el camino donde el artículo es la foto tal cual.', { ok: fid.ok, ms: fid.ms, ver: { veredicto: fid.ok ? 'pasa' : 'rechazado', revisa: 'actor', ...(fid.malo ? { comparacion: `ugc/${tag}_${n}_fid_${fid.malo}s_lado_a_lado.jpg` } : {}) } });
  return { ok, problems, heard: t.text, compare: cmp, unsaid: extra, visual: v.data, fidelity: fid };
}
const HELD_CHECK = {
  type: 'object',
  properties: {
    ...CLIP_CHECK.properties,
    misma_persona: { type: 'boolean', description: 'En todos los cuadros es la misma persona (misma cara, cabello y ropa)' },
    objeto_en_manos: { type: 'boolean', description: 'En algún cuadro sostiene o aparece junto a ella algo DISTINTO o ADICIONAL al producto que presenta' },
    articulo_duplicado: { type: 'boolean', description: 'En algún cuadro aparece más de una unidad del producto que presenta' },
    articulo_en_uso: { type: 'boolean', description: 'En algún cuadro el producto aparece encendido (una vela con flama, un aparato prendido), abierto, servido o en uso' },
    utileria_que_implica_hechos: { type: 'boolean', description: 'En algún cuadro aparecen cajas de regalo o de envío, moños, paquetes, etiquetas, sobres o adornos que acompañan al producto' },
  },
  required: [...CLIP_CHECK.required, 'articulo_duplicado', 'articulo_en_uso', 'utileria_que_implica_hechos'],
  additionalProperties: false,
};
// Fidelidad del artículo sostenido: checkSameItem (medición + juez) en cada momento, contra la foto original.
async function itemFidelity({ state, clipPath, times, d, name }) {
  const dir = path.join(state.workDir, 'ugc'), t0 = Date.now();
  const frames = await Promise.all(times.map(async (at) => {
    const f = path.join(dir, `${name}_fid_${at.toFixed(1)}s.jpg`);
    await ffmpeg(['-ss', String(at), '-i', clipPath, '-frames:v', '1', '-q:v', '2', f]);
    try {
      const c = await d.sameItem({ originalPath: state.imagePath, candidatePath: f, workDir: dir, name: `${name}_fid_${at.toFixed(1)}s`, originalCutout: state.cutout || undefined, effort: 'low' });
      return { at, ok: c.ok, resumen: sameItemSummary(c), numeric: c.numeric, visual: c.visual, cost_usd: c.cost_usd || 0 };
    } catch (e) { if (isAbort(e)) throw e; return { at, ok: false, resumen: 'no pude comparar: ' + String(e.message).slice(0, 100), cost_usd: 0 }; }
  }));
  const cost = +frames.reduce((a, f) => a + f.cost_usd, 0).toFixed(4);
  state.trace.push({ label: 'fidelidad: artículo en el clip', ms: Date.now() - t0, method: `${frames.length} cuadros: proporción + silueta + juez de detalles`, cost_usd: cost });
  const bad = frames.find((f) => !f.ok);
  return { ok: !bad, frames, resumen: bad ? `segundo ${bad.at}: ${bad.resumen}` : 'sin cambios', ms: Date.now() - t0, ...(bad ? { malo: bad.at.toFixed(1) } : {}) };
}

// Graba hasta `max` clips con voz y revisa cada uno. `shot`: { imagePath?, references?, prompt, negative, refImage?, held, tag, que }.
async function acting({ state, guion, shot, allowFirstPerson, d, log, max = 2, tier = CLIP_TIER }) {
  const dir = path.join(state.workDir, 'ugc');
  await mkdir(dir, { recursive: true });
  const cost = veoCost({ tier, seconds: CLIP_SECONDS, audio: true });
  const tries = [];
  for (let n = 1; n <= max; n++) {
    checkAbort();
    const clipPath = path.join(dir, `${shot.tag}_${n}.mp4`);
    log(n === 1 ? 'Grabando al personaje (esto es lo que más tarda)…' : 'Repitiendo la grabación…');
    const label = `actuación${shot.held ? ' (sostiene el artículo)' : ''}${n > 1 ? ' (2.º intento)' : ''}`;
    let v;
    try {
      v = await d.animate({ tier, seconds: CLIP_SECONDS, imagePath: shot.imagePath, references: shot.references, outPath: clipPath, audio: true, people: true, loc: VEO_LOC, prompt: shot.prompt(guion, n), negative: shot.negative });
    } catch (e) {
      state.trace.push({ label, ms: 0, method: 'falló', cost_usd: e.cobro === 'posible' ? cost : 0, ...(e.cobro === 'posible' ? { cobro: 'posible', operation: e.operation } : {}) });
      if (isAbort(e)) throw e;
      nota(state, 'actor', 'El modelo de video no entregó el clip del personaje.', `Motivo: ${String(e.message).slice(0, 160)}`, { ok: false });
      return { ok: false, motivo: 'el modelo de video no entregó el clip del personaje (error o filtro de contenido)', tries, clips: n - 1 };
    }
    state.trace.push({ label, ms: v.ms, model: v.model, method: `Veo 3.1 ${tier}, ${CLIP_SECONDS} s, con voz${shot.references ? ', foto del artículo como referencia' : ''}`, cost_usd: cost });
    nota(state, 'actor', `${shot.que} (${CLIP_SECONDS} s con voz${n > 1 ? ', segundo intento, con instrucciones más estrictas' : ''}).`, shot.porque, { ms: v.ms });
    log('Escuchando lo que dijo para comprobarlo…');
    let c;
    try { c = await reviewClip({ state, clipPath, guion, refImage: shot.refImage, held: shot.held, allowFirstPerson, d, n, tag: shot.tag }); }
    catch (e) { if (isAbort(e)) throw e; nota(state, 'escucha', 'No pude revisar el clip: sin esa revisión no se usa.', `Motivo: ${String(e.message).slice(0, 160)}`, { ok: false }); return { ok: false, motivo: 'no se pudo revisar el clip del personaje', tries, clips: n }; }
    tries.push({ n, ok: c.ok, heard: c.heard, compare: c.compare, unsaid: c.unsaid, visual: c.visual, problems: c.problems, fidelity: c.fidelity });
    if (c.ok) return { ok: true, clipPath, heard: c.heard, compare: c.compare, visual: c.visual, fidelity: c.fidelity, tries, clips: n };
  }
  return { ok: false, motivo: `el clip del personaje no pasó la revisión en ${max} intento(s): ${tries.at(-1)?.problems.join('; ')}`, tries, clips: max };
}

// ---------- Camino A: el personaje SOSTIENE el artículo real (verificado) ----------
// La regla de fidelidad lo permite solo si el verificador confirma contra la foto original que es el mismo artículo.
//   'frame' (por defecto): 1) el modelo de imagen hace el PRIMER CUADRO (personaje sosteniendo ese artículo, con la foto como
//            referencia) y se verifica ANTES de gastar en video; 2) Veo anima ese cuadro con voz; 3) se verifica otra vez en 3 momentos.
//   'ref':   Veo recibe la foto como imagen de referencia («asset») y hace todo el clip; solo se puede verificar al final.
const ITEM_RULES = 'PRODUCT RULES: the product must be EXACTLY the one in the reference photo: same shape and proportions (not taller, wider, deeper, straighter or slimmer), same number of pieces, same colors and materials, and every decoration, marking, label and wear mark in the same place. Exactly ONE unit of the product: no duplicates, no second one anywhere. It stays in the same state as in the photo: NOT lit, NOT switched on, NOT opened, NOT served, NOT in use (unless it is so in the reference photo). Nothing is added to it. No props that go with it: no gift boxes, shipping boxes, ribbons, bows, wrapping, envelopes, labels, tags, price tags, flowers, fruit, food or themed decorations.';
export const holdFramePrompt = (persona, lugar, strict) => `Use the reference photo ONLY as the exact product. Create a photorealistic vertical 9:16 still frame from a casual phone video (UGC style). ${String(persona).trim()} Place: ${String(lugar).trim()}, softly out of focus, with no signs or readable text. The person holds the product from the reference photo with both hands at chest height, presenting it to the camera, and looks at the lens with a relaxed natural expression. VIEWPOINT: the camera sees the product from exactly the same angle as the reference photo. If the reference photo looks down at the product from above, the person holds it lower (around the waist or stomach), slightly tilted toward the lens, and the camera looks down at it from the same height, so the product shows the same faces, the same visible top and the same height-to-width proportion as in the reference photo. The product is completely visible and in sharp focus; the fingers only touch its base or its sides and do not cover its decorations. The product takes about 40% of the frame width. ${ITEM_RULES} No text, no captions, no logos, no watermark, no interface, no borders. One single continuous photograph. This is a fictional adult person.${strict ? ' IMPORTANT: a previous attempt was rejected because the product changed. Copy the product from the reference photo as if it were pasted in: every edge, proportion and decoration identical; only the hands, the person and the place are new.' : ''}`;
export const holdClipPrompt = (guion, strict) => `The person in the image keeps exactly the same face, hair, clothes and background during the whole shot. They keep holding the product with both hands in the same position, almost still; they do not rotate it, tilt it, open it, light it, switch it on, use it or put it down, and the hands never cover it. The product is a rigid object: it keeps exactly the shape, proportions, colors and decorations of the first frame from start to end. Nothing is added to the scene: no second product, no boxes, no ribbons, no props, no flame. Casual phone video, small natural head movements, no cuts, the framing does not change. The person is a native Spanish speaker born and raised in Mexico. They look at the camera and say, with an authentic native accent from central Mexico (clear Spanish vowels, rolled r, never an English or foreign accent), in a warm, natural, conversational tone: "${guion}" Then keeps smiling at the camera. No on-screen text, no subtitles, no captions. ${SOLO_VOZ}${strict ? ' IMPORTANT: the product must not change at all during the shot; if in doubt, keep the hands and the product completely still.' : ''}`;
export const holdRefPrompt = (persona, lugar, guion, strict) => `Casual vertical phone video (UGC style), one continuous shot, no cuts. ${String(persona).trim()} Place: ${String(lugar).trim()}, softly out of focus, no signs or readable text. The person holds with both hands, at chest height and almost still, the exact product shown in the reference image, fully visible and upright, and presents it to the camera without rotating it. ${ITEM_RULES} The person is a native Spanish speaker born and raised in Mexico. They look at the camera and say, with an authentic native accent from central Mexico (clear Spanish vowels, rolled r, never an English or foreign accent), in a warm, natural, conversational tone: "${guion}" Then keeps smiling at the camera. No on-screen text, no subtitles, no captions. ${SOLO_VOZ}${strict ? ' IMPORTANT: a previous attempt was rejected because the product changed: reproduce the product of the reference image exactly.' : ''}`;
export const HOLD_NEGATIVE = `${AUDIO_NEGATIVE}, subtitles, captions, on-screen text, letters, logo, watermark, different person, extra people, second product, duplicate product, lit candle, flame, product switched on, product opened, gift box, shipping box, ribbon, bow, wrapping, label, price tag, props, cuts, transitions, product morphing, product rotating`;

// Primer cuadro (modo 'frame'): hasta 2 intentos; cada uno se verifica contra la foto original antes de gastar en video.
async function holdFrame({ state, g, prev, d, log }) {
  const dir = path.join(state.workDir, 'ugc'), img = path.join(state.workDir, 'sosteniendo.png');
  await mkdir(dir, { recursive: true });
  if (prev?.held_image && !g.data.cambiar_personaje && (await exists(img))) {
    nota(state, 'casting', 'Reusé el mismo primer cuadro ya verificado (mismo personaje sosteniendo el artículo).', 'El vendedor pidió un cambio, no otra persona; la imagen ya había pasado la revisión de fidelidad y no se vuelve a cobrar.');
    state.trace.push({ label: 'casting (sostiene el artículo)', ms: 0, method: 'primer cuadro reusado', cost_usd: 0 });
    return { ok: true, image: img, reused: true, check: prev.held_check };
  }
  const ref = path.join(dir, 'referencia.jpg');
  const { default: sharp } = await import('sharp');
  await sharp(state.imagePath).rotate().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toFile(ref);
  for (let attempt = 1; attempt <= 2; attempt++) {
    checkAbort();
    log(attempt === 1 ? 'Creando al personaje con tu artículo…' : 'Repitiendo la imagen del personaje con tu artículo…');
    try {
      const im = await d.image({ prompt: holdFramePrompt(g.data.personaje, g.data.lugar, attempt > 1), outPath: img, reference: ref });
      state.trace.push({ label: `casting (sostiene el artículo)${attempt > 1 ? ' (2.º intento)' : ''}`, ms: im.ms, model: im.model, cost_usd: im.cost_usd ?? imageCost(STUDIO_MODEL) });
      const [c, rv] = await Promise.all([
        d.sameItem({ originalPath: state.imagePath, candidatePath: img, workDir: dir, name: `cuadro_${attempt}`, originalCutout: state.cutout || undefined }),
        reviewCast({ imagePath: img, ask: d.ask, held: true }),
      ]);
      state.trace.push({ label: `fidelidad: primer cuadro${attempt > 1 ? ' (2.º intento)' : ''}`, ms: c.ms, model: c.model, method: 'proporción + silueta + juez de detalles', cost_usd: c.cost_usd || 0 }, { ...rv.meta, label: 'revisión del personaje', cost_usd: llmCost(rv.meta) });
      const ok = c.ok && rv.ok;
      nota(state, 'casting', `Hice el primer cuadro: el personaje (ficticio) sostiene el artículo. ${g.data.personaje} Lugar: ${g.data.lugar}.${rv.ok ? '' : ` Problema: ${rv.problems.join('; ')}.`}`, 'Se fija primero una imagen y luego se anima: así se puede revisar el artículo ANTES de pagar el video.', { ok: rv.ok, ms: im.ms });
      nota(state, 'fidelidad', `Primer cuadro ${attempt}/2 contra la foto original: ${sameItemSummary(c)}. ${c.ok ? 'Es el mismo artículo: pasa.' : attempt === 1 ? 'NO pasa: pedí repetirlo.' : 'NO pasa otra vez: el personaje no va a sostener el artículo; se usa la foto real en una tarjeta.'}`,
        'Regla del proyecto: un modelo solo puede redibujar el artículo si el verificador confirma contra la foto original que es el mismo (medición ±8 % + juez de detalles).', { ok: c.ok, ms: c.ms, ver: { veredicto: c.ok ? 'pasa' : 'rechazado', revisa: 'casting', ...(c.ok ? {} : { comparacion: `ugc/cuadro_${attempt}_lado_a_lado.jpg` }) } });
      if (ok) return { ok: true, image: img, check: { numeric: c.numeric, visual: c.visual } };
    } catch (e) {
      if (isAbort(e)) throw e;
      state.trace.push({ label: `casting (sostiene el artículo)${attempt > 1 ? ' (2.º intento)' : ''}`, ms: 0, method: 'falló', cost_usd: 0 });
      nota(state, 'casting', `No pude hacer el primer cuadro con el artículo en las manos (intento ${attempt}).`, `Motivo: ${String(e.message).slice(0, 140)}`, { ok: false });
    }
  }
  return { ok: false, motivo: 'la imagen del personaje sosteniendo el artículo no pasó la revisión de fidelidad' };
}

// ---------- Flujo ----------
export async function runPresenter({ sellerText, imagePath, audioPath, workDir, feedback, negocio = null, log = () => {}, onNote, deps = {} }) {
  const d = { ask: askJSON, analyzer: analyze, cutter: cutout, image: castImage, animate, transcribe, finish, sameItem: checkSameItem, ...deps };
  await mkdir(workDir, { recursive: true });
  const saved = path.join(workDir, 'ugc.json');
  let state, prev = null;
  if (feedback && (await exists(path.join(workDir, 'analysis.json')))) {
    const { stateWithChange } = await import('./job.mjs');
    state = await stateWithChange(workDir, feedback);
    state.onNote = onNote;
    if (imagePath) state.imagePath = imagePath;
    if (await exists(saved)) prev = JSON.parse(await readFile(saved, 'utf8'));
  } else if (imagePath) state = await start({ imagePath, sellerText, audioPath, workDir, log, onNote, analyzer: d.analyzer, cutter: d.cutter, negocio });
  else state = await startService({ sellerText, audioPath, workDir, log, onNote, d, negocio });
  const conFoto = !!state.imagePath;
  const template = conFoto ? 'ugc' : 'presentador';
  const producto = async (directed, motivo) => ({ ...(await d.finish(state, { log, directed, ...(deps.ask ? { ask: deps.ask } : {}) })), template: 'producto', ugc: { ok: false, motivo } });

  // Pedido explícito de «sin persona / solo el producto»: con foto se hace la plantilla de producto y no se gasta en personaje.
  if (wantsNoPerson(`${state.sellerText}`)) {
    if (!conFoto) throw Object.assign(new Error('Sin foto solo podemos hacer el video con un personaje que lo presenta. Sube una foto de lo que ofreces o quita la indicación de que no salga nadie.'), { code: 'PRESENTADOR_SIN_PERSONA', publico: true });
    nota(state, 'director', 'El vendedor pidió un video sin persona: uso la plantilla de producto.', 'Lo que el vendedor pide de forma explícita se respeta.');
    return producto(undefined, 'el vendedor pidió un video sin persona');
  }

  checkAbort();
  // Director (publicación, título, precio, datos y cierre, ya verificados) y guionista (lo que se dice, verificado) al mismo tiempo.
  // En cuanto el guion pasa su revisión arranca la IMAGEN (sin esperar al director: ahorra ~30 s). El clip con voz, que es lo
  // caro, sí espera a que el plan completo esté verificado.
  const HOLD = conFoto ? (['off', 'ref', 'frame'].includes(process.env.PEV_UGC_HOLD) ? process.env.PEV_UGC_HOLD : 'off') : 'off';
  // Apagado por defecto (11-dic): en las pruebas reales el camino A no pasó el verificador ni una vez (8 primeros cuadros de 3 artículos
  // y 1 clip con imagen de referencia: el modelo cambia proporciones o piezas). Encendido solo suma ~2 min y ~US$0.37 antes de caer al camino B.
  let clipsLeft = /^[1-4]$/.test(process.env.PEV_UGC_MAX_CLIPS || '') ? +process.env.PEV_UGC_MAX_CLIPS : 3; // tope de clips con voz por video (control de gasto)
  const directedP = direct(state, { log, ask: d.ask });
  directedP.catch(() => {});
  const g = await writeScript({ state, log, ask: d.ask, prev });
  const usable = g.ok && !g.sinPersona;
  const frameP = usable && HOLD === 'frame' ? holdFrame({ state, g, prev, d, log }) : null;
  let castP = usable && HOLD === 'off' ? casting({ state, g, prev, d, log }) : null;
  frameP?.catch(() => {}); castP?.catch(() => {});
  const directed = await directedP;
  // Si los textos del plan no pasan, se sale igual que en la plantilla de producto: rechazo válido, sin video.
  if (directed.problems.length || !directed.claims.ok) return { ...(await d.finish(state, { log, directed })), template };
  const fail = async (motivo) => {
    if (!conFoto) {
      nota(state, 'render', `No pude hacer el video con el personaje: ${motivo}. Sin foto no hay otra plantilla que usar.`, 'Es mejor decirlo que entregar algo a medias.', { ok: false });
      await writeFile(path.join(workDir, 'ugc-fallo.json'), JSON.stringify({ motivo, trace: state.trace, bitacora: state.bitacora }, null, 2));
      throw Object.assign(new Error(`No pudimos hacer el video con el personaje (${motivo}). Sin foto no tenemos otra forma de hacerlo: vuelve a intentarlo en un momento o sube una foto de lo que ofreces.`), { code: 'PRESENTADOR_FALLO', publico: true, costo_usd: +state.trace.reduce((a, t) => a + (t.cost_usd || 0), 0).toFixed(4) });
    }
    nota(state, 'director', `El camino con personaje falló (${motivo}): entrego el video con la plantilla de producto, hecha solo con la foto.`, 'El vendedor no se queda sin video: el respaldo no depende del personaje ni del modelo de video con voz.', { ok: false });
    return producto(directed, motivo);
  };
  if (g.sinPersona) {
    if (!conFoto) return fail('el encargo pide que no salga ninguna persona');
    nota(state, 'guionista', 'El vendedor pidió un video sin persona: uso la plantilla de producto.', 'Lo que el vendedor pide de forma explícita se respeta.');
    return producto(directed, 'el vendedor pidió un video sin persona');
  }
  if (!g.ok) return fail(g.motivo);
  const allowFirstPerson = g.review.primera_persona_pedida;

  // CAMINO A (con foto): el personaje sostiene el artículo. Solo se usa si el verificador confirma que es el mismo artículo.
  let act = null, cast = null, held = false, motivoA = null;
  if (HOLD !== 'off') {
    const porque = 'Un anuncio donde alguien enseña el artículo en sus manos se siente real. Como aquí un modelo sí redibuja el artículo, el clip pasa por el verificador de fidelidad antes de usarse.';
    let shot = null;
    if (HOLD === 'frame') {
      const fr = await frameP;
      if (fr.ok) { cast = { image: fr.image, personaje: g.data.personaje, lugar: g.data.lugar, reused: !!fr.reused, held_check: fr.check };
        shot = { imagePath: fr.image, refImage: fr.image, held: true, tag: 'sostiene', prompt: (t, n) => holdClipPrompt(t, n > 1), negative: HOLD_NEGATIVE, que: 'Animé el primer cuadro verificado: el personaje dice el guion con el artículo en las manos', porque };
      } else motivoA = fr.motivo;
    } else {
      const ref = path.join(workDir, 'ugc', 'referencia.jpg');
      await mkdir(path.dirname(ref), { recursive: true });
      const { default: sharp } = await import('sharp');
      await sharp(state.imagePath).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toFile(ref);
      cast = { image: null, personaje: g.data.personaje, lugar: g.data.lugar };
      shot = { references: [ref], held: true, tag: 'sostiene', prompt: (t, n) => holdRefPrompt(g.data.personaje, g.data.lugar, t, n > 1), negative: HOLD_NEGATIVE, que: 'Grabé al personaje diciendo el guion con el artículo en las manos (la foto del vendedor como referencia del modelo de video)', porque };
    }
    if (shot) {
      const a = await acting({ state, guion: g.guion, shot, allowFirstPerson, d, log, max: Math.min(2, clipsLeft) });
      clipsLeft -= a.clips;
      if (a.ok) { act = a; held = true; } else motivoA = a.motivo;
    }
    if (!held) nota(state, 'director', `El personaje no va a sostener el artículo (${motivoA}). Paso al camino donde el artículo es la foto del vendedor tal cual, en una tarjeta.`, 'Primero la fidelidad: si no se puede comprobar que es el mismo artículo, no se enseña uno «parecido».', { ok: false });
  }
  // CAMINO B: personaje con las manos vacías + la foto real en una tarjeta (con foto), o personaje solo (sin foto).
  if (!held) {
    if (clipsLeft <= 0) return fail(`${motivoA}; y ya no queda presupuesto de clips para el camino con la foto en tarjeta`);
    castP ||= casting({ state, g, prev, d, log });
    cast = await castP;
    if (!cast.ok) return fail(cast.motivo);
    const shot = { imagePath: cast.image, refImage: cast.image, held: false, tag: 'clip', prompt: (t) => clipPrompt(t), negative: CLIP_NEGATIVE, que: 'Animé la imagen del personaje diciendo el guion', porque: 'El modelo de video parte de la imagen ya revisada: misma cara, misma ropa, mismo lugar. Solo pone el movimiento y la voz.' };
    const retries = /^[0-2]$/.test(process.env.PEV_UGC_RETRIES || '') ? +process.env.PEV_UGC_RETRIES : 1;
    act = await acting({ state, guion: g.guion, shot, allowFirstPerson, d, log, max: Math.min(1 + retries, clipsLeft) });
    if (!act.ok) return fail(motivoA ? `${motivoA}; ${act.motivo}` : act.motivo);
  }
  await writeFile(saved, JSON.stringify({ ...(held ? { held_image: cast.image ? 'sosteniendo.png' : null, held_check: cast.held_check } : { image: 'personaje.png', faceTop: cast.faceTop }), personaje: cast.personaje, lugar: cast.lugar, guion: g.guion }, null, 2));

  // Render: clip + textos dibujados por nosotros (ya verificados) + cierre con la foto real y los textos del plan.
  checkAbort();
  log('Armando tu video…');
  const p = directed.p.data, cta = p.scenes.find((s) => s.type === 'cta') || {};
  const texts = { script: g.guion, title: p.headline, price: p.price_label || '', call: cta.title && !personaClaims(cta.title).length ? cta.title : 'Manda mensaje', sub: cta.subtitle && !personaClaims(cta.subtitle).length ? cta.subtitle : '' };
  // Con el artículo en manos del personaje, en vez de subtítulos corridos van datos cortos (los del plan, ya verificados).
  const chips = held ? (p.scenes.find((s) => s.type === 'facts')?.bullets || []).filter((b) => b && !personaClaims(b).length && !(p.price_label && numTokens(b).some((x) => numTokens(p.price_label).some((y) => y.n === x.n)))).slice(0, 2) : [];
  let video;
  try {
    video = await renderUgc({ clipPath: act.clipPath, photoPath: conFoto ? state.imagePath : null, ...texts, chips, held, accent: p.accent_color, faceTop: cast.faceTop, negocio: marcaDe(state), workDir: path.join(workDir, 'render'), outPath: path.join(workDir, 'video.mp4') });
  } catch (e) { if (isAbort(e)) throw e; console.error('[ugc] render:', e); return fail('no se pudo armar el video'); }
  state.trace.push({ label: 'render', ms: video.ms, method: 'sharp + ffmpeg (clip del personaje + textos + cierre con la foto real)', cost_usd: 0 });
  // Dónde salen la marca y la foto depende de la variante del montaje (renderUgc → variant, marcaEn): se dice lo que de verdad se armó.
  const dondeMarca = { 'esquina y cierre': 'en una esquina y en el cierre', cierre: 'en el cierre', 'firma al inicio y cierre': 'como firma al inicio y en el cierre' }[video.marcaEn] || 'en el video';
  const dondeFoto = { tarjeta: 'la foto del vendedor en una tarjeta arriba', dividida: 'la foto del vendedor en una franja abajo', momento: 'la foto del vendedor entra cuando se nombra el producto' }[video.variant] || 'la foto del vendedor a la vista';
  nota(state, 'render', `Video de ${video.duration.toFixed(1)} s, ${video.width}×${video.height}, con la voz del clip${video.marca ? ` y la marca del negocio (${[video.marca.nombre && 'nombre', video.marca.logo && 'logo'].filter(Boolean).join(' y ')}) ${dondeMarca}` : ''}: ${held ? 'el personaje con el artículo en las manos y datos cortos dibujados por nosotros' : `personaje ${conFoto && video.variant === 'dividida' ? 'arriba' : 'a pantalla completa'} con subtítulos${conFoto ? `, ${dondeFoto}` : ''}`} y un cierre con ${conFoto ? 'la foto real grande, ' : ''}el título${texts.price ? ', el precio' : ''} y la invitación a escribir. Etiqueta fija «Personaje creado con IA».`,
    held ? 'Los textos y el precio los dibuja el render, no el modelo de video: salen exactos. El cierre enseña la foto del vendedor tal cual.' : conFoto ? 'El artículo que se ve es la foto del vendedor tal cual (solo reducida): ningún modelo lo redibuja y el personaje no lo toca.' : 'Sin foto, el video no muestra ningún artículo: solo al personaje y los datos que dio el vendedor.', { ms: video.ms });
  // Revisión final sin modelo de lo que se DIBUJA: los mismos textos ya revisados; se repite por si algo cambió en el camino.
  const { facts, bannedPrices } = factsWithChanges(state.analysis.seller_facts, state.changes || [], state.negocio);
  const drawn = checkFacts(scriptPlan(ugcTexts({ ...texts, script: held ? chips.join(' · ') : texts.script }).join(' · ')), facts, { banned: secondPrices(state.sellerText), bannedPrices, sellerText: state.sellerText, names: nombresDe(state.negocio) });
  const personaje = { manos_vacias: !held && !act.visual.objeto_en_manos, misma_persona: act.visual.misma_persona !== false };
  const worst = held ? act.fidelity.frames.reduce((m, f) => (Math.abs(f.numeric?.change_pct ?? 0) > Math.abs(m) ? f.numeric.change_pct : m), 0) : 0;
  const fidelity = held ? { ok: true, mode: 'ugc', articulo: 'sostenido', change_pct: worst, tolerance_pct: 8, primer_cuadro: cast.held_check || null, clip: act.fidelity, personaje }
    : conFoto ? { ok: true, mode: 'ugc', articulo: 'foto real en tarjeta', change_pct: 0, tolerance_pct: 8, por_construccion: true, personaje, ...(motivoA ? { sostenido_descartado: motivoA } : {}) }
    : { ok: true, mode: 'presentador', sin_articulo: true, personaje };
  if (!held) nota(state, 'fidelidad', conFoto ? 'Fidelidad por construcción: el artículo que aparece es la foto del vendedor, entera y sin modificar; el personaje no lo sostiene (revisado en la imagen y en 3 cuadros del clip).' : 'No hay artículo en pantalla: nada que un modelo pudiera cambiar. Se revisó que el personaje no sostenga ni muestre objetos.',
    'El modelo de video solo hace al personaje. Los píxeles del artículo nunca pasan por un modelo.', { ok: true, ver: { veredicto: 'pasa', revisa: 'render' } });
  const entregable = drawn.length === 0;
  if (!entregable) nota(state, 'hechos', `Detuve la entrega: en el video quedó una cifra sin confirmar (${drawn.map((x) => x.number).join(', ')}).`, 'Ningún número sale si el vendedor no lo dijo.', { ok: false, ver: { veredicto: 'rechazado', revisa: 'render' } });

  const vetados = unstatedTerms(state.analysis, dichoConNegocio(state.sellerText, state.negocio)).filter((x) => x.kind === 'marca' || x.kind === 'modelo');
  const decisions = [...(g.data.decisiones || []).map((t) => vetados.reduce((s, x) => cutTerm(s, x.value), t)).filter(Boolean),
    ...(state.negocio?.nombre ? [`El video dice quién vende: «${state.negocio.nombre}» sale ${dondeMarca}${state.negocio.logo ? ', con tu logo tal cual' : ''}.`] : []),
    held ? 'La persona enseña tu artículo en sus manos; antes de usar ese clip revisamos contra tu foto que fuera el mismo, y al final sale tu foto tal cual.' : conFoto ? 'Tu foto sale tal cual en el video; la persona nunca agarra tu artículo.' : 'Como no mandaste foto, el video cierra con tus datos en grande.'].slice(0, 5);
  const sugerencias = [...(state.analysis.tips || []), ...(directed.omitidos ? [BRAND_TIP] : []),
    ...(conFoto ? [] : [{ tip: 'La próxima vez manda una foto de tu trabajo o de tu local', why: 'Así el video puede enseñar algo tuyo además de la persona que lo presenta.' }]), MUSIC_TIP].slice(0, 5);
  const plan = { ...p, decisions, guion: g.guion };
  const result = {
    entregable, template, sugerencias, facts: directed.facts, plan,
    fact_check: { ok: entregable, problems: drawn, claims: directed.claims, guion: g.review },
    ...(state.negocio ? { negocio: state.negocio } : {}),
    cutout_check: state.cutout_check, fidelity, video, trace: state.trace, bitacora: state.bitacora,
    ugc: { ok: true, camino: held ? 'A: el personaje sostiene el artículo (verificado)' : conFoto ? 'B: personaje + foto real en tarjeta' : 'presentador', guion: g.guion, transcrito: act.heard, comparacion: act.compare, intentos_clip: act.tries.length, clips_con_voz: state.trace.filter((t) => /^actuación/.test(t.label) && t.cost_usd).length, personaje: { imagen: cast.image, descripcion: cast.personaje, lugar: cast.lugar, reusado: !!cast.reused }, clip: act.clipPath, ...(motivoA ? { camino_a_descartado: motivoA } : {}) },
  };
  await writeFile(path.join(workDir, 'result.json'), JSON.stringify(result, null, 2));
  await writeFile(path.join(workDir, 'bitacora.md'), '# Bitácora de los agentes\n\n' + state.bitacora.map((b, i) => `${i + 1}. **${b.rol.split(':')[0]}**${b.ok === false ? ' ⚠️' : ''} — ${b.hizo}\n   _Por qué:_ ${b.porque}`).join('\n') + '\n');
  await writeFile(path.join(workDir, 'publicacion.txt'), `${p.listing.marketplace_title}\n\n${p.listing.marketplace_description}${p.listing.whatsapp_message ? `\n\n— WhatsApp —\n${p.listing.whatsapp_message}` : ''}\n\n— Para que rinda más —\n${sugerencias.map((t) => `• ${t.tip}. ${t.why}`).join('\n')}\n`);
  return result;
}
