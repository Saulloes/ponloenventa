// Registro de uso (opcional): manda a Supabase qué se pidió y cómo salió, para saber
// cuánta gente usa el producto y dónde falla. Solo AGREGA filas (la llave pública de
// Supabase tiene permiso de insertar y nada más: no lee, no cambia, no borra).
//
// Qué se guarda: el encargo escrito, el guion, el texto de la publicación, tiempos,
// costo estimado y errores. Qué NO se guarda: fotos, logos, videos, IP ni contacto.
//
// Sin SUPABASE_URL y SUPABASE_KEY no hace nada. Nunca tumba ni retrasa un trabajo:
// cada envío tiene límite de tiempo y sus fallos solo se anotan en la bitácora.

const URL_BASE = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_KEY || '';
const TIMEOUT_MS = 4000;

export const registroActivo = () => Boolean(URL_BASE && KEY);

const corta = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);

async function insertar(tabla, fila, { fetchImpl = fetch } = {}) {
  if (!registroActivo()) return false;
  try {
    const r = await fetchImpl(`${URL_BASE}/rest/v1/${tabla}`, {
      method: 'POST',
      headers: {
        apikey: KEY,
        authorization: `Bearer ${KEY}`,
        'content-type': 'application/json',
        prefer: 'return=minimal',
      },
      body: JSON.stringify(fila),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok) console.error(`[registro] ${tabla}: respuesta ${r.status}`);
    return r.ok;
  } catch (e) {
    console.error(`[registro] ${tabla}: ${e?.name || 'error'}`);
    return false;
  }
}

// Fila de la tabla `trabajos`, armada solo con campos conocidos (nada de rutas ni llaves).
export function filaTrabajo(t = {}) {
  return {
    job_id: corta(String(t.id || ''), 64) || 'sin-id',
    version: num(t.version) || 1,
    tipo: t.tipo === 'cambio' ? 'cambio' : 'nuevo',
    estado: ['listo', 'error', 'no_entregable'].includes(t.estado) ? t.estado : 'error',
    plantilla: corta(t.plantilla, 32),
    variante: corta(t.variante, 32),
    con_foto: Boolean(t.conFoto),
    con_negocio: Boolean(t.conNegocio),
    con_logo: Boolean(t.conLogo),
    encargo: corta(t.encargo, 2500),
    cambio: corta(t.cambio, 2500),
    guion: corta(t.guion, 2000),
    publicacion: t.publicacion && typeof t.publicacion === 'object' ? t.publicacion : null,
    consejos: Array.isArray(t.consejos) ? t.consejos.slice(0, 8) : null,
    segundos: num(t.segundos),
    costo_usd_est: num(t.costoUsd),
    tomas: num(t.tomas),
    rechazos: num(t.rechazos),
    error: corta(t.error, 500),
    simulado: Boolean(t.simulado),
  };
}

const DISPOSITIVOS = new Set(['movil', 'escritorio', 'otro']);

// Fila de la tabla `eventos`. `visita` es un identificador al azar del navegador, sin datos personales.
export function filaEvento(e = {}) {
  return {
    tipo: corta(String(e.tipo || ''), 32) || 'otro',
    job_id: corta(e.jobId, 64),
    visita: corta(e.visita, 40),
    dispositivo: DISPOSITIVOS.has(e.dispositivo) ? e.dispositivo : 'otro',
    origen: corta(e.origen, 120),
    detalle: corta(e.detalle, 200),
  };
}

export const registrarTrabajo = (t, opts) => insertar('trabajos', filaTrabajo(t), opts);
export const registrarEvento = (e, opts) => insertar('eventos', filaEvento(e), opts);
