// Extra — Encargos guardados del panel de acciones de Deska (deska/ponlo-en-venta-acciones/acciones.js).
// deska.storage guarda una clave a la vez (get/set/remove), sin «comparar y cambiar»: dos guardados a la vez no deben
// pisarse, cada uno debe tener su propio ID y no se anuncia éxito antes de que el encargo esté de verdad en el índice.
// Almacén en memoria con demoras (como el real, que es asíncrono). Sin Deska, sin red.
import test from 'node:test';
import assert from 'node:assert/strict';

const { guardarEncargo, listarEncargos, leerEncargo, borrarEncargo, encargosCompletos, planDeAnuncio, verificarAnuncio, MONTAJES, MAX_ENCARGOS } = await import('../deska/ponlo-en-venta-acciones/acciones.js');

const pausa = () => new Promise((r) => setTimeout(r, 2));
function almacenLento(datos = new Map()) {
  return { datos, async get(k) { await pausa(); return datos.has(k) ? structuredClone(datos.get(k)) : null; }, async set(k, v) { await pausa(); datos.set(k, structuredClone(v)); }, async remove(k) { await pausa(); datos.delete(k); } };
}

test('dos guardados a la vez: los dos encargos se recuperan y cada uno tiene su propio ID y su revisión', async () => {
  const a = almacenLento();
  const [r1, r2] = await Promise.all([guardarEncargo(a, { texto: 'Vendo una bici', hechos: ['$900'] }), guardarEncargo(a, { texto: 'Vendo unas velas', hechos: ['$500'] })]);
  assert.equal(r1.ok, true); assert.equal(r2.ok, true);
  assert.notEqual(r1.revision, r2.revision, 'dos guardados no comparten revisión');
  const lista = await listarEncargos(a);
  assert.equal(lista.total, 2, 'los dos quedaron guardados');
  assert.deepEqual(lista.encargos.map((e) => e.resumen).sort(), ['Vendo una bici', 'Vendo unas velas']);
  assert.equal(new Set(lista.encargos.map((e) => e.id)).size, 2);
  for (const e of lista.encargos) { assert.match(e.id, /^e\d{1,10}$/); assert.equal((await leerEncargo(a, { id: e.id })).encontrado, true); }
});

test('diez guardados a la vez y un borrado en medio: no se pierde ninguno de los demás', async () => {
  const a = almacenLento();
  const primero = await guardarEncargo(a, { texto: 'Encargo que se va a borrar' });
  assert.equal(primero.ok, true);
  const idPrimero = (await listarEncargos(a)).encargos[0].id;
  const rs = await Promise.all([...Array.from({ length: 10 }, (_, i) => guardarEncargo(a, { texto: `Encargo ${i}` })), borrarEncargo(a, idPrimero)]);
  assert.ok(rs.slice(0, 10).every((r) => r.ok));
  const lista = await listarEncargos(a);
  assert.equal(lista.total, 10);
  assert.deepEqual(lista.encargos.map((e) => e.resumen).sort(), Array.from({ length: 10 }, (_, i) => `Encargo ${i}`).sort());
});

test('otra ventana pisa el índice justo después de escribirlo: se detecta al releer y se repara antes de decir «ok»', async () => {
  const a = almacenLento();
  await guardarEncargo(a, { texto: 'El que ya estaba' });
  const set = a.set.bind(a);
  let pisadas = 0;
  // Simula a otro escritor (otra ventana del panel) que leyó el índice viejo y lo vuelve a escribir encima del nuestro, una vez.
  a.set = async (k, v) => { const viejo = k === 'indice' ? structuredClone(a.datos.get('indice')) : null; await set(k, v); if (k === 'indice' && pisadas++ === 0) a.datos.set('indice', viejo); };
  const r = await guardarEncargo(a, { texto: 'El nuevo' });
  assert.equal(r.ok, true);
  assert.deepEqual((await listarEncargos(a)).encargos.map((e) => e.resumen).sort(), ['El nuevo', 'El que ya estaba']);
});

test('si el índice no se puede escribir, NO se anuncia éxito y no queda un encargo huérfano', async () => {
  const a = almacenLento();
  const set = a.set.bind(a);
  a.set = async (k, v) => { if (k === 'indice') throw Object.assign(new Error('quota'), { code: 'quota_exceeded' }); return set(k, v); };
  const r = await guardarEncargo(a, { texto: 'No va a caber' });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'failed');
  assert.deepEqual([...a.datos.keys()], [], 'no quedó nada a medias');
  // Y si lo que se pierde es la escritura (no lanza, pero no queda): tampoco hay éxito.
  const b = almacenLento();
  const setB = b.set.bind(b);
  b.set = async (k, v) => { if (k === 'indice') return; return setB(k, v); };
  assert.equal((await guardarEncargo(b, { texto: 'Se pierde' })).ok, false);
  assert.equal((await encargosCompletos(b)).length, 0);
});

test('el tope de encargos se respeta también con guardados a la vez', async () => {
  const a = almacenLento();
  const rs = await Promise.all(Array.from({ length: MAX_ENCARGOS + 5 }, (_, i) => guardarEncargo(a, { texto: `Encargo ${i}` })));
  assert.equal(rs.filter((r) => r.ok).length, MAX_ENCARGOS);
  assert.equal((await listarEncargos(a)).total, MAX_ENCARGOS);
});

// ---------- «El agente prepara, el panel produce» ----------
test('plan_de_anuncio: gancho, lo que lo hace especial, llamada a la acción y cierre; tres montajes; reglas según foto y precio', () => {
  const con = planDeAnuncio({ tipo: 'producto', tiene_foto: true, tiene_precio: true, tono: 'cercano' });
  assert.deepEqual(con.partes.map((p) => p.parte), ['gancho', 'lo que lo hace especial', 'llamada a la acción', 'cierre']);
  assert.deepEqual(con.montajes.map((m) => m.nombre), Object.keys(MONTAJES));
  assert.deepEqual(con.montajes.map((m) => m.nombre), ['tarjeta', 'dividida', 'momento']);
  assert.ok(con.montajes.every((m) => /foto real/.test(m.como_se_ve)));
  assert.match(con.partes[1].que_se_dice, /precio tal como lo dio/);
  assert.equal(con.tono, 'Quiero un tono cercano.');
  assert.ok(con.encargo.some((l) => l.includes('Quiero un tono cercano.')));
  assert.ok(con.reglas.some((r) => /personaje es ficticio[\s\S]*no se hace pasar por el vendedor/.test(r)));
  assert.ok(con.reglas.some((r) => /Envíos, entrega, zona, formas de pago, garantía/.test(r)));
  assert.ok(con.datos_a_pedir.some((d) => /^La foto/.test(d)));
  // El plan no trae ninguna cifra de rendimiento ni promesa: sus únicas cifras son las del formato y el ejemplo de precio.
  assert.ok(!/%|veces más|vende más/i.test(JSON.stringify(con)));

  const sin = planDeAnuncio({ tipo: 'servicio', tiene_foto: false, tiene_precio: false });
  assert.equal(sin.tono, '');
  assert.ok(sin.montajes.every((m) => !/foto/.test(m.como_se_ve)));
  assert.match(sin.partes[1].que_se_dice, /Sin precio/);
  assert.ok(!/precio/.test(sin.partes[3].que_se_ve));
  assert.ok(sin.reglas.some((r) => /No hay precio confirmado/.test(r)));
  assert.ok(sin.datos_a_pedir.some((d) => /Cita o contacto/.test(d)) && !sin.datos_a_pedir.some((d) => /^La foto/.test(d)));
  // Un tono que no existe no se cuela en el encargo.
  assert.equal(planDeAnuncio({ tipo: 'producto', tiene_foto: true, tiene_precio: true, tono: 'agresivo' }).tono, '');
});

test('el encargo que escribe un agente siguiendo el plan pasa su propia revisión, se guarda con «con foto» y se lista con sus cifras verificadas', async () => {
  const almacen = almacenLento();
  const hechos = ['velas de soya hechas a mano', 'aroma a canela', '220 pesos cada una', 'entrego en el centro de Guadalajara', 'el negocio se llama Velas Luna'];
  const texto = 'Velas de soya hechas a mano, con aroma a canela. Mi negocio se llama Velas Luna.\nPrecio: 220 pesos. Entrega o envíos: entrego en el centro de Guadalajara.';
  assert.equal(verificarAnuncio({ hechos, texto }).veredicto, 'aprobado');
  assert.equal((await guardarEncargo(almacen, { texto, hechos, con_foto: true })).ok, true);
  assert.equal((await guardarEncargo(almacen, { texto: 'Velas a 220 pesos, 3 por 500.', hechos: ['220 pesos cada una'], con_foto: false })).ok, true);
  assert.equal((await guardarEncargo(almacen, { texto: 'Clases de guitarra para principiantes.' })).ok, true);
  const { encargos } = await listarEncargos(almacen);
  assert.deepEqual(encargos.map((e) => [e.foto, e.cifras]), [['sin_decir', 'sin_hechos'], ['sin_foto', 'sin_respaldo'], ['con_foto', 'verificadas']]);
  const leido = await leerEncargo(almacen, { id: encargos[2].id });
  assert.equal(leido.texto, texto);
  assert.deepEqual([leido.foto, leido.cifras, leido.hechos.length], ['con_foto', 'verificadas', 5]);
  assert.deepEqual(await leerEncargo(almacen, { id: 'e1' }), { encontrado: false, id: 'e1', texto: '', hechos: [], foto: 'sin_decir', cifras: 'sin_hechos', guardado: '' });
});
