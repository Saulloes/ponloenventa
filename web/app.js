// Ponlo en venta — encargo guiado en 3 momentos: foto → cuéntame → tu video está listo.
// Sin frameworks. Habla con el servidor por /api (ver server/index.mjs).
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const LS = { job: 'pev.job', codigo: 'pev.codigo', borrador: 'pev.borrador', token: 'pev.token', negocio: 'pev.negocio' };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* modo privado */ } },
  };

  // Llave del dueño: el servidor la entrega una sola vez al crear el trabajo y la pide para «Cambiar algo».
  // Se guarda junto al ID al que pertenece («id:llave»); un trabajo viejo sin llave sigue funcionando sin ella.
  const llave = {
    de(id) { const v = store.get(LS.token) || ''; const i = v.indexOf(':'); return i > 0 && v.slice(0, i) === id ? v.slice(i + 1) : null; },
    guardar(id, token) { store.set(LS.token, token ? `${id}:${token}` : null); },
  };
  // Olvida el trabajo guardado (y su llave). Solo cuando de verdad ya no sirve: terminó en error, el servidor dice que no existe, o se empieza otro.
  function olvidarTrabajo() { store.set(LS.job, null); store.set(LS.token, null); }

  const estado = { foto: null, fotoUrl: null, sinFoto: false, jobId: null, version: 0, notas: 0, items: [], miembros: new Map(), timer: null, reloj: null, inicio: 0, resultado: null, videoFile: null, servicios: false, wake: null };

  const CHIPS = {
    producto: [
      ['Precio', 'Cuesta $'], ['Es nuevo', 'Es nuevo.'], ['Es usado', 'Es usado y está en buen estado.'],
      ['Dónde entrego', 'Entrego en '], ['Hago envíos', 'Hago envíos.'],
    ],
    servicio: [
      ['Precio', 'Cobro $'], ['Horario', 'Atiendo de lunes a viernes de '], ['Zona', 'Doy servicio en '], ['Voy a domicilio', 'Voy a domicilio.'],
    ],
    estilo: [
      ['Elegante', 'Quiero que el video se vea elegante.'], ['Navideño', 'Quiero que el video se vea navideño.'], ['Sencillo', 'Quiero que el video se vea sencillo.'],
    ],
    cambio: [
      ['Precio más grande', 'Que el precio se vea más grande.'], ['Otro fondo', 'Ponle otro fondo.'], ['Más corto', 'Hazlo más corto.'],
    ],
  };

  // ---------- utilidades ----------
  const show = (el, on = true) => { el.hidden = !on; };
  const VISTAS = ['v-codigo', 'v-foto', 'v-texto', 'v-trabajando', 'v-error', 'v-resultado', 'v-no'];
  function vista(id, { foco = true } = {}) {
    for (const v of VISTAS) show($(v), v === id);
    show($('btn-nuevo'), !['v-codigo', 'v-foto'].includes(id));
    document.body.classList.toggle('avanzado', ['v-trabajando', 'v-error', 'v-resultado', 'v-no'].includes(id));
    if (foco) {
      const h = $(id).querySelector('h1');
      if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
      const top = ($('r-foto').hidden || id === 'v-foto' ? $(id) : (id === 'v-texto' ? $('r-foto') : $(id)));
      requestAnimationFrame(() => window.scrollTo({ top: Math.max(0, top.getBoundingClientRect().top + window.scrollY - 76), behavior: 'smooth' }));
    }
  }
  function aviso(id, msg) { const el = $(id); el.textContent = msg || ''; show(el, !!msg); }
  let tostadaT;
  function tostada(msg) { const t = $('tostada'); t.textContent = msg; show(t); clearTimeout(tostadaT); tostadaT = setTimeout(() => show(t, false), 3200); }
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

  async function api(path, opts = {}) {
    let res;
    try { res = await fetch(path, opts); }
    catch { throw Object.assign(new Error('No hay conexión a internet. Revisa tu señal e inténtalo otra vez.'), { red: true }); }
    let data = {};
    try { data = await res.json(); } catch { /* sin cuerpo */ }
    if (!res.ok) throw Object.assign(new Error(data.error || 'Algo falló. Inténtalo otra vez en un momento.'), { status: res.status });
    return data;
  }

  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); return true; }
    catch {
      const ta = el('textarea'); ta.value = texto; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch { /* nada */ }
      ta.remove(); return ok;
    }
  }

  // ---------- chips ----------
  function pintarChips(contenedor, lista, textarea) {
    contenedor.textContent = '';
    for (const [nombre, frase] of lista) {
      const b = el('button', 'chip', nombre);
      b.type = 'button';
      b.addEventListener('click', () => {
        const v = textarea.value;
        if (!v.includes(frase.trim())) {
          const sep = !v.trim() ? '' : (/[.!?…]\s*$/.test(v) ? ' ' : (/\s$/.test(v) ? '' : '. '));
          const add = frase.charAt(0).toUpperCase() + frase.slice(1);
          textarea.value = (v.trim() ? v.replace(/\s+$/, '') + (sep.trim() ? sep : ' ') : '') + add;
        }
        b.classList.add('puesto');
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
        textarea.dispatchEvent(new Event('input'));
      });
      contenedor.appendChild(b);
    }
  }

  // ---------- 1. foto ----------
  // Achica la foto en el teléfono (sube más rápido con datos) y la deja derecha. Si el navegador no puede, se manda tal cual.
  async function prepararFoto(file) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close?.();
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      if (blob && blob.size > 1000) return blob;
    } catch { /* se manda el original */ }
    return file;
  }

  async function elegirFoto(file) {
    aviso('e-foto', '');
    if (!file) return;
    if (file.type && !file.type.startsWith('image/')) return aviso('e-foto', 'Eso no parece una foto. Elige una imagen de tu galería o toma una con la cámara.');
    const blob = await prepararFoto(file);
    if (blob.size > 12 * 1024 * 1024) return aviso('e-foto', 'La foto pesa demasiado. Prueba con otra o tómale una nueva.');
    if (estado.fotoUrl) URL.revokeObjectURL(estado.fotoUrl);
    estado.foto = blob; estado.sinFoto = false; estado.fotoUrl = URL.createObjectURL(blob);
    $('mini-foto').src = estado.fotoUrl; show($('mini-foto')); show($('txt-sin-foto'), false);
    pasoTexto();
  }

  // ---------- tu negocio (opcional) ----------
  // Nombre y logo se recuerdan en este teléfono (localStorage, clave pev.negocio = { nombre, logo }) y se mandan con cada video.
  // El logo se guarda como data URL ya reducida (lado mayor ≤ 512 px). Si el teléfono no deja guardarla, se usa en este video
  // y se avisa; el nombre se guarda de todos modos.
  const negocio = { nombre: '', logo: '' };
  function leerNegocio() {
    try {
      const v = JSON.parse(store.get(LS.negocio) || 'null');
      if (v && typeof v === 'object') { negocio.nombre = String(v.nombre || '').slice(0, 60); negocio.logo = /^data:image\/(png|jpeg|webp);base64,/.test(v.logo || '') ? v.logo : ''; }
    } catch { /* dato viejo o roto: se ignora */ }
    return !!(negocio.nombre || negocio.logo);
  }
  function guardarNegocio() {
    negocio.nombre = $('in-negocio').value.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!negocio.nombre && !negocio.logo) return store.set(LS.negocio, null);
    try { localStorage.setItem(LS.negocio, JSON.stringify(negocio)); return; } catch { /* sin espacio o modo privado */ }
    try { localStorage.setItem(LS.negocio, JSON.stringify({ nombre: negocio.nombre, logo: '' })); } catch { /* ni el nombre: se usa solo en este video */ }
    if (negocio.logo) aviso('e-logo', 'Usaremos tu logo en este video, pero no pudimos guardarlo en este teléfono. La próxima vez súbelo de nuevo.');
  }
  function pintarLogo() {
    const hay = !!negocio.logo;
    if (hay) $('mini-logo').src = negocio.logo; else $('mini-logo').removeAttribute('src');
    show($('mini-logo'), hay); show($('btn-quitar-logo'), hay);
    $('l-logo').textContent = hay ? 'Cambiar logo' : 'Subir logo (opcional)';
  }
  // Logo → data URL reducida a 512 px (PNG para conservar la transparencia; si pesa mucho, JPG sobre blanco). null si no se pudo.
  async function prepararLogo(file) {
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      const ctx = c.getContext('2d');
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      let url = c.toDataURL('image/png');
      if (url.length > 400000) { ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); url = c.toDataURL('image/jpeg', 0.88); }
      bmp.close?.();
      if (/^data:image\/(png|jpeg);base64,/.test(url)) return url;
    } catch { /* navegador sin esa función: si el archivo ya es ligero, va tal cual */ }
    if (file.size > 300 * 1024 || typeof FileReader === 'undefined') return null;
    return new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(/^data:image\/(png|jpeg|webp);base64,/.test(fr.result) ? fr.result : null); fr.onerror = () => res(null); fr.readAsDataURL(file); });
  }
  async function elegirLogo(file) {
    aviso('e-logo', '');
    if (!file) return;
    if (file.type && !/^image\/(png|jpeg|webp)$/.test(file.type)) return aviso('e-logo', 'Ese logo no lo podemos usar. Elige una imagen PNG o JPG.');
    if (file.size > 8 * 1024 * 1024) return aviso('e-logo', 'El logo pesa demasiado. Prueba con una imagen más ligera.');
    const url = await prepararLogo(file);
    if (!url) return aviso('e-logo', 'No pudimos abrir ese logo. Prueba con otra imagen, o sigue sin logo.');
    negocio.logo = url; pintarLogo(); guardarNegocio();
  }
  function logoComoArchivo() {
    const m = /^data:(image\/[a-z]+);base64,(.*)$/.exec(negocio.logo || '');
    if (!m) return null;
    try { const bin = atob(m[2]), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new Blob([bytes], { type: m[1] }); } catch { return null; }
  }

  function pasoTexto() {
    show($('r-foto')); show($('r-texto'), false); show($('r-cambio'), false);
    const servicio = estado.sinFoto;
    $('p-texto').textContent = servicio
      ? '¿Qué servicio das, dónde y cuánto cobras? Escríbelo como se lo dirías a un cliente. El precio es opcional.'
      : '¿Qué es, cómo está y cuánto cuesta? Escríbelo como se lo dirías a un cliente. El precio es opcional.';
    $('in-texto').placeholder = servicio
      ? 'Soy contadora, hago declaraciones de impuestos, cobro 500, atiendo en Zapopan…'
      : 'Vendo esta vela, la hice yo, huele a canela, cuesta 380…';
    pintarChips($('chips-datos'), servicio ? CHIPS.servicio : CHIPS.producto, $('in-texto'));
    pintarChips($('chips-estilo'), CHIPS.estilo, $('in-texto'));
    vista('v-texto');
  }

  // ---------- 2. enviar ----------
  async function enviar(ev) {
    ev.preventDefault();
    const texto = $('in-texto').value.trim();
    if (texto.length < 8) { aviso('e-texto', 'Cuéntanos un poquito más: qué vendes y, si quieres, cuánto cuesta.'); $('in-texto').focus(); return; }
    if (!estado.foto && !(estado.sinFoto && estado.servicios)) { show($('r-foto'), false); vista('v-foto'); aviso('e-foto', 'Nos falta la foto. Tómala o elígela de tu galería y seguimos; tu texto no se pierde.'); return; }
    aviso('e-texto', '');
    const btn = $('btn-enviar'); btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      const fd = new FormData();
      fd.append('texto', texto);
      fd.append('plantilla', 'auto');
      if (estado.foto) fd.append('foto', estado.foto, 'foto.jpg');
      guardarNegocio();
      if (negocio.nombre) fd.append('negocio', negocio.nombre);
      const logo = logoComoArchivo();
      if (logo) fd.append('logo', logo, logo.type === 'image/png' ? 'logo.png' : 'logo.jpg');
      const headers = {}; const codigo = store.get(LS.codigo); if (codigo) headers['X-Access-Code'] = codigo;
      const { id, token } = await api('/api/jobs', { method: 'POST', body: fd, headers });
      llave.guardar(id, token);
      $('txt-encargo').textContent = texto; show($('r-texto'));
      seguir(id);
    } catch (e) {
      if (e.status === 401) { store.set(LS.codigo, null); pedirCodigo(); return; }
      aviso('e-texto', e.message);
    } finally { btn.disabled = false; btn.textContent = 'Hacer mi video'; }
  }

  // ---------- 3. trabajando ----------
  function seguir(id, { retomando = false } = {}) {
    estado.jobId = id; estado.notas = 0; estado.resultado = null; estado.videoFile = null;
    store.set(LS.job, id);
    for (const it of estado.items) if (it.blob) URL.revokeObjectURL(it.blob);
    estado.items = []; estado.miembros = new Map();
    $('lista-pasos').textContent = ''; $('equipo').textContent = ''; show($('t-piezas'), false);
    $('paso-actual-txt').textContent = 'En un momento empezamos…';
    show($('paso-actual'));
    estado.inicio = Date.now();
    pintarReloj(0);
    vista('v-trabajando', { foco: !retomando });
    clearInterval(estado.reloj);
    estado.reloj = setInterval(() => pintarReloj(Math.round((Date.now() - estado.inicio) / 1000)), 1000);
    navigator.wakeLock?.request('screen').then((w) => { estado.wake = w; }).catch(() => {});
    consultar();
  }

  function pintarReloj(seg) {
    const pct = Math.min(95, Math.round((1 - Math.exp(-seg / 70)) * 100));
    $('avance-relleno').style.width = pct + '%';
    $('avance').setAttribute('aria-valuenow', String(pct));
    $('tiempo').textContent = `Llevamos ${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, '0')}`;
    $('p-espera').textContent = seg > 240
      ? 'Está tardando un poco más de lo normal, pero seguimos trabajando. No cierres esta pantalla.'
      : 'Tarda unos 3 minutos. Deja esta pantalla abierta; aquí te avisamos cuando esté listo.';
  }

  // ---- La pantalla de espera: quién trabaja (equipo) y las piezas que van saliendo (lista-pasos) ----
  // El servidor manda `equipo` [{ agente, nombre }] y `pasos`: avisos { tipo:'paso', texto, agente? } y notas
  // { tipo:'nota', agente, nombre, titulo, detalle?, ok, guion?, imagen?, veredicto?, revisa?, comparacion?, t }.
  const ESTADOS = { esperando: ['', 'esperando'], trabajando: ['', 'trabajando'], listo: ['✓', 'listo'], rechazo: ['✕', 'rechazó algo'] };
  // Un rechazo es el equipo cuidando el anuncio: se cuenta como algo bueno, con nuestras palabras.
  const RECHAZO = {
    fidelidad: 'Rechazamos este intento porque cambiaba tu artículo; usamos tu foto real.',
    hechos: 'Detuvimos este texto porque decía algo que tú no nos dijiste.',
    escucha: 'Rechazamos esta grabación porque no decía lo que habíamos revisado.',
    casting: 'Descartamos esta imagen del personaje porque no pasó la revisión.',
  };
  const reloj = (ms) => { const sg = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(sg / 60)}:${String(sg % 60).padStart(2, '0')}`; };

  function pintarEquipo(job) {
    // Estado de cada quien, recorriendo lo que ha pasado en orden. Quien aparece sin estar en la lista se agrega al final.
    const st = new Map((job.equipo || []).map((m) => [m.agente, { nombre: m.nombre, estado: 'esperando', rechazos: 0 }]));
    for (const p of job.pasos) {
      if (p.tipo === 'paso') { const m = st.get(p.agente); if (m) m.estado = 'trabajando'; continue; }
      if (!p.agente) continue;
      if (!st.has(p.agente)) st.set(p.agente, { nombre: p.nombre, estado: 'esperando', rechazos: 0 });
      const m = st.get(p.agente);
      if (p.veredicto === 'rechazado') { m.estado = 'rechazo'; m.rechazos++; } else m.estado = 'listo';
    }
    for (const [agente, m] of st) {
      let v = estado.miembros.get(agente);
      if (!v) {
        const li = el('li'), punto = el('span', 'punto'), txt = el('span', 'estado');
        punto.setAttribute('aria-hidden', 'true');
        li.appendChild(punto); li.appendChild(el('span', 'nombre', m.nombre)); li.appendChild(txt);
        $('equipo').appendChild(li);
        estado.miembros.set(agente, (v = { li, punto, txt, firma: '' }));
      }
      const firma = m.estado + m.rechazos;
      if (v.firma === firma) continue;
      v.firma = firma;
      const conRechazo = m.estado === 'listo' && m.rechazos > 0;
      v.li.className = `miembro es-${m.estado}${conRechazo ? ' con-rechazo' : ''}`;
      v.punto.textContent = ESTADOS[m.estado][0];
      v.txt.textContent = conRechazo ? `listo · rechazó ${m.rechazos} ${m.rechazos === 1 ? 'intento' : 'intentos'}` : ESTADOS[m.estado][1];
    }
    if (st.size) $('equipo-resumen').textContent = `Somos ${st.size} ayudantes de IA. Cada quien hace su parte y nos revisamos entre nosotros.`;
  }

  // La comparación trae la foto del vendedor: el servidor solo la entrega con la llave del dueño (no cabe en un <img src>).
  async function cargarPrivada(it, fig, img, url) {
    const token = llave.de(estado.jobId); if (!token) return;
    try {
      const r = await fetch(url, { headers: { 'X-Owner-Token': token } });
      if (!r.ok || !estado.items.includes(it)) return;
      it.blob = URL.createObjectURL(await r.blob());
      img.src = it.blob; show(fig);
    } catch { /* sin imagen: el texto del rechazo se queda */ }
  }

  function crearNota(n) {
    const rechazo = n.veredicto === 'rechazado', pasa = n.veredicto === 'pasa';
    const li = el('li', [rechazo ? 'v-rechazado' : n.ok ? '' : 'mal', n.guion ? 'con-guion' : ''].filter(Boolean).join(' '));
    li.appendChild(el('span', 'marca-ok', rechazo ? '✕' : n.ok ? '✓' : '↻'));
    const d = el('div');
    const cab = el('span', 'cabeza');
    cab.appendChild(el('span', 'quien', n.nombre));
    if (typeof n.t === 'number') { const h = el('span', 'hora', reloj(n.t)); h.setAttribute('aria-hidden', 'true'); cab.appendChild(h); }
    d.appendChild(cab);
    if (rechazo) d.appendChild(el('span', 'bueno', RECHAZO[n.agente] || 'Rechazamos este intento porque no pasó nuestra revisión.'));
    d.appendChild(el('span', 'que', n.titulo));
    if (n.revisa) d.appendChild(el('span', 'relevo', `Revisó el trabajo de: ${n.revisa}`));
    if (n.guion) d.appendChild(el('blockquote', 'guion', `«${n.guion}»`));
    if (n.detalle) d.appendChild(el('span', 'detalle', n.detalle));
    if (pasa) d.appendChild(el('span', 'sello claro', '✓ Pasa la revisión'));
    li.appendChild(d);
    return { li, cuerpo: d, imagen: false, comparacion: false, blob: null };
  }
  // Las imágenes llegan una consulta después que su nota (el servidor las publica cuando el archivo ya existe).
  function completarNota(it, n) {
    if (n.imagen && !it.imagen) {
      it.imagen = true;
      const fig = el('figure', 'personaje'), img = el('img');
      img.alt = 'La persona que presenta tu anuncio'; img.width = 480; img.height = 853; img.decoding = 'async'; img.src = n.imagen;
      fig.appendChild(img); fig.appendChild(el('figcaption', 'sello', 'Personaje creado con IA'));
      it.cuerpo.appendChild(fig);
    }
    if (n.comparacion && !it.comparacion) {
      it.comparacion = true;
      const fig = el('figure', 'comparacion'), img = el('img');
      img.alt = 'Comparación: a la izquierda tu foto, a la derecha el intento que rechazamos';
      fig.appendChild(img); fig.appendChild(el('figcaption', '', 'A la izquierda, tu foto. A la derecha, el intento que rechazamos.'));
      show(fig, false);
      it.cuerpo.appendChild(fig);
      cargarPrivada(it, fig, img, n.comparacion);
    }
  }

  function pintarPasos(job) {
    const notas = job.pasos.filter((p) => p.tipo === 'nota');
    notas.forEach((n, i) => {
      if (!estado.items[i]) { estado.items[i] = crearNota(n); $('lista-pasos').appendChild(estado.items[i].li); }
      completarNota(estado.items[i], n);
    });
    estado.notas = notas.length;
    show($('t-piezas'), notas.length > 0);
    pintarEquipo(job);
    const ultimo = job.pasos[job.pasos.length - 1];
    let txt;
    if (job.status === 'en_cola') txt = job.posicion > 1 ? `Hay ${job.posicion - 1} ${job.posicion - 1 === 1 ? 'video' : 'videos'} antes que el tuyo. Ya casi te toca.` : 'En un momento empezamos…';
    else if (ultimo && ultimo.tipo === 'paso') txt = ultimo.texto;
    else txt = notas.length ? 'Siguiente paso…' : 'Empezando…';
    if ($('paso-actual-txt').textContent !== txt) $('paso-actual-txt').textContent = txt;
  }

  let fallos = 0;
  async function consultar() {
    clearTimeout(estado.timer);
    const id = estado.jobId; if (!id) return;
    let job;
    try { job = await api('/api/jobs/' + id); fallos = 0; }
    catch (e) {
      if (id !== estado.jobId) return;
      if (e.status === 404) { olvidarTrabajo(); return terminar('error', 'No encontramos tu video. Puede que ya se haya borrado (los guardamos un día). Vamos a hacerlo de nuevo.'); }
      fallos++;
      if (fallos === 3) $('paso-actual-txt').textContent = 'Se fue la señal un momento. Seguimos intentando; tu video no se pierde…';
      estado.timer = setTimeout(consultar, 3000);
      return;
    }
    if (id !== estado.jobId) return;
    if (job.status === 'trabajando' && typeof job.segundos === 'number') estado.inicio = Date.now() - job.segundos * 1000;
    if (job.status === 'en_cola') estado.inicio = Date.now();
    pintarPasos(job);
    if (job.status === 'en_cola' || job.status === 'trabajando') { estado.timer = setTimeout(consultar, 2000); return; }
    if (job.status === 'listo') return terminar('listo', job);
    if (job.status === 'no_entregable') return terminar('no', job);
    terminar('error', job.error || 'Algo falló mientras hacíamos tu video. Inténtalo otra vez.');
  }

  function terminar(tipo, dato) {
    clearTimeout(estado.timer); clearInterval(estado.reloj);
    estado.wake?.release?.().catch(() => {}); estado.wake = null;
    if (tipo === 'error') { $('p-error').textContent = dato; olvidarTrabajo(); vista('v-error'); return; }
    if (tipo === 'no') { pintarNoEntregable(dato.resultado); vista('v-no'); return; }
    pintarResultado(dato.resultado);
    vista('v-resultado');
    if (document.hidden && !dato.resultado.cambio_fallido) document.title = '✓ Tu video está listo — Ponlo en venta';
  }

  // ---------- 4. resultado ----------
  function pintarBitacora(lista, bitacora) {
    lista.textContent = '';
    for (const b of bitacora || []) {
      const li = el('li', b.ok ? '' : 'mal');
      li.appendChild(el('span', 'quien', b.nombre));
      if (b.rol) li.appendChild(el('span', 'rol', b.rol.charAt(0).toUpperCase() + b.rol.slice(1) + '.'));
      li.appendChild(el('span', 'hizo', b.hizo));
      if (b.porque) li.appendChild(el('span', 'porque', 'Por qué: ' + b.porque));
      lista.appendChild(li);
    }
  }

  function pintarResultado(r) {
    estado.resultado = r;
    // «Cambiar algo» no salió: el servidor devuelve la versión anterior (sigue sirviéndose) con un aviso; se puede pedir otro cambio.
    const f = r.cambio_fallido;
    $('t-resultado').textContent = f ? 'Tu video sigue aquí' : 'Tu video está listo';
    aviso('aviso-cambio', f ? `${f.aviso || 'No pudimos hacer ese cambio; aquí sigue tu video anterior.'}${f.motivo ? ' ' + f.motivo : ''} Puedes pedir otro cambio.` : '');
    const v = $('video');
    v.poster = r.video.poster; v.src = r.video.url; v.load();
    show($('nota-personaje'), r.plantilla === 'ugc' || r.plantilla === 'presentador');
    $('btn-descargar').href = r.video.url + '&descargar=1';
    const p = r.publicacion || {};
    const m = $('txt-market'); m.textContent = '';
    m.appendChild(el('b', '', p.titulo || '')); m.appendChild(document.createTextNode(p.descripcion || ''));
    $('txt-whats').textContent = p.whatsapp || '';

    const tips = $('lista-tips'); tips.textContent = '';
    for (const s of r.sugerencias || []) {
      const li = el('li');
      li.appendChild(el('span', 'tip', s.tip));
      if (s.why) li.appendChild(el('span', 'why', s.why));
      if (s.source && /^https:\/\//.test(s.source)) {
        const a = el('a', '', 'De dónde sale este dato'); a.href = s.source; a.target = '_blank'; a.rel = 'noopener noreferrer';
        li.appendChild(a);
      }
      tips.appendChild(li);
    }
    show($('panel-tips'), (r.sugerencias || []).length > 0);

    pintarBitacora($('lista-bitacora'), r.bitacora);
    const dec = $('lista-decisiones'); dec.textContent = '';
    for (const d of r.decisiones || []) dec.appendChild(el('li', '', d));
    show($('bloque-decisiones'), (r.decisiones || []).length > 0);

    show($('f-cambio'), false); show($('gracias'), false); aviso('e-compartir', ''); aviso('e-cambio', '');
    $('in-cambio').value = '';
    show($('btn-whats')); show($('btn-cambiar'));

    // Baja el video de una vez para que «Mandar por WhatsApp» lo pueda compartir al primer toque.
    estado.videoFile = null;
    const url = r.video.url;
    fetch(url).then((x) => (x.ok ? x.blob() : null)).then((b) => {
      if (b && estado.resultado === r) estado.videoFile = new File([b], 'mi-anuncio.mp4', { type: 'video/mp4' });
    }).catch(() => {});
  }

  function pintarNoEntregable(r) {
    estado.resultado = r;
    $('p-no-motivo').textContent = r.motivo || 'El video no pasó nuestra revisión y preferimos no entregártelo así.';
    $('p-no-hacer').textContent = r.que_hacer || 'Toma otra foto con buena luz y vuelve a intentarlo.';
    pintarBitacora($('lista-bitacora-no'), r.bitacora);
  }

  function pasosPublicar(lista) {
    const ol = $('gracias-pasos'); ol.textContent = '';
    for (const t of lista) ol.appendChild(el('li', '', t));
    show($('gracias'));
  }

  async function mandarWhatsApp() {
    const r = estado.resultado; if (!r) return;
    const texto = r.publicacion?.whatsapp || '';
    const file = estado.videoFile;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      const copiado = texto ? await copiar(texto) : false;
      try {
        await navigator.share({ files: [file], text: texto });
        aviso('e-compartir', '');
        pasosPublicar(['Elige WhatsApp y a quién mandarlo (o «Mi estado»).', copiado ? 'Si el mensaje no aparece, mantén el dedo en la caja de texto y toca «Pegar»: ya lo copiamos por ti.' : 'Escribe o pega tu mensaje.', 'Para Marketplace, descarga el video y copia el texto de arriba.']);
      } catch (e) {
        if (e && e.name === 'AbortError') return; // cerró la hoja de compartir
        respaldoWhatsApp(texto);
      }
      return;
    }
    respaldoWhatsApp(texto);
  }

  function respaldoWhatsApp(texto) {
    // Sin compartir con archivo: se abre WhatsApp con el mensaje y el video se descarga para adjuntarlo.
    window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank', 'noopener');
    aviso('e-compartir', 'Abrimos WhatsApp con tu mensaje listo. Desde aquí no se puede adjuntar el video: descárgalo con el botón de abajo y agrégalo en el chat.');
    pasosPublicar(['Toca «Descargar video».', 'En WhatsApp, toca el clip o el «+» y elige el video.', 'Para Marketplace, sube el mismo video y copia el texto de arriba.']);
    $('btn-descargar').focus();
  }

  async function pedirCambio(ev) {
    ev.preventDefault();
    const texto = $('in-cambio').value.trim();
    if (texto.length < 3) { aviso('e-cambio', 'Dinos qué le cambiamos. Por ejemplo: «que el precio se vea más grande».'); $('in-cambio').focus(); return; }
    aviso('e-cambio', '');
    const btn = ev.submitter || $('f-cambio').querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const token = llave.de(estado.jobId);
      await api(`/api/jobs/${estado.jobId}/cambio`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(store.get(LS.codigo) ? { 'X-Access-Code': store.get(LS.codigo) } : {}), ...(token ? { 'X-Owner-Token': token } : {}) }, body: JSON.stringify({ texto }) });
      $('video').pause();
      $('txt-cambio').textContent = 'Cámbiale esto: ' + texto; show($('r-cambio'));
      seguir(estado.jobId);
    } catch (e) { aviso('e-cambio', e.message); }
    finally { btn.disabled = false; }
  }

  // ---------- inicio y navegación ----------
  function empezarDeNuevo({ conservarTexto = false } = {}) {
    clearTimeout(estado.timer); clearInterval(estado.reloj);
    estado.jobId = null; estado.resultado = null; estado.videoFile = null;
    olvidarTrabajo();
    $('video').pause?.(); $('video').removeAttribute('src');
    if (!conservarTexto) { $('in-texto').value = ''; store.set(LS.borrador, null); }
    show($('r-foto'), false); show($('r-texto'), false); show($('r-cambio'), false);
    $('in-foto').value = '';
    document.title = 'Ponlo en venta — tu video para vender, listo en unos minutos';
    vista('v-foto');
  }

  function reintentar() {
    // Vuelve al texto con lo que ya había; si la foto sigue en memoria no hay que tomarla otra vez.
    show($('r-texto'), false); show($('r-cambio'), false);
    if (estado.foto || (estado.sinFoto && estado.servicios)) pasoTexto();
    else empezarDeNuevo({ conservarTexto: true });
  }

  function pedirCodigo() { vista('v-codigo'); $('in-codigo').focus(); }

  // Los videos de ejemplo de la portada solo corren mientras se ven; con «reducir movimiento» o ahorro de datos se quedan en su imagen, con controles.
  // «Escuchar anuncio» (antes y después): ese video se reinicia y suena, y los demás se detienen; otro toque, o que termine o
  // salga de la vista, lo regresa al silencio y los ejemplos que se ven vuelven a correr.
  function ejemplos() {
    const vids = [...document.querySelectorAll('.abanico video, .despues video')];
    const quieto = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData;
    const auto = !quieto && 'IntersectionObserver' in window;
    const visibles = new Set();
    const btn = $('btn-escuchar'), voz = $('video-despues');
    const sonando = () => btn.getAttribute('aria-pressed') === 'true';
    function callar() {
      if (!sonando()) return;
      btn.setAttribute('aria-pressed', 'false');
      voz.muted = true; voz.loop = true;
      if (!auto) { voz.pause(); return; }
      for (const v of vids) { if (visibles.has(v)) v.play().catch(() => {}); else v.pause(); }
    }
    btn.addEventListener('click', () => {
      if (sonando()) return callar();
      btn.setAttribute('aria-pressed', 'true');
      for (const v of vids) if (v !== voz) v.pause();
      voz.muted = false; voz.loop = false; // con sonido se oye una vez, no en bucle
      try { voz.currentTime = 0; } catch { /* aún sin datos: empieza desde el principio de todos modos */ }
      voz.play().catch(() => callar());
    });
    voz.addEventListener('ended', callar);
    voz.addEventListener('volumechange', () => { if (voz.muted) callar(); }); // lo silenciaron desde los controles del video
    if (!auto) { for (const v of vids) v.controls = true; return; }
    const io = new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (e.isIntersecting) visibles.add(e.target); else visibles.delete(e.target);
        if (sonando()) { if (e.target === voz && !e.isIntersecting) callar(); continue; } // mientras suena, los demás siguen detenidos
        if (e.isIntersecting) e.target.play().catch(() => {});
        else e.target.pause();
      }
    }, { threshold: 0.35 });
    for (const v of vids) io.observe(v);
  }

  async function arrancar() {
    // Al recargar, la página empieza arriba (el navegador no debe restaurar el scroll de una pantalla que ya cambió).
    try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch { /* nada */ }
    window.scrollTo(0, 0);
    ejemplos();
    // Eventos
    $('in-foto').addEventListener('change', (e) => elegirFoto(e.target.files && e.target.files[0]));
    $('btn-sin-foto').addEventListener('click', () => {
      estado.foto = null; estado.sinFoto = true;
      show($('mini-foto'), false); show($('txt-sin-foto'));
      pasoTexto();
    });
    $('btn-cambiar-foto').addEventListener('click', () => { show($('r-foto'), false); $('in-foto').value = ''; vista('v-foto'); });
    for (const l of document.querySelectorAll('label[for="in-foto"][tabindex]')) l.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('in-foto').click(); } });
    $('f-texto').addEventListener('submit', enviar);
    $('in-texto').addEventListener('input', () => store.set(LS.borrador, $('in-texto').value));
    $('in-negocio').addEventListener('change', guardarNegocio);
    $('in-logo').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; return elegirLogo(f); });
    $('l-logo').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('in-logo').click(); } });
    $('btn-quitar-logo').addEventListener('click', () => { negocio.logo = ''; aviso('e-logo', ''); pintarLogo(); guardarNegocio(); });
    const recordado = leerNegocio();
    if (recordado) $('in-negocio').value = negocio.nombre;
    show($('negocio-recordado'), recordado); aviso('e-logo', '');
    pintarLogo();
    $('btn-nuevo').addEventListener('click', () => {
      const enCurso = !$('v-trabajando').hidden || !$('v-resultado').hidden;
      if (enCurso && !window.confirm('¿Empezar otro video? El que tienes aquí ya no se va a mostrar.')) return;
      empezarDeNuevo();
    });
    $('btn-otro').addEventListener('click', () => empezarDeNuevo());
    $('btn-reintentar').addEventListener('click', reintentar);
    $('btn-no-reintentar').addEventListener('click', () => empezarDeNuevo({ conservarTexto: true }));
    $('btn-whats').addEventListener('click', mandarWhatsApp);
    $('btn-cambiar').addEventListener('click', () => { show($('f-cambio')); show($('gracias'), false); $('in-cambio').focus(); });
    $('f-cambio').addEventListener('submit', pedirCambio);
    pintarChips($('chips-cambio'), CHIPS.cambio, $('in-cambio'));
    document.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-copiar]'); if (!b || !estado.resultado) return;
      const p = estado.resultado.publicacion || {};
      const texto = b.dataset.copiar === 'market' ? `${p.titulo || ''}\n\n${p.descripcion || ''}`.trim() : (p.whatsapp || '');
      const ok = await copiar(texto);
      tostada(ok ? 'Copiado. Ya lo puedes pegar.' : 'No se pudo copiar. Mantén el dedo sobre el texto y elige «Copiar».');
    });
    $('f-codigo').addEventListener('submit', async (e) => {
      e.preventDefault();
      const codigo = $('in-codigo').value.trim();
      if (!codigo) return aviso('e-codigo', 'Escribe tu código de acceso.');
      try {
        await api('/api/acceso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo }) });
        store.set(LS.codigo, codigo); aviso('e-codigo', '');
        vista('v-foto');
      } catch (err) { aviso('e-codigo', err.message); }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      document.title = 'Ponlo en venta — tu video para vender, listo en unos minutos';
      if (estado.jobId && !estado.resultado && !$('v-trabajando').hidden) consultar();
    });

    const borrador = store.get(LS.borrador); if (borrador) $('in-texto').value = borrador;

    let salud = {};
    try { salud = await api('/api/health'); } catch { /* sin red: se muestra la primera pantalla igual */ }
    estado.servicios = !!salud.servicios;
    show($('btn-sin-foto'), estado.servicios);
    show($('sello-simulado'), !!salud.simulado);

    // ¿Había un video en camino o ya terminado? Se retoma.
    const previo = store.get(LS.job);
    if (previo) {
      try {
        const job = await api('/api/jobs/' + previo);
        estado.jobId = previo;
        if (job.status === 'listo') { pintarResultado(job.resultado); vista('v-resultado', { foco: false }); return; }
        if (job.status === 'no_entregable') { pintarNoEntregable(job.resultado); vista('v-no', { foco: false }); return; }
        if (job.status === 'en_cola' || job.status === 'trabajando') { seguir(previo, { retomando: true }); return; }
        olvidarTrabajo(); // terminó en error: no hay nada que retomar
      } catch (e) {
        // Solo un 404 significa que el trabajo ya no existe. Sin red o con un fallo temporal del servidor (5xx) el trabajo
        // sigue ahí: se conserva su ID y se sigue consultando hasta que el servidor conteste.
        if (e.status === 404) olvidarTrabajo();
        else { seguir(previo, { retomando: true }); $('paso-actual-txt').textContent = 'No pudimos conectar para ver cómo va tu video. Seguimos intentando; no se pierde…'; return; }
      }
    }
    if (salud.requiere_codigo && !store.get(LS.codigo)) return pedirCodigo();
    vista('v-foto', { foco: false });
  }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
  arrancar();
})();
