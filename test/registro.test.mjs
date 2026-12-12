import test from 'node:test';
import assert from 'node:assert/strict';
import { filaTrabajo, filaEvento, registrarTrabajo, registroActivo } from '../server/registro.mjs';

test('registro: sin variables de Supabase no hace nada', async () => {
  assert.equal(registroActivo(), false);
  let llamado = false;
  assert.equal(await registrarTrabajo({ id: 'x' }, { fetchImpl: () => { llamado = true; } }), false);
  assert.equal(llamado, false);
});

test('registro: la fila del trabajo solo lleva campos conocidos y recortados', () => {
  const f = filaTrabajo({ id: 'abc', estado: 'raro', encargo: 'a'.repeat(5000), foto: 'ruta/secreta.jpg', llave: 'no', conFoto: 1, costoUsd: '0.62', publicacion: { titulo: 't' } });
  assert.equal(f.estado, 'error');
  assert.equal(f.encargo.length, 2500);
  assert.equal(f.con_foto, true);
  assert.equal(f.costo_usd_est, 0.62);
  assert.ok(!('foto' in f) && !('llave' in f));
});

test('registro: el evento no acepta dispositivos ni textos fuera de lo previsto', () => {
  const e = filaEvento({ tipo: 'descarga', dispositivo: 'nave', detalle: 'x'.repeat(999) });
  assert.equal(e.dispositivo, 'otro');
  assert.equal(e.detalle.length, 200);
});
