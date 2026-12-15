// Ponlo en venta — encargo guiado: con foto o sin foto → cuéntanos → tu video está listo. «Tus videos» es una página aparte (/videos).
// Sin frameworks. Habla con el servidor por /api (ver server/index.mjs).
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const LS = { job: 'pev.job', codigo: 'pev.codigo', borrador: 'pev.borrador', extras: 'pev.extras', token: 'pev.token', negocio: 'pev.negocio', videos: 'pev.videos', avisado: 'pev.avisado' };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* modo privado */ } },
  };

  // Código de acceso: también vive en memoria, por si este navegador no deja guardar (sin eso, cada envío daría 401 sin fin).
  let codigoMem = null;
  const codigo = { leer: () => codigoMem ?? store.get(LS.codigo), poner(v) { codigoMem = v || null; store.set(LS.codigo, v || null); } };
  const TITULO = document.title; // el de <title>: la pestaña vuelve a él, no a otro texto
  const ES_ID = /^[a-f0-9]{24}$/;
  // Miniatura de la foto del encargo en curso (solo esta pestaña): al recargar durante la espera se vuelve a pintar.
  const mini = {
    leer(id) { try { const v = sessionStorage.getItem('pev.mini') || ''; return v.startsWith(id + '|') ? v.slice(id.length + 1) : ''; } catch { return ''; } },
    poner(id, url) { try { if (url) sessionStorage.setItem('pev.mini', `${id}|${url}`); else sessionStorage.removeItem('pev.mini'); } catch { /* sin espacio: no se repinta */ } },
  };

  // «Tus videos»: los trabajos hechos en este teléfono (localStorage, clave pev.videos), el más nuevo primero, máx. 10.
  //   [{ id, token, titulo, fecha, poster, estado, texto, datos?, tono?, sinFoto? }]
  //   id/token: los que dio el servidor al crear · titulo: lo que se muestra (primero el arranque del encargo; al terminar, el título
  //   de la publicación) · fecha: ms · poster: URL de la miniatura ('' mientras se hace) · estado: 'haciendo' | 'listo' | 'caduco'
  //   (el servidor ya lo borró: responde 404) · texto/datos/tono/sinFoto: el encargo, para «Empezar de nuevo con el mismo texto».
  const MAX_VIDEOS = 10, DIA = 24 * 60 * 60 * 1000; // el servidor borra cada trabajo al día (KEEP_MS en server/index.mjs)
  const videos = {
    leer() {
      try { const v = JSON.parse(store.get(LS.videos) || '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && /^[a-f0-9]{24}$/.test(String(x.id))).slice(0, MAX_VIDEOS) : []; }
      catch { return []; }
    },
    escribir(lista) { store.set(LS.videos, lista.length ? JSON.stringify(lista.slice(0, MAX_VIDEOS)) : null); pintarVideos(); },
    de(id) { return this.leer().find((v) => v.id === id) || null; },
    // Añade (arriba) o actualiza. `nuevo`: lo que solo se pone si el video no estaba en la lista.
    poner(id, datos, nuevo = {}) {
      const l = this.leer(), i = l.findIndex((v) => v.id === id);
      if (i >= 0) l[i] = { ...l[i], ...datos }; else l.unshift({ id, ...nuevo, ...datos });
      this.escribir(l);
    },
    cambiar(id, datos) { if (this.de(id)) this.poner(id, datos); },
    quitar(id) { const l = this.leer(); if (l.some((v) => v.id === id)) this.escribir(l.filter((v) => v.id !== id)); },
  };

  // Llave del dueño: el servidor la entrega una sola vez al crear el trabajo y la pide para «Cambiar algo».
  // Se guarda junto al ID al que pertenece («id:llave») y en «Tus videos»; un trabajo viejo sin llave sigue funcionando sin ella.
  const llave = {
    de(id) { const v = store.get(LS.token) || ''; const i = v.indexOf(':'); return (i > 0 && v.slice(0, i) === id ? v.slice(i + 1) : null) || videos.de(id)?.token || null; },
    guardar(id, token) { store.set(LS.token, token ? `${id}:${token}` : null); },
  };
  // Olvida el trabajo en pantalla (y su llave suelta); «Tus videos» conserva la suya. Solo cuando de verdad ya no sirve: terminó en error, el servidor dice que no existe, o se empieza otro.
  function olvidarTrabajo() { store.set(LS.job, null); store.set(LS.token, null); mini.poner('', ''); }

  const estado = { foto: null, fotoUrl: null, fotoEnviada: false, mini: '', buscando: false, sinFoto: false, jobId: null, version: 0, notas: 0, items: [], miembros: new Map(), timer: null, reloj: null, inicio: 0, resultado: null, servicios: false, wake: null };

  // Ejemplos del campo de texto: sale uno al azar cada vez que se abre la pantalla (no se anima). Con foto, productos;
  // sin foto, productos y servicios mezclados (sin foto no quiere decir servicio). Precios verosímiles o sin precio.
  const EJEMPLOS = {
    conFoto: [
      'Pan de masa madre, horneado cada mañana. Hogaza grande, 95 pesos.',
      'Aretes de plata hechos a mano, cada par es único. 350 pesos el par.',
      'Café de Veracruz tostado esta semana. Bolsa de 340 g, en grano o molido.',
      'Macetas de barro pintadas a mano, para interior. Desde 180 pesos.',
      'Salsa macha casera, receta de mi abuela. Frasco de 250 g, 120 pesos.',
    ],
    sinFoto: [
      'Estética a domicilio: corte, tinte y peinado. Corte desde 150 pesos, con cita.',
      'Galletas decoradas por pedido, para fiestas y regalos. Docena desde 180 pesos.',
      'Clases de guitarra para principiantes, niños y adultos. 200 pesos la hora.',
      'Jabones artesanales de avena y miel, hechos en casa. 60 pesos cada uno.',
      'Plomería: fugas, instalaciones y drenajes tapados. Atiendo urgencias.',
    ],
  };
  // Datos opcionales: cada chip abre un campito. clave → [chip, ejemplo del campo, cómo se escribe en el encargo].
  const DATOS = {
    precio: ['Precio', 'Ej. 220 pesos', 'Precio'],
    horario: ['Horario', 'Ej. lunes a sábado, de 9 a 6', 'Horario'],
    entrega: ['Entrega o envíos', 'Ej. entrego en el centro, sin costo', 'Entrega o envíos'],
    zona: ['Zona o ciudad', 'Ej. Guadalajara', 'Zona'],
    cita: ['Cita o contacto', 'Ej. solo con cita, por mensaje', 'Citas y contacto'],
  };
  // Tono del anuncio: uno a la vez, se puede quitar. Viaja como deseo del vendedor.
  const TONOS = {
    cercano: ['Cercano', 'Quiero un tono cercano.'],
    elegante: ['Elegante', 'Quiero un tono elegante.'],
    divertido: ['Divertido', 'Quiero un tono divertido.'],
    directo: ['Directo', 'Quiero un tono directo, al grano.'],
    temporada: ['De temporada', 'Quiero un tono de temporada.'],
  };
  const CHIPS = {
    conFoto: ['precio', 'horario', 'entrega', 'zona'],
    sinFoto: ['precio', 'horario', 'entrega', 'zona', 'cita'],
    cambio: [
      ['Precio más grande', 'Que el precio se vea más grande.'], ['Otro fondo', 'Ponle otro fondo.'], ['Más corto', 'Hazlo más corto.'],
    ],
  };

  // ---------- utilidades ----------
  const show = (el, on = true) => { el.hidden = !on; };
  const VISTAS = ['v-codigo', 'v-foto', 'v-videos', 'v-texto', 'v-trabajando', 'v-error', 'v-resultado', 'v-no'];
  // Botón «atrás» del navegador: cada pantalla nueva deja una entrada en el historial y «atrás» regresa un paso dentro de la
  // página (de «Cuéntanos» a la portada sin perder la foto en memoria; de la espera o el resultado, a la portada).
  // «Tus videos» tiene su propia dirección (/videos); todo lo demás vive en «/».
  let vistaActual = null, pasoHist = 0;
  try { pasoHist = history.state?.n || 0; } catch { /* sin historial */ } // tras recargar, la cuenta sigue donde iba
  const enVideos = () => { try { return location.pathname === '/videos'; } catch { return false; } };
  // «Seguir con lo que ya elegiste»: solo con una foto elegida en esta sesión que aún no se mandó, o con texto escrito.
  // El nombre y el logo recordados del negocio no cuentan.
  const hayPendiente = () => !!(estado.foto && !estado.fotoEnviada) || !!String($('in-texto').value || '').trim();
  function pintarBarra() {
    const id = vistaActual, hay = videos.leer().length > 0;
    show($('btn-videos'), hay && id !== 'v-videos' && id !== 'v-codigo');
    show($('btn-nuevo'), !!id && !['v-codigo', 'v-foto', 'v-videos'].includes(id));
    show($('btn-hacer-barra'), id === 'v-foto' || id === 'v-videos');
  }
  function vista(id, { foco = true, historial = true } = {}) {
    if (historial && vistaActual && id !== vistaActual && typeof history.pushState === 'function') { try { history.pushState({ n: ++pasoHist, v: id }, '', id === 'v-videos' ? '/videos' : '/'); } catch { /* sin historial */ } }
    vistaActual = id;
    cerrarEleccion();
    show($('btn-seguir-foto'), id === 'v-foto' && hayPendiente());
    for (const v of VISTAS) show($(v), v === id);
    pintarBarra();
    document.body.classList.toggle('avanzado', ['v-trabajando', 'v-error', 'v-resultado', 'v-no'].includes(id));
    if (foco) {
      const h = $(id).querySelector('h1');
      if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
      const top = ($('r-foto').hidden || id === 'v-foto' || id === 'v-videos' ? $(id) : (id === 'v-texto' ? $('r-foto') : $(id)));
      requestAnimationFrame(() => window.scrollTo({ top: Math.max(0, top.getBoundingClientRect().top + window.scrollY - 76), behavior: 'smooth' }));
    }
  }
  // Elección «con foto / sin foto»: una hoja sobre la pantalla en la que esté. `msg`: aviso dentro de la hoja.
  // Con el servicio cerrado, la portada se ve completa y el código se pide aquí, al querer hacer un anuncio.
  let abrirTrasCodigo = false;
  function abrirEleccion(msg = '') {
    if (estado.requiereCodigo && !codigo.leer()) { abrirTrasCodigo = true; return pedirCodigo(); }
    aviso('e-foto', typeof msg === 'string' ? msg : '');
    show($('op-sin-foto'), estado.servicios);
    show($('hoja'));
    for (const e of document.querySelectorAll('.barra, main, .pie')) e.inert = true;
    $('op-con-foto').focus();
  }
  function cerrarEleccion() {
    if ($('hoja').hidden) return;
    show($('hoja'), false);
    for (const e of document.querySelectorAll('.barra, main, .pie')) e.inert = false;
  }
  function sinFoto() {
    estado.foto = null; estado.sinFoto = true;
    show($('mini-foto'), false); show($('txt-sin-foto'));
    $('btn-cambiar-foto').textContent = 'Poner foto';
    cerrarEleccion();
    pasoTexto();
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
        textarea.dispatchEvent?.(new Event('input'));
      });
      contenedor.appendChild(b);
    }
  }

  // ---- Datos y tono del encargo ----
  // Lo elegido vive aparte de lo que la persona escribe a mano y se recuerda en este teléfono (pev.extras = { datos, tono }).
  // datos: { clave: valor }; una clave presente = chip activo (aunque su campo siga vacío). Al enviar, `componer` lo añade al
  // texto en un renglón aparte, siempre igual («Precio: 220 pesos. Horario: …. Quiero un tono cercano.»), sin tocar lo escrito.
  const extras = { datos: {}, tono: '' };
  const MAX_DATO = 160, DATO_LARGO = new Set(['entrega', 'horario']); // estos dos suelen llevar una frase: campo de dos renglones que crece
  const crecer = (t) => { if (!t.style) return; t.style.height = 'auto'; if (t.scrollHeight) t.style.height = t.scrollHeight + 2 + 'px'; };
  function leerExtras() {
    try {
      const v = JSON.parse(store.get(LS.extras) || 'null');
      ponerExtras(v);
    } catch { /* dato roto: se ignora */ }
  }
  function ponerExtras(v) {
    extras.datos = {}; extras.tono = '';
    if (!v || typeof v !== 'object') return;
    for (const k of Object.keys(DATOS)) if (v.datos && typeof v.datos[k] === 'string') extras.datos[k] = v.datos[k].slice(0, MAX_DATO);
    if (typeof v.tono === 'string' && Object.hasOwn(TONOS, v.tono)) extras.tono = v.tono;
  }
  function guardarExtras() { store.set(LS.extras, Object.keys(extras.datos).length || extras.tono ? JSON.stringify(extras) : null); }
  const clavesDatos = () => CHIPS[estado.sinFoto ? 'sinFoto' : 'conFoto'];
  const mesActual = () => { try { return new Date().toLocaleDateString('es-MX', { month: 'long' }); } catch { return ''; } };
  function componer(mano) {
    const partes = [];
    for (const k of clavesDatos()) {
      let v = String(extras.datos[k] ?? '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '');
      if (!v) continue;
      if (k === 'precio' && /^\d[\d.,]*$/.test(v)) v += ' pesos'; // solo el número: se dice en pesos
      partes.push(`${DATOS[k][2]}: ${v}.`);
    }
    if (extras.tono) { const mes = extras.tono === 'temporada' ? mesActual() : ''; partes.push(mes ? `Quiero un tono de temporada (estamos en ${mes}).` : TONOS[extras.tono][1]); }
    return partes.length ? `${mano}\n${partes.join(' ')}` : mano;
  }
  function pintarDatos(enfocar) {
    const fila = $('chips-datos'), campos = $('campos-datos');
    fila.textContent = ''; campos.textContent = '';
    for (const k of clavesDatos()) {
      const [nombre, ejemplo] = DATOS[k], activo = Object.hasOwn(extras.datos, k);
      const b = el('button', 'chip' + (activo ? ' puesto' : ''), nombre);
      b.type = 'button'; b.setAttribute('aria-pressed', String(activo));
      const alternar = () => {
        if (activo) delete extras.datos[k]; else extras.datos[k] = '';
        guardarExtras(); pintarDatos(activo ? null : k);
      };
      b.addEventListener('click', alternar);
      fila.appendChild(b);
      if (!activo) continue;
      const largo = DATO_LARGO.has(k);
      const caja = el('div', 'dato'), lab = el('label', '', nombre), inp = el(largo ? 'textarea' : 'input'), x = el('button', 'dato-quitar', '✕');
      inp.id = 'dato-' + k; inp.maxLength = MAX_DATO; inp.placeholder = ejemplo; inp.value = extras.datos[k]; inp.autocomplete = 'off';
      if (largo) inp.rows = 2; else inp.type = 'text';
      inp.setAttribute('enterkeyhint', 'next');
      if (k === 'precio') inp.setAttribute('inputmode', 'text');
      lab.htmlFor = inp.id;
      inp.addEventListener('input', () => { extras.datos[k] = inp.value; guardarExtras(); if (largo) crecer(inp); });
      // Enter no envía el encargo ni deja el foco en el aire: pasa al siguiente dato o, si es el último, al botón de hacer el video.
      inp.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.shiftKey) return;
        e.preventDefault();
        const orden = clavesDatos().filter((c) => Object.hasOwn(extras.datos, c)), sig = orden[orden.indexOf(k) + 1];
        (sig ? $('dato-' + sig) : $('btn-enviar')).focus();
      });
      x.type = 'button'; x.setAttribute('aria-label', `Quitar ${nombre.toLowerCase()}`);
      x.addEventListener('click', alternar);
      caja.appendChild(lab); caja.appendChild(inp); caja.appendChild(x);
      campos.appendChild(caja);
      if (largo) crecer(inp);
      if (enfocar === k) inp.focus();
    }
  }
  function pintarTonos() {
    const fila = $('chips-tono');
    fila.textContent = '';
    for (const [k, [nombre]] of Object.entries(TONOS)) {
      const activo = extras.tono === k;
      const b = el('button', 'chip tono' + (activo ? ' puesto' : ''), nombre);
      b.type = 'button'; b.setAttribute('aria-pressed', String(activo));
      b.addEventListener('click', () => { extras.tono = activo ? '' : k; guardarExtras(); pintarTonos(); });
      fila.appendChild(b);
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

  // ¿El navegador puede abrir esa imagen? → { ancho, alto } o null. Sin `Image` (pruebas, navegador raro) no se revisa aquí: lo hace el servidor.
  function medir(url) {
    if (typeof Image === 'undefined') return Promise.resolve({ ancho: Infinity, alto: Infinity });
    return new Promise((res) => { const i = new Image(); i.onload = () => res({ ancho: i.naturalWidth, alto: i.naturalHeight }); i.onerror = () => res(null); i.src = url; });
  }
  // Copia chiquita de la foto (data URL) para volver a pintarla si se recarga la página durante la espera.
  async function miniatura(blob) {
    try {
      const bmp = await createImageBitmap(blob), k = Math.min(1, 240 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
      const url = c.toDataURL('image/jpeg', 0.7);
      return /^data:image\/jpeg;base64,/.test(url) && url.length < 60000 ? url : '';
    } catch { return ''; }
  }

  async function elegirFoto(file) {
    aviso('e-foto', '');
    if (!file) return;
    if (file.type && !file.type.startsWith('image/')) return aviso('e-foto', 'Eso no parece una foto. Elige una imagen de tu galería o toma una con la cámara.');
    const blob = await prepararFoto(file);
    if (blob.size > 12 * 1024 * 1024) return aviso('e-foto', 'La foto pesa demasiado. Prueba con otra o tómale una nueva.');
    const url = URL.createObjectURL(blob), m = await medir(url);
    if (!m || m.ancho < 200 || m.alto < 200) {
      URL.revokeObjectURL(url); $('in-foto').value = '';
      return aviso('e-foto', m ? 'La foto es muy chiquita. Toma una más grande, donde se vea completo lo que vendes.' : 'No pudimos abrir esa foto. Prueba con otra, o tómale una captura de pantalla y sube la captura.');
    }
    if (estado.fotoUrl) URL.revokeObjectURL(estado.fotoUrl);
    estado.foto = blob; estado.sinFoto = false; estado.fotoEnviada = false; estado.fotoUrl = url; estado.mini = '';
    miniatura(blob).then((u) => { if (estado.foto === blob) estado.mini = u; });
    $('mini-foto').src = estado.fotoUrl; show($('mini-foto')); show($('txt-sin-foto'), false);
    $('btn-cambiar-foto').textContent = 'Cambiar foto';
    cerrarEleccion();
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
    $('l-logo').textContent = hay ? 'Cambiar logo' : 'Subir logo';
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
    const url = await prepararLogo(file), m = url ? await medir(url) : null;
    if (!m) return aviso('e-logo', 'No pudimos abrir ese logo. Prueba con otra imagen, o sigue sin logo.');
    if (m.ancho < 24 || m.alto < 24) return aviso('e-logo', 'El logo es muy chiquito y se vería borroso. Sube uno más grande, o sigue sin logo.');
    negocio.logo = url; pintarLogo(); guardarNegocio();
  }
  function logoComoArchivo() {
    const m = /^data:(image\/[a-z]+);base64,(.*)$/.exec(negocio.logo || '');
    if (!m) return null;
    try { const bin = atob(m[2]), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new Blob([bytes], { type: m[1] }); } catch { return null; }
  }

  function pasoTexto({ historial = true } = {}) {
    show($('r-foto')); show($('r-texto'), false); show($('r-cambio'), false);
    const lista = EJEMPLOS[estado.sinFoto ? 'sinFoto' : 'conFoto'];
    $('t-texto').textContent = estado.sinFoto ? 'Cuéntanos de tu negocio' : 'Cuéntanos qué vendes';
    $('p-texto').textContent = estado.sinFoto ? 'Qué vendes o qué servicio das, y qué lo hace especial.' : 'Qué es y qué lo hace especial.';
    $('in-texto').placeholder = 'Por ejemplo: ' + lista[Math.floor(Math.random() * lista.length)];
    for (const k of Object.keys(extras.datos)) if (!clavesDatos().includes(k)) delete extras.datos[k]; // un dato que esta pantalla no ofrece no viaja a escondidas
    pintarDatos(); pintarTonos(); contar($('in-texto'), $('c-texto'));
    vista('v-texto', { historial });
  }
  // Aviso cuando el texto se acerca a su máximo o llega a él (el campo ya no deja escribir más y sin aviso parece trabado).
  function contar(campo, donde) {
    const n = campo.value.length, max = campo.maxLength > 0 ? campo.maxLength : +campo.getAttribute('maxlength') || 0;
    const cerca = max && n >= max - 100;
    donde.textContent = !cerca ? '' : n >= max ? `Llegaste al máximo de ${max} letras. Deja lo más importante.` : `Llevas ${n} de ${max} letras.`;
    show(donde, !!cerca);
  }

  // ---------- 2. enviar ----------
  async function enviar(ev) {
    ev.preventDefault();
    const mano = $('in-texto').value.trim();
    if (mano.length < 8) { aviso('e-texto', 'Cuéntanos un poquito más: qué vendes y qué lo hace especial.'); $('in-texto').focus(); return; }
    const texto = componer(mano);
    if (!estado.foto && !(estado.sinFoto && estado.servicios)) { abrirEleccion(estado.servicios ? 'Elige cómo quieres tu anuncio. Tu texto no se pierde.' : 'Nos falta la foto. Tómala o elígela de tu galería; tu texto no se pierde.'); return; }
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
      const headers = {}; const cod = codigo.leer(); if (cod) headers['X-Access-Code'] = cod;
      const { id, token } = await api('/api/jobs', { method: 'POST', body: fd, headers });
      llave.guardar(id, token);
      videos.poner(id, { token: token || '', titulo: mano.replace(/\s+/g, ' ').slice(0, 60), fecha: Date.now(), poster: '', estado: 'haciendo', texto: mano, encargo: texto, datos: { ...extras.datos }, tono: extras.tono, sinFoto: !estado.foto });
      mini.poner(id, estado.foto ? estado.mini : '');
      estado.fotoEnviada = true;
      $('txt-encargo').textContent = texto; show($('r-texto'));
      seguir(id);
    } catch (e) {
      if (e.status === 401) { const tenia = !!codigo.leer(); codigo.poner(null); volverATexto = true; pedirCodigo(tenia ? 'Ese código ya no es válido. Escribe el que te dimos y seguimos donde ibas.' : ''); return; }
      aviso('e-texto', e.message);
    } finally { btn.disabled = false; btn.textContent = 'Hacer mi video'; }
  }

  // ---------- 3. trabajando ----------
  // `buscando`: no hay conexión y ese video ya estaba terminado; no se dice «ya lo estamos haciendo».
  function seguir(id, { retomando = false, buscando = false } = {}) {
    estado.jobId = id; estado.notas = 0; estado.resultado = null; estado.buscando = buscando;
    $('t-trabajando').textContent = buscando ? 'Tu video ya está hecho' : 'Ya estamos haciendo tu video';
    show($('equipo-cabeza'), !buscando); show($('leyenda'), !buscando);
    store.set(LS.job, id);
    for (const it of estado.items) if (it.blob) URL.revokeObjectURL(it.blob);
    estado.items = []; estado.miembros = new Map();
    $('lista-pasos').textContent = ''; $('equipo').textContent = ''; show($('t-piezas'), false);
    $('paso-actual-txt').textContent = 'En un momento empezamos…';
    show($('paso-actual'));
    estado.inicio = Date.now(); estado.enCola = false;
    pintarReloj(0);
    vista('v-trabajando', { foco: !retomando });
    clearInterval(estado.reloj);
    estado.reloj = setInterval(() => pintarReloj(estado.enCola ? 0 : Math.round((Date.now() - estado.inicio) / 1000)), 1000);
    navigator.wakeLock?.request('screen').then((w) => { estado.wake = w; }).catch(() => {});
    consultar();
  }

  function pintarReloj(seg) {
    const pct = Math.min(95, Math.round((1 - Math.exp(-seg / 70)) * 100));
    $('avance-relleno').style.width = pct + '%';
    $('avance').setAttribute('aria-valuenow', String(pct));
    $('tiempo').textContent = estado.enCola ? 'En fila' : `Llevamos ${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, '0')}`;
    $('p-espera').textContent = estado.buscando ? 'No hay conexión para mostrártelo. En cuanto vuelva la señal, aparece aquí.'
      : seg > 240 ? 'Está tardando más de lo normal. Seguimos; no cierres esta pantalla.'
      : 'Tarda unos 3 minutos. Deja esta pantalla abierta.';
  }

  // ---- La pantalla de espera: quién trabaja (equipo) y las piezas que van saliendo (lista-pasos) ----
  // El servidor manda `equipo` [{ agente, nombre, tipo }] (el `tipo` es un dato del servidor; aquí no se muestra) y `pasos`: avisos { tipo:'paso', texto, agente? } y notas
  // { tipo:'nota', agente, nombre, titulo, detalle?, ok, guion?, imagen?, veredicto?, revisa?, comparacion?, t }.
  const ESTADOS = { esperando: ['', 'esperando'], trabajando: ['', 'trabajando'], listo: ['✓', 'listo'], rechazo: ['↻', 'corrigió algo'] };
  // Un rechazo es el equipo cuidando el anuncio, no una falla del video: se cuenta como una corrección, con nuestras palabras.
  const RECHAZO = {
    fidelidad: 'Rechazamos este intento porque cambiaba tu artículo; usamos tu foto real.',
    hechos: 'Detuvimos este texto porque decía algo que tú no nos dijiste.',
    escucha: 'Descartamos esta toma porque no decía lo que habíamos revisado. Grabamos otra.',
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
      if (p.parcial && p.ok) continue; // revisión temprana (solo el recorte de la foto): su trabajo de verdad viene al final
      // Un intento que no pasó la revisión no se le cuenta al cliente: solo ve que ese integrante sigue trabajando.
      m.estado = p.veredicto === 'rechazado' ? 'trabajando' : 'listo';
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
      v.txt.textContent = conRechazo ? `listo · corrigió ${m.rechazos} ${m.rechazos === 1 ? 'cosa' : 'cosas'}` : ESTADOS[m.estado][1];
    }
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
    li.appendChild(el('span', 'marca-ok', n.ok && !rechazo ? '✓' : '↻'));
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
    const notas = job.pasos.filter((p) => p.tipo === 'nota' && p.veredicto !== 'rechazado'); // los intentos descartados se rehacen por dentro, sin mostrarse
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
      if (e.status === 404 || e.status === 400) { videos.cambiar(id, { estado: 'caduco' }); olvidarTrabajo(); return terminar('error', 'Ese video ya se borró: los guardamos un día. Tu texto sigue aquí.'); }
      fallos++;
      if (fallos === 3) $('paso-actual-txt').textContent = 'Se fue la señal un momento. Seguimos intentando; tu video no se pierde…';
      estado.timer = setTimeout(consultar, 3000);
      return;
    }
    if (id !== estado.jobId) return;
    estado.version = job.version || 0; estado.conFoto = job.con_foto !== false;
    if (estado.buscando) { estado.buscando = false; $('t-trabajando').textContent = 'Ya estamos haciendo tu video'; show($('equipo-cabeza')); show($('leyenda')); }
    if (job.status === 'trabajando' && typeof job.segundos === 'number') estado.inicio = Date.now() - job.segundos * 1000;
    estado.enCola = job.status === 'en_cola'; // en fila el reloj no corre: empieza cuando nos toca
    if (estado.enCola) { estado.inicio = Date.now(); pintarReloj(0); }
    pintarPasos(job);
    if (job.status === 'en_cola' || job.status === 'trabajando') { estado.timer = setTimeout(consultar, 2000); return; }
    if (job.status === 'listo') return terminar('listo', job);
    if (job.status === 'no_entregable') return terminar('no', job);
    terminar('error', job.error || 'Algo falló mientras hacíamos tu video. Inténtalo otra vez.');
  }

  function terminar(tipo, dato) {
    clearTimeout(estado.timer); clearInterval(estado.reloj);
    estado.wake?.release?.().catch(() => {}); estado.wake = null;
    // Sin video que volver a abrir, no se queda en «Tus videos» (el que el servidor ya borró sí: ahí se dice y se puede quitar).
    if (tipo === 'error') { $('p-error').textContent = dato; if (videos.de(estado.jobId)?.estado === 'haciendo') videos.quitar(estado.jobId); olvidarTrabajo(); vista('v-error'); return; }
    if (tipo === 'no') { videos.quitar(estado.jobId); pintarNoEntregable(dato.resultado); vista('v-no'); return; }
    pintarResultado(dato.resultado);
    vista('v-resultado');
    if (document.hidden && !dato.resultado.cambio_fallido) document.title = '✓ Tu video está listo — ' + TITULO;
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
    // El aviso se enseña una vez por intento: al reabrir el video ya no vuelve a salir (se recuerda en este teléfono).
    const marca = `${estado.jobId}:${estado.version || 0}`, f = r.cambio_fallido && store.get(LS.avisado) !== marca ? r.cambio_fallido : null;
    if (f) store.set(LS.avisado, marca);
    $('t-resultado').textContent = f ? 'Tu video sigue aquí' : 'Tu video está listo';
    aviso('aviso-cambio', f ? `${f.aviso || 'No pudimos hacer ese cambio; aquí sigue tu video anterior.'}${f.motivo ? ' ' + f.motivo : ''} Puedes pedir otro cambio.` : '');
    const v = $('video');
    v.poster = r.video.poster; v.src = r.video.url; v.load();
    show($('nota-personaje'), r.plantilla === 'ugc' || r.plantilla === 'presentador');
    $('btn-descargar').href = r.video.url + '&descargar=1';
    prepararCompartir(r.video.url);
    const p = r.publicacion || {};
    const m = $('txt-market'); m.textContent = '';
    m.appendChild(el('b', '', p.titulo || '')); m.appendChild(document.createTextNode(p.descripcion || ''));
    // El encargo de este video ya se entregó: su texto deja de ser un borrador pendiente.
    const hecho = videos.de(estado.jobId);
    if (hecho && hecho.texto && hecho.texto === String($('in-texto').value || '').trim()) { $('in-texto').value = ''; store.set(LS.borrador, null); }
    // Queda en «Tus videos» de este teléfono (también un video de antes de que existiera la lista).
    if (estado.jobId) videos.poner(estado.jobId, { estado: 'listo', poster: r.video.poster, ...(p.titulo ? { titulo: String(p.titulo).slice(0, 80) } : {}) }, { token: llave.de(estado.jobId) || '', titulo: 'Tu video', fecha: Date.now(), texto: '' });

    const tips = $('lista-tips'); tips.textContent = '';
    for (const s of r.sugerencias || []) {
      const li = el('li');
      li.appendChild(el('span', 'tip', s.tip));
      if (s.why) li.appendChild(el('span', 'why', s.why));
      tips.appendChild(li);
    }
    show($('panel-tips'), (r.sugerencias || []).length > 0);

    pintarBitacora($('lista-bitacora'), r.bitacora);
    const dec = $('lista-decisiones'); dec.textContent = '';
    for (const d of r.decisiones || []) dec.appendChild(el('li', '', d));
    show($('bloque-decisiones'), (r.decisiones || []).length > 0);

    cerrarCambio(); show($('btn-mismo-texto'), false);
    $('in-cambio').value = '';
    pintarChips($('chips-cambio'), CHIPS.cambio, $('in-cambio')); // ningún chip se queda marcado de la vez anterior
    show($('btn-cambiar'));
  }
  function cerrarCambio() { show($('f-cambio'), false); aviso('e-cambio', ''); $('btn-cambiar').setAttribute('aria-expanded', 'false'); }

  // Compartir el MP4 con la hoja del teléfono (la persona elige la app). Solo en teléfono o tableta y si el navegador puede
  // compartir archivos; si no, «Descargar el video» sigue siendo el botón principal. El archivo se baja por adelantado: al tocar
  // el botón ya debe estar listo, porque el teléfono solo deja compartir justo después del toque.
  const compartir = { url: '', archivo: null, promesa: null };
  function puedeCompartir() {
    try { return typeof navigator.canShare === 'function' && typeof File === 'function' && !!window.matchMedia?.('(pointer: coarse)').matches && navigator.canShare({ files: [new File([''], 'mi-anuncio.mp4', { type: 'video/mp4' })] }); }
    catch { return false; }
  }
  function prepararCompartir(url) {
    const si = puedeCompartir(), b = $('btn-compartir'), d = $('btn-descargar');
    show(b, si);
    d.className = si ? 'btn secundario grande' : 'btn primario grande';
    if (!si || compartir.url === url) return;
    compartir.url = url; compartir.archivo = null;
    compartir.promesa = fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('sin video')))).then((blob) => { if (compartir.url === url) compartir.archivo = new File([blob], 'mi-anuncio.mp4', { type: 'video/mp4' }); });
    compartir.promesa.catch(() => { if (compartir.url === url) compartir.url = ''; }); // se reintenta al tocar
  }
  async function compartirVideo() {
    const b = $('btn-compartir'), r = estado.resultado;
    if (!r?.video) return;
    if (!compartir.archivo) {
      // Aún bajando: se espera y se pide otro toque (el permiso de compartir del primero ya pudo vencer).
      b.disabled = true;
      try { if (!compartir.url) prepararCompartir(r.video.url); await compartir.promesa; tostada('Ya está listo. Toca «Compartir mi video» otra vez.'); }
      catch { tostada('No pudimos preparar el video para compartirlo. Descárgalo y súbelo desde tu galería.'); }
      finally { b.disabled = false; }
      return;
    }
    try { await navigator.share({ files: [compartir.archivo] }); }
    catch (e) { if (e?.name !== 'AbortError') tostada('No se pudo compartir desde aquí. Descarga el video y súbelo desde tu galería.'); }
  }

  function pintarNoEntregable(r) {
    estado.resultado = r;
    const conFoto = estado.conFoto !== false;
    $('p-no-motivo').textContent = r.motivo || 'El video no pasó nuestra revisión y preferimos no entregártelo así.';
    $('p-no-hacer').textContent = r.que_hacer || (conFoto ? 'Toma otra foto con buena luz y vuelve a intentarlo.' : 'Vuelve a intentarlo en un momento.');
    $('btn-no-reintentar').textContent = conFoto ? 'Intentar con otra foto' : 'Intentar otra vez';
    pintarBitacora($('lista-bitacora-no'), r.bitacora);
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
      await api(`/api/jobs/${estado.jobId}/cambio`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(codigo.leer() ? { 'X-Access-Code': codigo.leer() } : {}), ...(token ? { 'X-Owner-Token': token } : {}) }, body: JSON.stringify({ texto }) });
      $('video').pause(); cerrarCambio();
      $('txt-cambio').textContent = 'Cámbiale esto: ' + texto; show($('r-cambio'));
      seguir(estado.jobId);
    } catch (e) {
      // El servidor ya borró el video (los guarda un día): no hay nada que cambiar, pero el encargo sigue en este teléfono.
      if (e.status === 404) { videos.cambiar(estado.jobId, { estado: 'caduco' }); aviso('e-cambio', 'Ese video ya se borró: los guardamos un día. Tu texto sigue aquí.'); show($('btn-mismo-texto')); }
      else aviso('e-cambio', e.message);
    }
    finally { btn.disabled = false; }
  }

  // «Empezar de nuevo con el mismo texto»: vuelve a la pantalla de contar con el encargo de ese video (lo guardado en «Tus videos»;
  // si no hay, lo que siga escrito). La foto solo se pide otra vez si ya no está en memoria.
  function mismoTexto() {
    const v = videos.de(estado.jobId);
    if (v && v.texto) { $('in-texto').value = v.texto; store.set(LS.borrador, v.texto); ponerExtras(v); guardarExtras(); }
    const sinFoto = v ? !!v.sinFoto : estado.sinFoto;
    dejarDeSeguir(); olvidarTrabajo();
    $('video').pause?.(); $('video').removeAttribute('src');
    show($('r-texto'), false); show($('r-cambio'), false);
    if (sinFoto && estado.servicios) { estado.foto = null; estado.sinFoto = true; show($('mini-foto'), false); show($('txt-sin-foto')); $('btn-cambiar-foto').textContent = 'Poner foto'; return pasoTexto(); }
    if (estado.foto) return pasoTexto();
    show($('r-foto'), false); $('in-foto').value = '';
    vista('v-foto');
    abrirEleccion('Tu texto sigue aquí. Elige otra vez la foto.');
  }

  // ---------- tus videos ----------
  const fechaCorta = (ms) => { try { return new Date(ms).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
  function pintarVideos() {
    const lista = videos.leer(), ul = $('lista-videos');
    ul.textContent = '';
    for (const v of lista) {
      const caduco = v.estado === 'caduco';
      const li = el('li', 'video-item' + (caduco ? ' caduco' : '')), abrir = el('button', 'video-abrir'), mini = el('span', 'video-mini'), txt = el('span', 'video-txt');
      abrir.type = 'button';
      if (!caduco && v.estado === 'listo' && /^\/files\/[a-f0-9]{24}\/video\.jpg(\?v=\d+(&r=\d+)?)?$/.test(String(v.poster || ''))) {
        const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = v.poster;
        img.addEventListener('error', () => show(img, false));
        mini.appendChild(img);
      }
      mini.setAttribute('aria-hidden', 'true');
      txt.appendChild(el('strong', '', v.titulo || 'Tu video'));
      if (v.fecha) txt.appendChild(el('span', 'video-fecha', fechaCorta(v.fecha)));
      txt.appendChild(el('span', 'video-estado', caduco ? 'Ya no está disponible' : v.estado === 'haciendo' ? 'Lo estamos haciendo' : 'Listo'));
      abrir.appendChild(mini); abrir.appendChild(txt);
      if (caduco) abrir.disabled = true; else abrir.addEventListener('click', () => abrirVideo(v.id));
      li.appendChild(abrir);
      if (caduco) { const q = el('button', 'enlace', 'Quitar de la lista'); q.type = 'button'; q.addEventListener('click', () => videos.quitar(v.id)); li.appendChild(q); }
      ul.appendChild(li);
    }
    show($('videos-vacio'), lista.length === 0);
    $('p-videos').textContent = lista.length ? 'Los guardamos un día. Descarga los que quieras conservar.' : 'Aquí aparecen los videos que hagas.';
    pintarBarra();
  }
  // Los que la lista tiene como «Lo estamos haciendo» se preguntan al servidor mientras la portada o «Tus videos» están a la vista: pueden haber
  // terminado (o fallado) con la página cerrada. El que está en pantalla lo lleva `consultar`.
  let refrescoT;
  async function refrescarHaciendo() {
    clearTimeout(refrescoT);
    const aLaVista = () => !$('v-foto').hidden || !$('v-videos').hidden;
    if (!aLaVista()) return;
    let quedan = 0;
    for (const v of videos.leer()) {
      if (v.estado !== 'haciendo' || v.id === estado.jobId) continue;
      try {
        const job = await api('/api/jobs/' + v.id);
        if (job.status === 'listo' && job.resultado?.video) videos.cambiar(v.id, { estado: 'listo', poster: job.resultado.video.poster, ...(job.resultado.publicacion?.titulo ? { titulo: String(job.resultado.publicacion.titulo).slice(0, 80) } : {}) });
        else if (job.status === 'en_cola' || job.status === 'trabajando') quedan++;
        else videos.quitar(v.id); // terminó sin video
      } catch (e) { if (e.status === 404 || e.status === 400) videos.cambiar(v.id, { estado: 'caduco' }); else quedan++; }
    }
    if (quedan && aLaVista()) refrescoT = setTimeout(refrescarHaciendo, 6000);
  }
  // Deja de consultar el trabajo en pantalla sin olvidarlo: sigue su curso en el servidor y en «Tus videos».
  function dejarDeSeguir() {
    clearTimeout(estado.timer); clearInterval(estado.reloj);
    estado.wake?.release?.().catch(() => {}); estado.wake = null;
    estado.jobId = null; estado.resultado = null;
  }
  // Suelta lo que haya en pantalla (sigue su curso en el servidor y queda en «Tus videos») y limpia las respuestas del chat.
  function soltarPantalla() {
    dejarDeSeguir();
    olvidarTrabajo(); // al recargar no se vuelve a abrir solo
    $('video').pause?.();
    show($('r-foto'), false); show($('r-texto'), false); show($('r-cambio'), false);
    document.title = TITULO;
  }
  function irAVideos({ historial = true } = {}) {
    soltarPantalla();
    pintarVideos();
    vista('v-videos', { historial });
    refrescarHaciendo();
  }
  // La marca de la barra: a la portada desde cualquier pantalla. Solo pregunta si hay un video haciéndose o un texto a medias.
  function irAInicio() {
    if (!$('v-trabajando').hidden && !estado.buscando && !window.confirm('¿Volver al inicio? Tu video se sigue haciendo y queda en «Tus videos».')) return;
    if (!$('v-texto').hidden && $('in-texto').value.trim() && !window.confirm('¿Volver al inicio? Tu texto se queda guardado.')) return;
    if (!$('v-codigo').hidden) return;
    soltarPantalla();
    if ($('v-foto').hidden) vista('v-foto', { foco: false }); else show($('btn-seguir-foto'), hayPendiente());
    window.scrollTo(0, 0);
    refrescarHaciendo();
  }
  let abriendo = false;
  async function abrirVideo(id) {
    const v = videos.de(id); if (!v || abriendo) return;
    abriendo = true;
    let job;
    try { job = await api('/api/jobs/' + id, v.token ? { headers: { 'X-Owner-Token': v.token } } : {}); }
    catch (e) {
      // Solo un 404 dice que el servidor ya lo borró; sin señal o con un fallo temporal el video sigue ahí.
      if (e.status === 404) { videos.cambiar(id, { estado: 'caduco' }); tostada('Ese video ya se borró: los guardamos un día.'); }
      else tostada(e.message);
      return;
    } finally { abriendo = false; }
    dejarDeSeguir();
    show($('r-foto'), false); show($('r-cambio'), false);
    $('txt-encargo').textContent = v.encargo || v.texto || ''; show($('r-texto'), !!(v.encargo || v.texto));
    if (job.status === 'en_cola' || job.status === 'trabajando') { if (v.token) llave.guardar(id, v.token); return seguir(id); }
    estado.jobId = id; estado.version = job.version || 0; estado.conFoto = job.con_foto !== false;
    if (job.status === 'listo') { store.set(LS.job, id); if (v.token) llave.guardar(id, v.token); pintarResultado(job.resultado); return vista('v-resultado'); }
    // Terminó sin video (error o no entregable): no hay nada que abrir.
    videos.quitar(id); estado.jobId = null;
    tostada('Ese video no se pudo terminar. Lo quitamos de tu lista.');
  }
  // Un video con más de un día en la lista puede ya no existir: se pregunta una vez al abrir la página para decirlo sin que lo toquen.
  function revisarViejos() {
    for (const v of videos.leer()) {
      if (v.estado === 'caduco' || !v.fecha || Date.now() - v.fecha < DIA) continue;
      api('/api/jobs/' + v.id).catch((e) => { if (e.status === 404) videos.cambiar(v.id, { estado: 'caduco' }); });
    }
  }

  // ---------- inicio y navegación ----------
  function empezarDeNuevo({ conservarTexto = false } = {}) {
    dejarDeSeguir();
    olvidarTrabajo();
    $('video').pause?.(); $('video').removeAttribute('src');
    if (!conservarTexto) {
      $('in-texto').value = ''; store.set(LS.borrador, null); ponerExtras(null); guardarExtras();
      if (estado.fotoUrl) URL.revokeObjectURL(estado.fotoUrl);
      estado.foto = null; estado.fotoUrl = null; estado.sinFoto = false; // empezar otro es empezar de cero: nada «ya elegido»
    }
    show($('r-foto'), false); show($('r-texto'), false); show($('r-cambio'), false);
    $('in-foto').value = '';
    document.title = TITULO;
    vista('v-foto');
    refrescarHaciendo();
  }

  function alNavegar(e) {
    const n = e.state?.n || 0, atras = n < pasoHist;
    pasoHist = n;
    if (!$('hoja').hidden) cerrarEleccion();
    if (!$('v-codigo').hidden) return;
    if (e.state?.v === 'v-videos' || (!e.state && enVideos())) return irAVideos({ historial: false }); // esa entrada del historial es /videos
    if (!atras) { // «adelante»: solo se puede volver a «Cuéntanos» si la foto sigue en memoria
      if (e.state?.v === 'v-texto' && !$('v-foto').hidden && (estado.foto || (estado.sinFoto && estado.servicios))) { pasoTexto({ historial: false }); }
      else if (!$('v-videos').hidden) vista('v-foto', { foco: false, historial: false }); // esa entrada ya no es /videos
      return;
    }
    if (!$('v-foto').hidden) return;
    if (!$('v-texto').hidden) { show($('r-foto'), false); show($('r-texto'), false); show($('r-cambio'), false); vista('v-foto', { historial: false }); return; }
    // De la espera, el resultado o un aviso: a la portada. El video sigue su curso y queda en «Tus videos».
    dejarDeSeguir(); olvidarTrabajo();
    $('video').pause?.();
    show($('r-foto'), false); show($('r-texto'), false); show($('r-cambio'), false);
    vista('v-foto', { historial: false });
    refrescarHaciendo();
  }

  function reintentar() {
    // Vuelve al texto con lo que ya había; si la foto sigue en memoria no hay que tomarla otra vez.
    show($('r-texto'), false); show($('r-cambio'), false);
    if (estado.foto || (estado.sinFoto && estado.servicios)) pasoTexto();
    else empezarDeNuevo({ conservarTexto: true });
  }

  let volverATexto = false; // el código falló al enviar: con el bueno se regresa a «Cuéntanos», con la foto que ya estaba
  function pedirCodigo(msg = '') { vista('v-codigo'); aviso('e-codigo', msg); $('in-codigo').focus(); }

  // Los videos de ejemplo de la portada solo corren mientras se ven; con «reducir movimiento» o ahorro de datos se quedan en su imagen, con controles.
  // Sonido: cada tarjeta tiene su bocina y el antes y después su «Escuchar». Al tocar, ese video se reinicia y suena una
  // vez y los demás se detienen; otro toque, o que termine o salga de la vista, lo regresa al silencio y los que se ven vuelven a correr.
  let callarEjemplos = () => {};
  function ejemplos() {
    const vids = [...document.querySelectorAll('.abanico video, .despues video')];
    const quieto = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData;
    const auto = !quieto && 'IntersectionObserver' in window;
    const visibles = new Set();
    let voz = null, btnVoz = null; // el video que suena y su botón
    // El botón dice lo que hace al tocarlo: «Escuchar» en silencio, «Silenciar» mientras suena.
    const rotular = (b, suena) => {
      b.setAttribute('aria-pressed', String(suena));
      if (b.id === 'btn-escuchar') b.textContent = suena ? 'Silenciar' : 'Escuchar';
      else b.setAttribute('aria-label', suena ? 'Silenciar este anuncio' : 'Escuchar este anuncio');
    };
    callarEjemplos = callar;
    function callar() {
      if (!voz) return;
      const v = voz;
      rotular(btnVoz, false); voz = null; btnVoz = null;
      v.muted = true; v.loop = true;
      if (!auto) { v.pause(); return; }
      for (const x of vids) { if (visibles.has(x)) x.play().catch(() => {}); else x.pause(); }
    }
    function sonar(btn, v) {
      if (voz === v) return callar();
      callar();
      voz = v; btnVoz = btn;
      rotular(btn, true);
      for (const x of vids) if (x !== v) x.pause();
      v.muted = false; v.loop = false; // con sonido se oye una vez, no en bucle
      try { v.currentTime = 0; } catch { /* aún sin datos: empieza desde el principio de todos modos */ }
      v.play().catch(() => { if (voz === v) callar(); });
    }
    const pares = [[$('btn-escuchar'), $('video-despues')], ...[...document.querySelectorAll('.abanico .bocina')].map((b) => [b, b.closest('.tarjeta').querySelector('video')])];
    for (const [b, v] of pares) {
      b.addEventListener('click', () => sonar(b, v));
      v.addEventListener('ended', () => { if (voz === v) callar(); });
      v.addEventListener('volumechange', () => { if (voz === v && v.muted) callar(); }); // lo silenciaron desde los controles del video
    }
    if (!auto) { for (const v of vids) v.controls = true; return; }
    const io = new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (e.isIntersecting) visibles.add(e.target); else visibles.delete(e.target);
        if (voz) { if (e.target === voz && !e.isIntersecting) callar(); continue; } // mientras suena, los demás siguen detenidos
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
    for (const id of ['btn-hacer', 'btn-hacer-barra', 'btn-hacer-cierre', 'btn-hacer-videos']) $(id).addEventListener('click', () => abrirEleccion());
    $('op-sin-foto').addEventListener('click', sinFoto);
    $('btn-cerrar-hoja').addEventListener('click', cerrarEleccion);
    $('hoja').addEventListener('click', (e) => { if (e.target === $('hoja')) cerrarEleccion(); });
    $('btn-cambiar-foto').addEventListener('click', () => { $('in-foto').value = ''; abrirEleccion(); });
    $('marca').addEventListener('click', (e) => { e.preventDefault(); irAInicio(); });
    for (const l of document.querySelectorAll('label[for="in-foto"][tabindex]')) l.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('in-foto').click(); } });
    $('f-texto').addEventListener('submit', enviar);
    $('in-texto').addEventListener('input', () => { store.set(LS.borrador, $('in-texto').value); aviso('e-texto', ''); contar($('in-texto'), $('c-texto')); });
    $('in-cambio').addEventListener('input', () => { aviso('e-cambio', ''); contar($('in-cambio'), $('c-cambio')); });
    $('btn-seguir-foto').addEventListener('click', () => { if (estado.foto || (estado.sinFoto && estado.servicios)) pasoTexto(); else abrirEleccion(); });
    $('btn-compartir').addEventListener('click', compartirVideo);
    window.addEventListener('popstate', alNavegar);
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      callarEjemplos();
      if (!$('hoja').hidden) return cerrarEleccion();
      if (!$('v-resultado').hidden && !$('f-cambio').hidden) { cerrarCambio(); $('btn-cambiar').focus(); }
    });
    $('in-negocio').addEventListener('change', guardarNegocio);
    $('in-logo').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; return elegirLogo(f); });
    $('l-logo').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('in-logo').click(); } });
    $('btn-quitar-logo').addEventListener('click', () => { negocio.logo = ''; aviso('e-logo', ''); pintarLogo(); guardarNegocio(); });
    const recordado = leerNegocio();
    if (recordado) $('in-negocio').value = negocio.nombre;
    show($('negocio-recordado'), recordado); aviso('e-logo', '');
    pintarLogo();
    $('btn-nuevo').addEventListener('click', () => {
      // Lo que está en «Tus videos» no se pierde; solo se avisa si se deja uno a medias o si este teléfono no pudo guardarlo.
      const enCurso = !$('v-trabajando').hidden || !$('v-resultado').hidden, guardado = !!videos.de(estado.jobId);
      if (enCurso && !guardado && !window.confirm('¿Empezar otro video? El que tienes aquí ya no se va a mostrar.')) return;
      if (!$('v-texto').hidden && $('in-texto').value.trim() && !window.confirm('¿Empezar otro? Se borra lo que llevas escrito.')) return;
      if (guardado && !$('v-trabajando').hidden && !window.confirm('¿Empezar otro? El que estamos haciendo queda en «Tus videos».')) return;
      empezarDeNuevo();
    });
    $('btn-reintentar').addEventListener('click', reintentar);
    $('btn-no-reintentar').addEventListener('click', () => { const conFoto = estado.conFoto !== false; empezarDeNuevo({ conservarTexto: true }); if (conFoto) abrirEleccion(); });
    $('btn-mismo-texto').addEventListener('click', mismoTexto);
    $('btn-videos').addEventListener('click', (e) => { e.preventDefault(); irAVideos(); });
    $('btn-cambiar').addEventListener('click', () => { show($('f-cambio')); $('btn-cambiar').setAttribute('aria-expanded', 'true'); $('in-cambio').focus(); });
    $('f-cambio').addEventListener('submit', pedirCambio);
    pintarChips($('chips-cambio'), CHIPS.cambio, $('in-cambio'));
    document.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-copiar]'); if (!b || !estado.resultado) return;
      const p = estado.resultado.publicacion || {};
      const texto = `${p.titulo || ''}\n\n${p.descripcion || ''}`.trim();
      const ok = await copiar(texto);
      tostada(ok ? 'Copiado. Ya lo puedes pegar.' : 'No se pudo copiar. Mantén el dedo sobre el texto y elige «Copiar».');
    });
    $('f-codigo').addEventListener('submit', async (e) => {
      e.preventDefault();
      const escrito = $('in-codigo').value.trim();
      if (!escrito) return aviso('e-codigo', 'Escribe tu código de acceso.');
      try {
        await api('/api/acceso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: escrito }) });
        codigo.poner(escrito); aviso('e-codigo', '');
        const seguir = volverATexto && (estado.foto || (estado.sinFoto && estado.servicios)); volverATexto = false;
        if (seguir) pasoTexto(); else if (enVideos()) irAVideos({ historial: false }); else { vista('v-foto'); if (abrirTrasCodigo) { abrirTrasCodigo = false; abrirEleccion(); } }
      } catch (err) { aviso('e-codigo', err.message); }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      document.title = TITULO;
      if (estado.jobId && !estado.resultado && !$('v-trabajando').hidden) consultar();
    });

    const borrador = store.get(LS.borrador); if (borrador) $('in-texto').value = borrador;
    leerExtras();
    pintarVideos();

    let salud = {};
    try { salud = await api('/api/health'); } catch { /* sin red: se muestra la primera pantalla igual */ }
    estado.servicios = !!salud.servicios;
    show($('op-sin-foto'), estado.servicios);
    show($('sello-simulado'), !!salud.simulado);
    estado.requiereCodigo = !!salud.requiere_codigo;

    // En /videos se abre la lista (lo que estuviera en camino sigue ahí, en la lista).
    if (enVideos()) {
      revisarViejos();
      if (salud.requiere_codigo && !codigo.leer()) return pedirCodigo();
      return irAVideos({ historial: false });
    }
    // ¿Había un video en camino o ya terminado? Se retoma.
    let previo = store.get(LS.job);
    if (previo && !ES_ID.test(previo)) { olvidarTrabajo(); previo = null; } // un dato roto no deja la página consultando para siempre
    if (previo) {
      // Lo que la persona mandó se vuelve a pintar: su foto (la miniatura de esta pestaña) y su encargo.
      const repintar = () => {
        const v = videos.de(previo), m = mini.leer(previo);
        if (m) { $('mini-foto').src = m; show($('mini-foto')); show($('txt-sin-foto'), false); show($('r-foto')); }
        else if (v?.sinFoto) { show($('mini-foto'), false); show($('txt-sin-foto')); show($('r-foto')); }
        if (v && (v.encargo || v.texto)) { $('txt-encargo').textContent = v.encargo || v.texto; show($('r-texto')); }
      };
      try {
        const job = await api('/api/jobs/' + previo);
        estado.jobId = previo; estado.version = job.version || 0; estado.conFoto = job.con_foto !== false;
        if (job.status === 'listo') { pintarResultado(job.resultado); vista('v-resultado', { foco: false }); return; }
        if (job.status === 'no_entregable') { pintarNoEntregable(job.resultado); vista('v-no', { foco: false }); return; }
        if (job.status === 'en_cola' || job.status === 'trabajando') { repintar(); seguir(previo, { retomando: true }); return; }
        olvidarTrabajo(); // terminó en error: no hay nada que retomar
      } catch (e) {
        // Solo un 404 (o un 400: ese ID no vale) significa que el trabajo ya no existe. Sin red o con un fallo temporal del
        // servidor (5xx) el trabajo sigue ahí: se conserva su ID y se sigue consultando hasta que el servidor conteste.
        if (e.status === 404 || e.status === 400) { videos.cambiar(previo, { estado: 'caduco' }); olvidarTrabajo(); }
        else {
          const hecho = videos.de(previo)?.estado === 'listo';
          if (!hecho) repintar();
          seguir(previo, { retomando: true, buscando: hecho });
          $('paso-actual-txt').textContent = hecho ? 'Sin conexión. Seguimos intentando…' : 'No pudimos conectar para ver cómo va tu video. Seguimos intentando; no se pierde…';
          return;
        }
      }
    }
    revisarViejos(); refrescarHaciendo();
    vista('v-foto', { foco: false });
  }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
  arrancar();
})();

// Señales anónimas de uso (cuántas visitas, descargas, copias). No mandan texto, foto ni datos personales:
// solo el tipo de acción y un identificador al azar de este navegador. Si fallan, no pasa nada.
(() => {
  'use strict';
  if (location.protocol === 'file:') return;
  let visita = '';
  try {
    visita = localStorage.getItem('pev.visita') || '';
    if (!/^[a-z0-9]{8,40}$/.test(visita)) {
      visita = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
      localStorage.setItem('pev.visita', visita);
    }
  } catch { /* sin almacenamiento: va sin identificador */ }
  const mandar = (tipo) => {
    try {
      const cuerpo = JSON.stringify({ tipo, visita, origen: tipo === 'visita' ? document.referrer : '' });
      fetch('/api/evento', { method: 'POST', headers: { 'content-type': 'application/json' }, body: cuerpo, keepalive: true }).catch(() => {});
    } catch { /* nunca estorba */ }
  };
  const POR_BOTON = { 'btn-enviar': 'envio', 'btn-descargar': 'descarga', 'btn-compartir': 'compartir', 'btn-copiar': 'copia', 'btn-cambiar': 'cambio', 'btn-videos': 'tus_videos' };
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('button, a') : null;
    if (!b) return;
    if (POR_BOTON[b.id]) mandar(POR_BOTON[b.id]);
    else if (b.classList && b.classList.contains('bocina')) mandar('escuchar_ejemplo');
  }, true);
  mandar('visita');
})();
