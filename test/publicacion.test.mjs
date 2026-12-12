// Pie de publicación para redes: el modelo lo entrega por partes (gancho, cuerpo, dato práctico, llamada, hashtags) y el programa
// lo une; lo que el revisor recorta debe seguir leyéndose bien. Sin red ni llaves: el modelo se simula.
import './_apoyo.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { planBase, analysisBase, askSimulado } from './_apoyo.mjs';

const { plan, composePost, polishPost, addPostLine, cleanHashtags, stripClaims, checkFacts, CTA_NEUTRA } = await import('../src/agent.mjs');
const { direct, conNegocio } = await import('../src/pipeline.mjs');

const POST = { hook: '¿Antojo de pan recién hecho?', body: ['Las conchas se hornean el mismo día.', 'Hay de vainilla y de chocolate.'], practical: 'Caja de 6 en $150. Se piden un día antes.', cta: 'Escríbenos por mensaje y pide la tuya.', hashtags: ['Conchas', 'PanArtesanal', 'PanDulce'] };
const DICHO = 'Vendo conchas artesanales de vainilla y chocolate, horneadas el mismo día. La caja de 6 cuesta 150 pesos. Se piden un día antes.';
const parrafos = (t) => t.split('\n\n');

test('el encargo al director pide el pie de publicación por partes, en plural, sin canal ni compromiso inventado', async () => {
  const sim = askSimulado({ plan: planBase({ listing: { marketplace_title: 'Conchas artesanales', post: POST } }) });
  const r = await plan({ analysis: analysisBase(['Caja de 6 en $150']), facts: ['Caja de 6 en $150'], sellerText: DICHO, ask: sim.ask });
  const { system, schema } = sim.llamadas[0];
  for (const re of [/gancho/i, /REESCRITOS/, /hashtags/, /«Escríbenos»/, /NUNCA «Escríbeme»/, /entre 380 y 600 caracteres \(nunca menos de 350\)/, /SOLO si el vendedor l[ao]s? dijo/, /uno o dos como MÁXIMO/]) assert.match(system, re);
  assert.deepEqual(schema.properties.listing.required, ['marketplace_title', 'post']);
  assert.deepEqual(schema.properties.listing.properties.post.required, ['hook', 'body', 'practical', 'cta', 'hashtags']);
  // Contrato de siempre: descripción ya unida, sin «versión corta» y sin las partes sueltas.
  const l = r.data.listing;
  assert.equal(l.post, undefined);
  assert.equal(l.whatsapp_message, '');
  assert.equal(l.marketplace_description, '¿Antojo de pan recién hecho?\n\nLas conchas se hornean el mismo día.\nHay de vainilla y de chocolate.\n\nCaja de 6 en $150. Se piden un día antes.\nEscríbenos por mensaje y pide la tuya.\n\n#Conchas #PanArtesanal #PanDulce');
});

test('un plan que ya trae la descripción hecha (guardado o de una prueba) no se toca', async () => {
  const sim = askSimulado({ plan: planBase() });
  const r = await plan({ analysis: analysisBase([]), facts: [], sellerText: '', ask: sim.ask });
  assert.deepEqual(r.data.listing, planBase().listing);
});

test('composePost: saltos de línea reales, singular → plural, máximo 2 emojis y 5 hashtags sin cifras ni repetidos', () => {
  const t = composePost({ hook: '  ¿Buscas  un regalo? 🎁🎄✨🕯️ ', body: ['- Velas hechas a mano.', '', '• Mándame mensaje y contáctame.'], practical: '', cta: 'Escríbeme por mensaje.', hashtags: ['#Velas', 'velas', 'Hecho a mano', 'Café1910', 'Regalos', 'Decoración', 'Navidad', 'Otro'] });
  const p = parrafos(t);
  assert.equal(p.length, 4);
  assert.equal(p[0], '¿Buscas un regalo? 🎁🎄');
  assert.equal(p[1], 'Velas hechas a mano.\nMándanos mensaje y contáctanos.');
  assert.equal(p[2], 'Escríbenos por mensaje.');
  assert.equal(p[3], '#Velas #Hecho #mano #Regalos #Decoración');
});

test('la llamada a la acción no da por hecho un canal, una tienda ni un envío que el vendedor no dijo', () => {
  const con = (cta, said) => parrafos(composePost({ ...POST, cta }, { said })).at(-2).split('\n').at(-1);
  assert.equal(con('Pídelas por WhatsApp.', DICHO), CTA_NEUTRA);
  assert.equal(con('Visítanos en la tienda.', DICHO), CTA_NEUTRA);
  assert.equal(con('Pide tu caja con envío a domicilio.', DICHO), CTA_NEUTRA);
  assert.equal(con('Manda mensaje para apartar la tuya.', DICHO), CTA_NEUTRA, 'apartar es un compromiso');
  assert.equal(con('Pídelas por WhatsApp.', DICHO + ' Los pedidos son por WhatsApp.'), 'Pídelas por WhatsApp.');
  assert.equal(con('Escríbenos por mensaje y pide la tuya.', DICHO), 'Escríbenos por mensaje y pide la tuya.');
  assert.equal(con('', DICHO), CTA_NEUTRA, 'nunca queda sin llamada a la acción');
});

test('hashtags: la ciudad o el país solo si el vendedor los dijo', () => {
  assert.deepEqual(cleanHashtags(['Conchas', 'PanGuadalajara', 'HechoEnMexico', 'PanMX', 'CDMX'], { said: DICHO }), ['#Conchas']);
  assert.deepEqual(cleanHashtags(['EsteticaZapopan', 'Zapopan', 'Guadalajara'], { said: 'Tengo una estética en Zapopan' }), ['#EsteticaZapopan', '#Zapopan']);
  assert.deepEqual(cleanHashtags(['Remix', 'Mixiotes'], { said: 'vendo mixiotes' }), ['#Remix', '#Mixiotes'], '«mx» dentro de una palabra no es el país');
});

test('lo que el revisor recorta se sigue leyendo bien: línea, inciso y hashtag', () => {
  const desc = composePost({ ...POST, body: ['Las conchas se hornean el mismo día, con la mejor mantequilla.', 'Hay de vainilla y de chocolate.', 'Hacemos envíos a todo México.'], hashtags: ['Conchas', 'EnvíosGratis', 'PanArtesanal', 'Guadalajara'] });
  const data = planBase({ listing: { marketplace_title: 'Conchas artesanales', marketplace_description: desc, whatsapp_message: '' } });
  const s = stripClaims(data, [{ phrase: 'con la mejor mantequilla', kind: 'estado' }, { phrase: 'Hacemos envíos a todo México', kind: 'estado' }, { phrase: 'envíos gratis', kind: 'estado' }, { phrase: '#Guadalajara', kind: 'dato' }]);
  assert.deepEqual(s.left, [], 'todo se pudo quitar, también lo que solo estaba pegado dentro de un hashtag');
  assert.equal(s.plan.listing.marketplace_description, '¿Antojo de pan recién hecho?\n\nLas conchas se hornean el mismo día.\nHay de vainilla y de chocolate.\n\nCaja de 6 en $150. Se piden un día antes.\nEscríbenos por mensaje y pide la tuya.\n\n#Conchas #PanArtesanal');
  // Si se va el gancho o todos los hashtags, no quedan huecos ni un «#» suelto.
  const s2 = stripClaims(data, [{ phrase: '¿Antojo de pan recién hecho?', kind: 'estado' }, { phrase: 'Conchas', kind: 'dato' }, { phrase: 'EnvíosGratis', kind: 'estado' }, { phrase: 'PanArtesanal', kind: 'dato' }, { phrase: 'Guadalajara', kind: 'dato' }]);
  const d2 = s2.plan.listing.marketplace_description;
  assert.doesNotMatch(d2, /#|\n{3,}|^\s|\s$| {2,}/);
  assert.match(d2.split('\n')[0], /^\p{Lu}.*[.!?]$/u, 'la primera línea sigue siendo una oración completa');
});

test('polishPost no cambia un pie que ya estaba bien ni una descripción del formato anterior', () => {
  const t = composePost(POST);
  assert.equal(polishPost(t), t);
  assert.equal(polishPost('Son 3 piezas por $500. Escríbeme.'), 'Son 3 piezas por $500. Escríbeme.');
});

test('el precio que faltaba y el nombre del negocio entran antes de la llamada y de los hashtags', () => {
  const sinPrecio = composePost({ ...POST, practical: 'Se piden un día antes.' });
  assert.equal(parrafos(addPostLine(sinPrecio, 'Precio: $150.'))[2], 'Se piden un día antes.\nPrecio: $150.\nEscríbenos por mensaje y pide la tuya.');
  assert.equal(addPostLine('Velas de soya hechas a mano.', 'Precio: $500.'), 'Velas de soya hechas a mano. Precio: $500.', 'formato anterior: al final, como siempre');
  const l = conNegocio({ marketplace_title: 'Conchas', marketplace_description: composePost(POST), whatsapp_message: '' }, { nombre: 'Horno Nube' });
  assert.deepEqual(parrafos(l.marketplace_description).slice(-2), ['Horno Nube', '#Conchas #PanArtesanal #PanDulce']);
  assert.equal(l.whatsapp_message, '', 'sin versión corta no se inventa una con solo el nombre');
});

test('de punta a punta (director + revisores simulados): cifras revisadas, precio presente y recorte legible', async () => {
  const facts = ['Conchas de vainilla y chocolate', 'Horneadas el mismo día', 'Caja de 6 en $150', 'Se piden un día antes'];
  const post = { ...POST, practical: 'Se piden un día antes.', body: [...POST.body, 'Entregamos a domicilio.'] };
  const sim = askSimulado({ plan: planBase({ headline: 'Conchas del día', price_label: '$150', scenes: planBase().scenes.map((s) => ({ ...s, title: 'Conchas', subtitle: '', bullets: [] })), listing: { marketplace_title: 'Conchas artesanales', post } }),
    afirmaciones: (req, n) => ({ claims: n <= 2 ? [{ phrase: 'Entregamos a domicilio', kind: 'compromiso', field: 'listing.marketplace_description', seller_support: '', supported: false }] : [] }) });
  process.env.PEV_CLAIMS = 'on';
  const state = { analysis: analysisBase(facts), sellerText: DICHO, negocio: { nombre: 'Horno Nube', logo: null, notas: [] } };
  const { p, problems, claims } = await direct(state, { ask: sim.ask });
  delete process.env.PEV_CLAIMS;
  assert.deepEqual(problems, []); assert.equal(claims.ok, true);
  const d = p.data.listing.marketplace_description;
  assert.equal(d, '¿Antojo de pan recién hecho?\n\nLas conchas se hornean el mismo día.\nHay de vainilla y de chocolate.\n\nSe piden un día antes.\nPrecio: $150.\nEscríbenos por mensaje y pide la tuya.\n\nHorno Nube\n\n#Conchas #PanArtesanal #PanDulce');
  assert.doesNotMatch(d, /domicilio/);
  assert.deepEqual(checkFacts(p.data, [...facts, 'Nombre del negocio: Horno Nube']), []);
});
