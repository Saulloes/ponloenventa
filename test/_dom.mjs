// DOM mínimo para probar web/app.js y deska/*/app.js sin navegador: elementos por id, eventos, texto y relojes controlados.
// No es un navegador: solo lo que esos dos archivos usan. Los relojes NO corren solos; la prueba decide cuándo (tick).
import { readFileSync } from 'node:fs';

export function crearDom() {
  const porId = new Map();
  const crear = (tag = 'div', id = '') => {
    const oyentes = {};
    let texto = '';
    const el = {
      tag, id, hidden: false, value: '', checked: false, disabled: false, className: '', src: '', href: '', files: [], children: [], style: {}, dataset: {}, attrs: {},
      classList: { add() {}, remove() {}, toggle() {} },
      get textContent() { return texto + el.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); },
      set textContent(v) { texto = String(v ?? ''); el.children = []; },
      addEventListener(tipo, fn) { (oyentes[tipo] ||= []).push(fn); },
      async emitir(tipo, ev = {}) { for (const fn of oyentes[tipo] || []) await fn({ preventDefault() {}, target: el, ...ev }); },
      appendChild(c) { el.children.push(c); return c; },
      append(...cs) { el.children.push(...cs); },
      replaceChildren(...cs) { texto = ''; el.children = cs; },
      setAttribute(k, v) { el.attrs[k] = String(v); }, getAttribute(k) { return el.attrs[k] ?? null; }, hasAttribute(k) { return k in el.attrs; },
      removeAttribute(k) { delete el.attrs[k]; if (k === 'src') el.src = ''; },
      querySelector() { return crear('?'); }, closest() { return null; },
      focus() {}, load() {}, pause() {}, play() { return Promise.resolve(); }, select() {}, remove() {}, setSelectionRange() {},
      getBoundingClientRect() { return { top: 0 }; }, getContext() { return { drawImage() {}, fillRect() {} }; },
    };
    return el;
  };
  const document = {
    hidden: false, title: '', body: crear('body'),
    getElementById(id) { if (!porId.has(id)) porId.set(id, crear('div', id)); return porId.get(id); },
    createElement: (tag) => crear(tag), createTextNode: (t) => String(t), querySelectorAll: () => [], addEventListener() {}, execCommand: () => false,
  };
  // Relojes: se anotan y la prueba los dispara.
  let n = 0; const pendientes = new Map();
  const setTimeout = (fn, ms) => { pendientes.set(++n, { fn, ms }); return n; };
  const clearTimeout = (id) => { pendientes.delete(id); };
  const relojes = { setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, requestAnimationFrame() {} };
  // Dispara los relojes pendientes (una ronda) y deja asentar las promesas.
  const asentar = async () => { for (let i = 0; i < 25; i++) await new Promise((r) => setImmediate(r)); };
  const tick = async () => { const ahora = [...pendientes.entries()]; pendientes.clear(); for (const [, t] of ahora) await t.fn(); await asentar(); };
  return { document, $: (id) => document.getElementById(id), relojes, pendientes, tick, asentar };
}

// Red simulada: rutas → función (url, init) → { status, body } | lanza. Guarda todas las llamadas.
export function crearRed(rutas) {
  const llamadas = [];
  const fetch = async (url, init = {}) => {
    const u = String(url);
    llamadas.push({ url: u, init, method: init.method || 'GET', headers: init.headers || {}, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
    const clave = Object.keys(rutas).find((k) => { const [m, r] = k.split(' '); return m === (init.method || 'GET') && new RegExp(r + '$').test(u.replace(/\?.*$/, '')); });
    if (!clave) throw new Error('ruta no simulada: ' + (init.method || 'GET') + ' ' + u);
    const r = await rutas[clave](u, init);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => { if (r.body === undefined) throw new Error('sin cuerpo'); return r.body; }, blob: async () => ({ size: 10, type: 'video/mp4' }) };
  };
  return { fetch, llamadas };
}

// Ejecuta un script de página como cuerpo de una función asíncrona, con estos nombres en lugar de los globales del navegador.
// El archivo se lee de forma síncrona a propósito: el script ARRANCA antes de que esta función regrese, así que quien no
// espera la promesa (abrirWeb) y solo deja asentar las promesas no depende de cuánto tarde el disco. Con lectura asíncrona,
// en un runner lento el script aún no había empezado al terminar `asentar()` y las pruebas veían la página sin iniciar.
export function ejecutarPagina(archivo, globales) {
  const src = readFileSync(archivo, 'utf8');
  const AsyncFunction = (async () => {}).constructor;
  const nombres = Object.keys(globales);
  return new AsyncFunction(...nombres, src)(...nombres.map((k) => globales[k]));
}
