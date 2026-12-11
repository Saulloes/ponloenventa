// Extra — Encargos guardados del panel de acciones de Deska (deska/ponlo-en-venta-acciones/acciones.js).
// deska.storage guarda una clave a la vez (get/set/remove), sin «comparar y cambiar»: dos guardados a la vez no deben
// pisarse, cada uno debe tener su propio ID y no se anuncia éxito antes de que el encargo esté de verdad en el índice.
// Almacén en memoria con demoras (como el real, que es asíncrono). Sin Deska, sin red.
import test from 'node:test';
import assert from 'node:assert/strict';

const { guardarEncargo, listarEncargos, leerEncargo, borrarEncargo, encargosCompletos, MAX_ENCARGOS } = await import('../deska/ponlo-en-venta-acciones/acciones.js');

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
