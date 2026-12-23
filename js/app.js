// App de ranking y torneos de tenis. Web estática (PWA), sin servidor.
// Enruta por #hash y pinta cada página leyendo los datos de datos.js.

import * as gh from './github.js';
import * as D from './datos.js';

// --- utilidades DOM ---------------------------------------------------------
const $ = (sel, raiz = document) => raiz.querySelector(sel);
function el(tag, props = {}, hijos = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v);
  }
  for (const h of [].concat(hijos)) if (h != null && h !== false) n.append(h.nodeType ? h : document.createTextNode(h));
  return n;
}
const vista = () => $('#vista');
function limpiar(n) { while (n.firstChild) n.removeChild(n.firstChild); }
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}
function cargando(txt = 'Cargando…') { limpiar(vista()); vista().append(el('div', { class: 'cargando' }, [el('div', { class: 'spinner' }), txt])); }
const num = n => (n == null ? '' : Number(n).toLocaleString('es-ES'));
const escapaUrlFoto = f => (f ? (f.startsWith('//') ? 'https:' + f : f) : '');
// "DD/MM/AAAA" -> número AAAAMMDD para ordenar cronológicamente (vacío -> 0).
const fechaNacOrden = s => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s || ''); return m ? +(m[3] + m[2] + m[1]) : 0; };

// --- estrellas de un cuadro (normativa RFET) --------------------------------
// Valoración de un jugador según su posición nacional (Art.3) y, >300, por grupos.
const EST_TRAMOS = [[1, 1000], [2, 950], [3, 900], [4, 850], [5, 800], [6, 750], [7, 700], [8, 650], [9, 600], [10, 550], [15, 500], [20, 450], [25, 400], [30, 375], [35, 350], [40, 325], [50, 300], [60, 275], [70, 250], [80, 225], [90, 200], [100, 175], [125, 150], [150, 125], [175, 100], [300, 75]];
const EST_GRP_M = [[500, 50], [1000, 45], [2000, 40], [4000, 35], [7000, 30], [11000, 25]];
const EST_GRP_F = [[400, 50], [600, 45], [900, 40], [1500, 35], [2500, 30], [4000, 25]];
// Suma de las 8 mejores valoraciones → estrellas de nivel (Art.2a).
const EST_NIVEL = [[50, 1], [100, 2], [150, 3], [200, 4], [250, 5], [300, 6], [350, 7], [400, 8], [450, 9], [500, 10], [600, 11], [700, 12], [800, 13], [1000, 14], [1500, 15], [2000, 16], [2500, 17], [3000, 18]];
function valoraJugador(pos, pts, femenino) {
  pos = Number(pos) || 0; pts = Number(pts) || 0;
  if (pos <= 0) return 0;
  for (const [lim, v] of EST_TRAMOS) if (pos <= lim) return v;
  for (const [lim, v] of (femenino ? EST_GRP_F : EST_GRP_M)) if (pos <= lim) return v;
  if (pts >= 4) return 20; if (pts === 3) return 15; if (pts === 2) return 10; if (pts >= 1) return 5;
  return 0;
}
// Suma de las 8 mejores valoraciones (Art.3) de los inscritos: es el número que
// determina las estrellas del cuadro (se mapea con EST_NIVEL / Art.2a).
function valoracionTop8(inscritos, sexo) {
  const fem = /femenino|femenina/i.test(sexo || '');
  return (inscritos || [])
    .filter(x => !x.baja)
    .map(x => valoraJugador(x.posicion, x.puntos, fem))
    .sort((a, b) => b - a)
    .slice(0, 8)
    .reduce((a, b) => a + b, 0);
}
// Estrellas de nivel de un cuadro a partir de sus inscritos (sin premio en metálico, típico en categorías de base).
function estrellasCuadro(inscritos, sexo) {
  const suma = valoracionTop8(inscritos, sexo);
  if (suma <= 0) return 0;
  for (const [lim, e] of EST_NIVEL) if (suma <= lim) return e;
  return 19;
}

// --- puntos por ronda de un cuadro (Art.5 + coeficientes Art.11/12) ---------
const RONDAS_ART5 = ['Ganador', 'Final', 'Semifinal', 'Cuartos', '1/8', '1/16', '1/32', '1/64'];
// Baremo Art.5: puntos base por ronda según las estrellas del cuadro (1-30). null = esa ronda no puntúa.
const ART5 = [null,
  [20, 14, 9, 5, 1, null, null, null],
  [28, 20, 14, 7, 3, null, null, null],
  [36, 28, 18, 8, 4, null, null, null],
  [46, 35, 23, 11, 5, 1, null, null],
  [54, 41, 27, 14, 7, 3, null, null],
  [68, 51, 34, 18, 9, 4, null, null],
  [81, 61, 41, 20, 11, 5, null, null],
  [95, 72, 47, 24, 12, 7, null, null],
  [115, 89, 57, 30, 15, 8, null, null],
  [139, 105, 70, 35, 18, 9, null, null],
  [155, 117, 78, 39, 20, 11, null, null],
  [180, 135, 90, 46, 23, 12, null, null],
  [203, 153, 101, 51, 26, 14, null, null],
  [236, 176, 115, 58, 30, 16, null, null],
  [270, 203, 135, 68, 34, 18, null, null],
  [338, 254, 169, 85, 43, 22, 12, null],
  [405, 304, 203, 101, 51, 26, 14, null],
  [473, 351, 236, 122, 61, 30, 15, null],
  [540, 405, 270, 135, 68, 34, 16, null],
  [608, 456, 304, 151, 76, 38, 18, null],
  [675, 506, 338, 169, 84, 42, 19, null],
  [743, 558, 371, 185, 92, 46, 22, null],
  [810, 608, 405, 203, 101, 50, 24, null],
  [878, 659, 439, 219, 111, 55, 27, null],
  [945, 709, 473, 243, 122, 61, 30, null],
  [1013, 759, 506, 252, 127, 63, 32, 15],
  [1080, 810, 540, 270, 135, 68, 35, 16],
  [1148, 861, 574, 286, 143, 72, 38, 18],
  [1215, 913, 608, 304, 151, 76, 41, 19],
  [1350, 1013, 675, 350, 169, 84, 43, 22],
];
// Coeficiente de edad (Art.12) según la categoría del cuadro.
function coefEdad(categoria) {
  const c = (categoria || '').toLowerCase();
  if (/sub-?10|hasta 10|benjam/.test(c)) return 0.15;
  if (/alev|sub-?12|sub-?11/.test(c)) return 0.20;
  if (/infan|sub-?14|sub-?13/.test(c)) return 0.35;
  if (/cadet|sub-?16|sub-?15/.test(c)) return 0.65;
  if (/j[uú]nior|sub-?18|sub-?17/.test(c)) return 0.75;
  return 1; // absoluta u otras
}
// Coeficientes de competición (Art.11) ofrecidos en el selector.
const COEFS_COMPET = [
  { v: 1.25, t: 'Estándar / Social · ×1,25' },
  { v: 1.75, t: 'Circuito nacional · ×1,75' },
  { v: 2.5, t: 'Circuito nacional (máx.) · ×2,5' },
  { v: 3, t: 'Cto. Territorial · ×3' },
  { v: 3.5, t: 'Cto. de España · ×3,5' },
];
// Redondeo a 2 decimales, mitad hacia arriba (como iSquad): 8,625 → 8,63.
const r2 = x => Math.round(x * 100) / 100;
const num2 = n => (n == null ? '' : r2(n).toLocaleString('es-ES', { maximumFractionDigits: 2 }));

// Panel desplegable con el desglose de puntos por ronda de un cuadro.
function panelPuntosRonda(estrellas, categoria, sumaTop8) {
  const cedad = coefEdad(categoria);
  const fila = ART5[estrellas] || [];
  const filaSig = ART5[estrellas + 1] || []; // baremo de la estrella siguiente
  const cont = el('div', { class: 'puntos-ronda', style: 'display:none' });

  const sel = el('select', { class: 'sel-coef' });
  for (const o of COEFS_COMPET) sel.append(el('option', { value: o.v, text: o.t }));
  sel.value = '1.25';

  const tb = el('tbody');
  const pinta = () => {
    const ccomp = Number(sel.value);
    limpiar(tb);
    RONDAS_ART5.forEach((r, i) => {
      const base = fila[i];
      if (base == null) return; // ronda que no puntúa en esta categoría
      const sig = filaSig[i];
      tb.append(el('tr', {}, [
        el('td', { text: r }),
        el('td', { class: 'num silencio', text: num(base) }),
        el('td', { class: 'num', text: num2(base * cedad * ccomp) }),
        el('td', { class: 'num silencio', text: sig != null ? num2(sig * cedad * ccomp) : '—' }),
      ]));
    });
  };
  sel.addEventListener('change', pinta);
  pinta();

  const tabla = el('table', { class: 'insc puntos' }, [
    el('thead', {}, el('tr', {}, [
      el('th', { text: 'Ronda' }),
      el('th', { class: 'num', text: 'Baremo' }),
      el('th', { class: 'num', text: 'Puntos' }),
      el('th', { class: 'num', text: `Siguiente Estrella${estrellas < 30 ? ` (${estrellas + 1}★)` : ''}` }),
    ])),
    tb,
  ]);

  cont.append(
    el('div', { class: 'pr-cab' }, [
      el('span', { text: `Puntos por ronda · ${estrellas}★` }),
      el('div', { style: 'display:flex; align-items:center; gap:.75rem; flex-wrap:wrap; justify-content:flex-end' }, [
        sumaTop8 != null ? el('span', { style: 'font-weight:600; color:var(--verde-claro)', title: 'Suma de las 8 mejores valoraciones (Art.3) de los inscritos: es la cifra que determina las estrellas del cuadro', text: `Top 8: ${num(sumaTop8)}` }) : null,
        el('label', { class: 'pr-sel' }, ['Torneo: ', sel]),
      ]),
    ]),
    el('div', { class: 'tabla-env' }, tabla),
    el('div', { class: 'silencio pr-nota', text: `Baremo (Art.5) × coef. edad ×${cedad.toLocaleString('es-ES')} × coef. competición. El perdedor en 1ª ronda suma 1 punto de baremo. Estimación sobre los inscritos actuales; sin premio en metálico.` }),
  );
  return cont;
}

// --- navegación -------------------------------------------------------------
const SECCIONES = [
  { id: 'ranking', nombre: 'Ranking', icono: '🏆' },
  { id: 'torneos', nombre: 'Torneos', icono: '📅' },
  { id: 'config', nombre: 'Ajustes', icono: '⚙️' },
];
function pintarNav(activa) {
  const sup = $('#nav-escritorio'), inf = $('#nav-movil');
  limpiar(sup); limpiar(inf);
  for (const s of SECCIONES) {
    sup.append(el('a', { href: `#/${s.id}`, class: activa === s.id ? 'activo' : '', text: s.nombre }));
    inf.append(el('a', { href: `#/${s.id}`, class: activa === s.id ? 'activo' : '' },
      [el('span', { class: 'ic', text: s.icono }), s.nombre]));
  }
}

// --- arranque / enrutado ----------------------------------------------------
let iniciado = false;
// --- navegación / volver ----------------------------------------------------
// Cada vista lleva una "profundidad" en history.state para saber si hay una
// pantalla anterior dentro de la app (y no salir de ella al pulsar Volver).
let ultimaProf = -1;
function sellarProfundidad() {
  const st = history.state;
  if (st && typeof st.d === 'number') ultimaProf = st.d;
  else { ultimaProf += 1; try { history.replaceState({ d: ultimaProf }, ''); } catch { } }
}
function volver(porDefecto = '#/ranking') {
  const d = history.state?.d ?? 0;
  if (d > 0) history.back(); else location.hash = porDefecto; // si es la primera vista, a un destino seguro
}
function botonVolver(porDefecto) {
  const b = el('button', { class: 'btn btn-peq', text: '← Volver' });
  b.addEventListener('click', () => volver(porDefecto));
  return b;
}

async function enrutar() {
  const hash = location.hash || '#/ranking';
  const partes = hash.slice(2).split('/'); // "ranking" | "jugador/123" | "jugador/123/partidos"

  if (!gh.conexion.configurada) return pantallaConectar();

  if (!iniciado) {
    cargando('Conectando con tus datos…');
    try { await D.cargarTodo(); iniciado = true; $('#btn-recargar').hidden = false; }
    catch (e) { return pantallaConectar(e.message); }
  }

  const sec = partes[0] || 'ranking';
  sellarProfundidad();
  pintarNav(['jugador'].includes(sec) ? 'ranking' : ['torneo'].includes(sec) ? 'torneos' : sec);
  vista().classList.toggle('ancho-completo', sec === 'ranking' || sec === 'torneos' || sec === 'torneo'); // los listados y la ficha de torneo usan todo el ancho
  try {
    if (sec === 'ranking') return pagRanking();
    if (sec === 'jugador') return pagJugador(Number(partes[1]), partes[2]);
    if (sec === 'torneos') return pagTorneos();
    if (sec === 'torneo') return pagTorneo(Number(partes[1]));
    if (sec === 'config') return pagConfig();
    location.hash = '#/ranking';
  } catch (e) {
    limpiar(vista()); vista().append(el('div', { class: 'aviso' }, `Error: ${e.message}`));
  }
}

// ===========================================================================
// PANTALLA DE CONEXIÓN
// ===========================================================================
function pantallaConectar(error) {
  $('#btn-recargar').hidden = true;
  pintarNav('');
  limpiar(vista());
  const c = gh.conexion;
  const cont = el('div', { class: 'centro-conectar' });
  cont.append(el('h1', { text: 'Conectar' }));
  cont.append(el('p', { class: 'silencio', text: 'Pega los datos de tu repositorio privado y tu código de acceso de GitHub. Se guardan solo en este dispositivo.' }));
  if (error) cont.append(el('div', { class: 'aviso', text: error }));

  const f = el('div', { class: 'tarjeta p1' });
  const iOwner = el('input', { type: 'text', value: c.owner, placeholder: 'tu-usuario' });
  const iRepo = el('input', { type: 'text', value: c.repo || 'tenis-datos', placeholder: 'tenis-datos' });
  const iRama = el('input', { type: 'text', value: c.rama || 'main', placeholder: 'main' });
  const iTok = el('input', { type: 'password', value: c.token, placeholder: 'github_pat_…' });
  f.append(el('label', { text: 'Usuario u organización de GitHub' }), iOwner);
  f.append(el('label', { text: 'Repositorio de datos (privado)' }), iRepo);
  f.append(el('label', { text: 'Rama' }), iRama);
  f.append(el('label', { text: 'Código de acceso (token)' }), iTok);
  f.append(el('div', { class: 'ayuda', html: 'Token fino con permiso <b>Contents: Read/Write</b> y <b>Actions: Read/Write</b> sobre ese repositorio.' }));
  const btn = el('button', { class: 'btn btn-primario', style: 'margin-top:1rem', text: 'Conectar',
    onclick: async () => {
      if (!iOwner.value || !iRepo.value || !iTok.value) return toast('Faltan datos.');
      gh.conexion.guardar({ owner: iOwner.value, repo: iRepo.value, token: iTok.value, rama: iRama.value });
      iniciado = false;
      cargando('Comprobando conexión…');
      try { await D.cargarTodo(); iniciado = true; $('#btn-recargar').hidden = false; location.hash = '#/ranking'; enrutar(); }
      catch (e) { pantallaConectar(e.message); }
    } });
  f.append(btn);
  cont.append(f);
  vista().append(cont);
}

// ===========================================================================
// RANKING
// ===========================================================================
const estadoRk = { busca: '', soloSeguidos: true, misCategorias: false, cat: '', fed: '', col: {}, limite: 100, orden: 'posicion', asc: true };

// Columnas de la tabla (escritorio). disp: cómo se muestra; num: filtro numérico con operadores.
const COLS_TABLA = [
  { k: 'posicion', t: 'Pos.', num: true, cls: 'num' },
  { k: 'nombre_completo', t: 'Jugador' },
  { k: 'nombre_club', t: 'Club', disp: v => v || '—' },
  { k: 'edad', t: 'Edad' },
  { k: 'fecha_nacimiento', t: 'Nacimiento', disp: v => v || '—' },
  { k: 'nombre_territorial', t: 'Federación', disp: v => (v || '').replace('FEDERACION ', 'Fed. ') },
  { k: 'nombre_provincial', t: 'Provincia', disp: v => (v && !/^FEDERACION/i.test(v)) ? v : '—' },
  { k: 'puntos', t: 'Puntos', num: true, cls: 'num', disp: v => num(v) },
  { k: 'puntos_reales', t: 'Puntos reales', num: true, cls: 'num', disp: v => (v == null ? '—' : num2(v)) },
  { k: 'puntos_otorga', t: 'Otorga', num: true, cls: 'num', disp: v => num(v) },
];

function coincideCol(valor, filtro, num) {
  if (num) {
    // Columna numérica: operador opcional (>, <, >=, <=, =) + número. Se ignoran
    // los separadores de millar y espacios ("841.500" -> 841500). Nunca es texto.
    const m = String(filtro).match(/^\s*(>=|<=|>|<|=)?\s*(.+?)\s*$/);
    const op = (m && m[1]) || '=';
    const digitos = (m ? m[2] : '').replace(/[^\d]/g, '');
    if (digitos === '') return true; // sin número válido: no filtra esta columna
    const n = Number(digitos), v = Number(valor);
    if (op === '>=') return v >= n; if (op === '<=') return v <= n;
    if (op === '>') return v > n; if (op === '<') return v < n;
    return v === n;
  }
  return String(valor ?? '').toLowerCase().includes(filtro.toLowerCase());
}

function categoriasNorm() {
  return (D.estado.config?.categorias || []).map(c => c.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
}
function esMiCategoria(j) {
  const n = (j.nombre_categoria || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const e = (j.edad || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return categoriasNorm().some(c => n.includes(c) || e.includes(c));
}

function filtrarRanking() {
  const q = estadoRk.busca.toLowerCase();
  let l = D.estado.lista;
  if (estadoRk.soloSeguidos) l = l.filter(j => D.sigue(j.id_jugador));
  if (estadoRk.misCategorias) l = l.filter(esMiCategoria);
  if (estadoRk.cat) l = l.filter(j => (j.edad || '') === estadoRk.cat);
  if (estadoRk.fed) l = l.filter(j => (j.nombre_territorial || '') === estadoRk.fed);
  if (q) l = l.filter(j => j.nombre_completo.toLowerCase().includes(q) || String(j.licencia).includes(q) || (j.nombre_club || '').toLowerCase().includes(q));
  // filtros por columna (escritorio)
  for (const c of COLS_TABLA) {
    const f = (estadoRk.col[c.k] || '').trim();
    if (f) l = l.filter(j => coincideCol(j[c.k], f, c.num));
  }
  const dir = estadoRk.asc ? 1 : -1;
  l = [...l].sort((a, b) => {
    const va = a[estadoRk.orden], vb = b[estadoRk.orden];
    if (estadoRk.orden === 'fecha_nacimiento') return (fechaNacOrden(va) - fechaNacOrden(vb)) * dir;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
    return String(va ?? '').localeCompare(String(vb ?? ''), 'es') * dir;
  });
  return l;
}

function pagRanking() {
  limpiar(vista());
  const r = D.estado.ranking;
  const esEscritorio = window.matchMedia('(min-width: 820px)').matches;
  vista().append(el('div', { class: 'cabecera-pag' }, [
    el('h1', { text: 'Ranking', style: 'margin:0' }),
    el('span', { class: 'sub', text: `${r.descripcion} · ${r.fecha}` }),
  ]));

  // controles globales (sobre la tabla, no pegajosos)
  const barra = el('div', { class: 'barra-filtros' });
  const busca = el('input', { type: 'search', class: 'busca', placeholder: 'Buscar por nombre, licencia o club…', value: estadoRk.busca });
  busca.addEventListener('input', () => { estadoRk.busca = busca.value; estadoRk.limite = 100; actualizar(); });
  barra.append(busca);
  const chip = (txt, activo, on) => { const b = el('button', { class: 'chip' + (activo ? ' activo' : ''), text: txt }); b.addEventListener('click', () => { b.classList.toggle('activo'); on(); }); return b; };
  barra.append(chip('★ Seguidos', estadoRk.soloSeguidos, () => { estadoRk.soloSeguidos = !estadoRk.soloSeguidos; estadoRk.limite = 100; actualizar(); }));
  barra.append(chip('Mis categorías', estadoRk.misCategorias, () => { estadoRk.misCategorias = !estadoRk.misCategorias; estadoRk.limite = 100; actualizar(); }));
  vista().append(barra);

  // En móvil (tarjetas) no hay filtros por columna: ofrecemos edad y federación como selectores.
  if (!esEscritorio) {
    const edades = [...new Set(D.estado.lista.map(j => j.edad).filter(Boolean))].sort();
    const feds = [...new Set(D.estado.lista.map(j => j.nombre_territorial).filter(Boolean))].sort();
    const barra2 = el('div', { class: 'barra-filtros' });
    const selEdad = el('select'); selEdad.append(el('option', { value: '', text: 'Todas las edades' }));
    edades.forEach(e => selEdad.append(el('option', { value: e, text: e, selected: estadoRk.cat === e })));
    selEdad.addEventListener('change', () => { estadoRk.cat = selEdad.value; estadoRk.limite = 100; actualizar(); });
    const selFed = el('select', { style: 'flex:1 1 220px' }); selFed.append(el('option', { value: '', text: 'Todas las federaciones' }));
    feds.forEach(f => selFed.append(el('option', { value: f, text: f.replace('FEDERACION ', 'Fed. '), selected: estadoRk.fed === f })));
    selFed.addEventListener('change', () => { estadoRk.fed = selFed.value; estadoRk.limite = 100; actualizar(); });
    barra2.append(el('div', { style: 'flex:0 0 auto' }, selEdad), selFed);
    vista().append(barra2);
  }

  const cont = el('div'); vista().append(cont);
  const contador = el('p', { class: 'silencio', style: 'margin:.3rem 0 .6rem' });
  const footer = el('div');
  let cuerpo; // tbody (escritorio) o contenedor de tarjetas (móvil)

  if (esEscritorio) {
    const { env, tabla, tbody, headerThs, filtroThs } = cabeceraTabla(actualizar);
    cuerpo = tbody;
    cont.append(contador, env, footer);
    // Alturas exactas para que cabeceras y filtros queden fijos bajo la barra superior.
    requestAnimationFrame(() => {
      const barraH = document.querySelector('.barra-sup').offsetHeight;
      const hRow = tabla.tHead.rows[0].offsetHeight;
      headerThs.forEach(th => (th.style.top = barraH + 'px'));
      filtroThs.forEach(th => (th.style.top = (barraH + hRow) + 'px'));
    });
  } else {
    cuerpo = el('div', { class: 'tarjeta' });
    cont.append(contador, cuerpo, footer);
  }

  function actualizar() {
    const lista = filtrarRanking();
    contador.textContent = `${num(lista.length)} jugadores`;
    const slice = lista.slice(0, estadoRk.limite);
    limpiar(cuerpo);
    for (const j of slice) cuerpo.append(esEscritorio ? filaTabla(j) : filaTarjeta(j));
    limpiar(footer);
    if (lista.length > estadoRk.limite) {
      footer.append(el('button', { class: 'btn', style: 'margin:1rem auto; display:block', text: `Cargar más (${num(lista.length - estadoRk.limite)} restantes)`,
        onclick: () => { estadoRk.limite += 200; actualizar(); } }));
    }
  }
  actualizar();
}

// Aviso al seguir. La descarga se hace en el PC (tarea programada), no en GitHub
// (iSquad bloquea sus servidores), así que los datos llegan en la próxima actualización.
function refrescarRegistro(tipo, id, que) {
  toast(`Siguiendo. ${que[0].toUpperCase() + que.slice(1)} se descargarán en la próxima actualización; luego pulsa ⟳.`);
}

function botonEstrella(id) {
  const b = el('button', { class: 'estrella' + (D.sigue(id) ? ' on' : ''), text: D.sigue(id) ? '★' : '☆', title: 'Seguir' });
  b.addEventListener('click', async (ev) => {
    ev.stopPropagation();
    b.disabled = true;
    try {
      const ahora = await D.alternarSeguido(id);
      b.className = 'estrella' + (ahora ? ' on' : ''); b.textContent = ahora ? '★' : '☆';
      if (ahora) refrescarRegistro('jugador', id, 'sus partidos'); else toast('Dejaste de seguir.');
    } catch (e) { toast('No se pudo guardar: ' + e.message); }
    finally { b.disabled = false; }
  });
  return b;
}

function filaTarjeta(j) {
  return el('div', { class: 'fila-jug', onclick: () => (location.hash = `#/jugador/${j.id_jugador}`) }, [
    el('div', { class: 'pos', text: j.posicion }),
    el('div', { class: 'jug-info' }, [
      el('div', { class: 'jug-nom', text: j.nombre_completo }),
      el('div', { class: 'jug-meta', text: `${j.nombre_club || '—'} · ${j.edad || ''}${j.fecha_nacimiento ? ' · n. ' + j.fecha_nacimiento : ''}` }),
    ]),
    el('div', { class: 'pts' }, [
      el('div', { text: num(j.puntos) }),
      j.puntos_reales != null ? el('div', { class: 'pts-reales', text: `${num2(j.puntos_reales)} reales` }) : null,
    ]),
    botonEstrella(j.id_jugador),
  ]);
}

function filaTabla(j) {
  const tr = el('tr', { onclick: () => (location.hash = `#/jugador/${j.id_jugador}`) });
  for (const c of COLS_TABLA) {
    const v = c.disp ? c.disp(j[c.k]) : (j[c.k] ?? '');
    tr.append(el('td', { class: c.cls || '', text: String(v) }));
  }
  const tdEstrella = el('td'); tdEstrella.append(botonEstrella(j.id_jugador)); tr.append(tdEstrella);
  return tr;
}

// Cabecera de la tabla: fila de títulos (ordenables) + fila de filtros por columna.
// refrescar() vuelve a pintar solo el cuerpo (conserva el foco en los filtros).
function cabeceraTabla(refrescar) {
  const headerThs = [], filtroThs = [];
  const trHead = el('tr'), trFiltro = el('tr');
  const flecha = k => (estadoRk.orden === k ? (estadoRk.asc ? ' ▲' : ' ▼') : '');
  for (const c of COLS_TABLA) {
    const th = el('th', { class: 'col-head', text: c.t + flecha(c.k) });
    th.addEventListener('click', () => {
      if (estadoRk.orden === c.k) estadoRk.asc = !estadoRk.asc; else { estadoRk.orden = c.k; estadoRk.asc = true; }
      [...trHead.children].forEach((h, i) => { if (COLS_TABLA[i]) h.textContent = COLS_TABLA[i].t + flecha(COLS_TABLA[i].k); });
      refrescar();
    });
    headerThs.push(th); trHead.append(th);

    const thf = el('th', { class: 'col-filtro' });
    const inp = el('input', { class: 'f-col', type: 'text', placeholder: c.num ? 'ej. >100' : 'filtrar…', value: estadoRk.col[c.k] || '' });
    inp.addEventListener('click', e => e.stopPropagation());
    inp.addEventListener('input', () => { estadoRk.col[c.k] = inp.value; estadoRk.limite = 100; refrescar(); });
    filtroThs.push(thf); thf.append(inp); trFiltro.append(thf);
  }
  // columna de la estrella (sin orden ni filtro)
  const thS = el('th', { class: 'col-head', text: '' }); headerThs.push(thS); trHead.append(thS);
  const thSf = el('th', { class: 'col-filtro' }); filtroThs.push(thSf); trFiltro.append(thSf);

  const tbody = el('tbody');
  const tabla = el('table', { class: 'rk' }, [el('thead', {}, [trHead, trFiltro]), tbody]);
  const env = el('div', { class: 'tarjeta tabla-rk' }, tabla);
  return { env, tabla, tbody, headerThs, filtroThs };
}

// ===========================================================================
// JUGADOR
// ===========================================================================
async function pagJugador(id, tabInicial) {
  cargando('Cargando jugador…');
  const base = D.estado.jugadores.get(id);
  const seg = await D.cargarSeguido(id).catch(() => null);
  const datos = base || seg?.base;
  if (!datos) { // no está en el ranking ni seguido: al menos su ficha oficial (iframe por id)
    limpiar(vista());
    vista().append(botonVolver('#/ranking'));
    vista().append(el('div', { class: 'aviso', style: 'margin-top:.7rem', text: 'Este jugador no está en el ranking actual ni lo sigues. Su ficha oficial:' }));
    vista().append(tabFicha(id));
    return;
  }

  const preinscrito = await D.torneosInscrito(id).catch(() => []);

  limpiar(vista());
  vista().append(botonVolver('#/ranking'));

  const perfil = el('div', { class: 'tarjeta p1', style: 'margin-top:.7rem' });
  const foto = escapaUrlFoto(seg?.base?.foto || datos.foto);
  perfil.append(el('div', { class: 'perfil' }, [
    foto ? el('img', { class: 'foto', src: foto, onerror: function(){ this.style.visibility='hidden'; } }) : el('div', { class: 'foto' }),
    el('div', { style: 'flex:1' }, [
      el('h1', { style: 'margin:0', text: `${datos.nombre} ${datos.apellidos}` }),
      el('div', { class: 'silencio', text: `${datos.nombre_club || '—'} · Lic. ${datos.licencia}` }),
      el('div', { class: 'silencio', text: `${datos.nombre_categoria || ''} · ${datos.edad || ''}` }),
    ]),
    botonSeguirGrande(id),
  ]));
  perfil.append(el('div', { class: 'rejilla-datos' }, [
    dato('Nacional', num(datos.posicion)),
    dato('Regional', num(datos.posicion_territorial)),
    dato('Provincial', num(datos.posicion_provincial)),
    dato('Club', num(datos.posicion_club)),
    dato('Edad', num(datos.posicion_edad)),
    dato('Puntos', num(datos.puntos)),
  ]));
  vista().append(perfil);

  // pestañas
  const panel = el('div');
  const pestanas = el('div', { class: 'pestanas' });
  const tabs = [['resumen', 'Resumen'], ['ficha', 'Ficha oficial'], ['partidos', 'Partidos']];
  let activa = tabs.some(t => t[0] === tabInicial) ? tabInicial : 'resumen';
  function pintarTab() {
    [...pestanas.children].forEach((b, i) => b.className = tabs[i][0] === activa ? 'activo' : '');
    // reflejar la pestaña en la URL (sin crear entrada nueva) para que al Volver se restaure
    try { history.replaceState(history.state, '', `#/jugador/${id}/${activa}`); } catch { }
    limpiar(panel);
    if (activa === 'resumen') panel.append(tabResumen(datos, seg, preinscrito));
    if (activa === 'ficha') panel.append(tabFicha(id));
    if (activa === 'partidos') panel.append(tabPartidos(id, seg));
  }
  tabs.forEach(([k, t]) => pestanas.append(el('button', { text: t, onclick: () => { activa = k; pintarTab(); } })));
  vista().append(pestanas, panel);
  pintarTab();
}

function dato(k, v) { return el('div', { class: 'dato' }, [el('div', { class: 'k', text: k }), el('div', { class: 'v', text: v })]); }

function botonSeguirGrande(id) {
  const b = el('button', { class: 'btn ' + (D.sigue(id) ? 'activo-seguir' : 'btn-primario'), text: D.sigue(id) ? '★ Siguiendo' : '☆ Seguir' });
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { const a = await D.alternarSeguido(id); b.className = 'btn ' + (a ? 'activo-seguir' : 'btn-primario'); b.textContent = a ? '★ Siguiendo' : '☆ Seguir'; if (a) refrescarRegistro('jugador', id, 'sus partidos'); else toast('Dejaste de seguir.'); }
    catch (e) { toast('Error: ' + e.message); } finally { b.disabled = false; }
  });
  return b;
}

// --- fechas de la ficha (una competición puntúa 12 meses) -------------------
const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
// Índice de mes (año*12 + mes0) del ranking a partir de su descripción.
function idxMesRanking(desc) {
  const m = String(desc || '').toLowerCase().match(/(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+(\d{4})/);
  return m ? (+m[2]) * 12 + MESES_ES.indexOf(m[1]) : null;
}
function idxMesFin(f) { const m = String(f || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? (+m[3]) * 12 + (+m[2] - 1) : null; }
function tsFin(f) { const m = String(f || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? new Date(+m[3], +m[2] - 1, +m[1]).getTime() : 0; }
function etiquetaMes(idx) { if (idx == null) return ''; const y = Math.floor(idx / 12), m0 = ((idx % 12) + 12) % 12; return `${MESES_ES[m0][0].toUpperCase() + MESES_ES[m0].slice(1)} ${y}`; }

function tabResumen(datos, seg, preinscrito = []) {
  const c = el('div');
  // Mapa nombre-de-torneo -> id de campeonato, para poder abrir la ficha del torneo
  // desde el resumen. La ficha de iSquad no trae el id, así que se toma de los torneos
  // descargados (ventana) y de los partidos del jugador (id_campeonato). Los torneos
  // antiguos sin partidos descargados no se pueden resolver y quedan sin enlace.
  const idTorneo = new Map();
  for (const t of (D.estado.torneos || [])) if (t.title && t.id != null) idTorneo.set(normNom(t.title), t.id);
  for (const p of (seg?.partidos || [])) if (p.torneo && p.id_campeonato != null) idTorneo.set(normNom(p.torneo), p.id_campeonato);
  const idDe = nombre => idTorneo.get(normNom(nombre));
  // Torneos en los que está inscrito, separados en: "En curso" (hoy entre inicio y
  // fin) y "Preinscrito en" (aún no han empezado). Los ya terminados no se muestran.
  const hoy0 = new Date(); hoy0.setHours(0, 0, 0, 0);
  const ts = d => { if (!d) return null; const [y, m, dd] = d.split('-').map(Number); return new Date(y, (m || 1) - 1, dd || 1).getTime(); };
  const claseTor = t => {
    const fin = ts((t.end || t.start || '').slice(0, 10));
    if (fin != null && fin < hoy0.getTime()) return 'pasado';
    const ini = ts((t.start || '').slice(0, 10));
    if (ini != null && ini <= hoy0.getTime() && (fin == null || fin >= hoy0.getTime())) return 'curso';
    return 'proximo'; // empieza en el futuro (o sin fecha de inicio)
  };
  // "En curso": torneos inscritos cuya fecha cae hoy MÁS torneos en los que el jugador
  // ha jugado un partido hace poco (su actividad real; la fecha de fin del torneo puede
  // estar obsoleta y ocultarlo).
  const RECIENTE_MS = 10 * 864e5; // ~10 días de margen
  const tsP = f => { const m = /^(\d{2})-(\d{2})-(\d{4})/.exec(f || ''); return m ? new Date(+m[3], +m[2] - 1, +m[1]).getTime() : null; };
  const recientePorCamp = new Map(); // id_campeonato -> última fecha de partido (ms)
  for (const p of (seg?.partidos || [])) {
    const t = tsP(p.fecha); if (t == null || p.id_campeonato == null || t < hoy0.getTime() - RECIENTE_MS) continue;
    const k = String(p.id_campeonato);
    if (!recientePorCamp.has(k) || t > recientePorCamp.get(k)) recientePorCamp.set(k, t);
  }
  const torPorId = new Map((D.estado.torneos || []).map(t => [String(t.id), t]));
  const enCursoMap = new Map();
  preinscrito.forEach(t => { if (claseTor(t) === 'curso') enCursoMap.set(String(t.id), { id: t.id, title: t.title, start: t.start, end: t.end, siglas: t.siglas }); });
  for (const [cid, ultima] of recientePorCamp) {
    if (enCursoMap.has(cid)) continue;
    const t = torPorId.get(cid);
    const nomPart = (seg.partidos.find(p => String(p.id_campeonato) === cid) || {}).torneo;
    enCursoMap.set(cid, { id: Number(cid), title: t?.title || nomPart || `Torneo ${cid}`, start: t?.start, end: t?.end, siglas: t?.siglas, nota: `último partido ${new Date(ultima).toLocaleDateString('es-ES')}` });
  }
  const enCurso = [...enCursoMap.values()];
  const proximos = preinscrito.filter(t => claseTor(t) === 'proximo');
  const pintaTorneos = (titulo, lista) => {
    c.append(el('h2', { text: `${titulo} (${lista.length})` }));
    const cont = el('div', { class: 'tarjeta' });
    lista.forEach(t => {
      const partes = [];
      if (t.start) partes.push(`${(t.start || '').slice(0, 10)} → ${(t.end || '').slice(0, 10)}`);
      if (t.siglas) partes.push(t.siglas);
      if (t.nota) partes.push(t.nota);
      cont.append(el('div', { class: 'fila-jug', onclick: () => (location.hash = `#/torneo/${t.id}`) }, [
        el('div', { class: 'jug-info' }, [
          el('div', { class: 'jug-nom', text: t.title }),
          el('div', { class: 'jug-meta', text: partes.join(' · ') }),
        ]),
        el('span', { class: 'silencio', text: '›' }),
      ]));
    });
    c.append(cont);
  };
  if (enCurso.length) pintaTorneos('En curso', enCurso);
  if (proximos.length) pintaTorneos('Preinscrito en', proximos);
  if (!enCurso.length && !proximos.length) {
    if (preinscrito.length) c.append(el('p', { class: 'silencio', style: 'margin:.2rem 0 .8rem', text: 'No tiene inscripciones en torneos en curso ni próximos.' }));
    else if (D.sigue(datos.id_jugador)) c.append(el('p', { class: 'silencio', style: 'margin:.2rem 0 .8rem', text: 'No aparece inscrito en ningún torneo de los descargados (Comunidad Valenciana y torneos seguidos, en tus categorías).' }));
  }

  // Torneos que puntúan (de la ficha) si está seguido. Una competición computa 12
  // meses: al pasar el ranking al mes siguiente caen los del mes más antiguo de la
  // ventana. Se resaltan esos. También se muestran los 2 siguientes que entrarían.
  if (seg?.ficha?.length) {
    const idxRk = idxMesRanking(D.estado.meta?.ranking?.descripcion);
    const idxCae = idxRk != null ? idxRk - 11 : null; // mes que dejará de puntuar al actualizar
    const comp = seg.ficha.filter(t => t.es_computable).sort((a, b) => tsFin(b.fecha_fin) - tsFin(a.fecha_fin));
    const totalPts = comp.reduce((s, t) => s + (Number(t.puntos) || 0), 0);
    const hayCae = idxCae != null && comp.some(t => idxMesFin(t.fecha_fin) === idxCae);

    c.append(el('h2', { text: `Torneos que puntúan (${comp.length})` }));
    c.append(el('p', { class: 'silencio', style: 'margin:-.2rem 0 .6rem', text: `Suman ${totalPts.toFixed(2).replace(/\.00$/, '')} puntos de su ranking.` }));
    const cont = el('div', { class: 'tarjeta' });
    comp.forEach(t => {
      const cae = idxCae != null && idxMesFin(t.fecha_fin) === idxCae;
      const idT = idDe(t.nombre);
      const nom = el('div', {}, [t.nombre]);
      if (cae) nom.append(el('span', { class: 'badge rojo', style: 'margin-left:.4rem', text: '⚠ cae el próximo mes' }));
      const attrs = { class: 'partido' + (cae ? ' cae-pronto' : '') + (idT != null ? ' clicable' : '') };
      if (idT != null) { attrs.onclick = () => (location.hash = `#/torneo/${idT}`); attrs.title = 'Ver ficha del torneo'; }
      cont.append(el('div', attrs, [
        el('div', { class: 'vs' }, [nom, el('div', { class: 'sets', text: `${t.fecha_fin} · ${(t.nombre_edad || t.categoria || '').trim()}` })]),
        el('div', { class: 'marcador gano', text: `${t.puntos} pts` }),
      ]));
    });
    c.append(cont);

    if (idxCae != null) {
      c.append(el('p', { class: 'silencio', style: 'margin-top:.5rem', html: hayCae
        ? `Lo marcado en rojo (de <b>${etiquetaMes(idxCae)}</b>) dejará de puntuar cuando el ranking pase a <b>${etiquetaMes(idxRk + 1)}</b>.`
        : `Ninguno cae el próximo mes. Los de <b>${etiquetaMes(idxCae)}</b> serían los primeros en caer al pasar a <b>${etiquetaMes(idxRk + 1)}</b>.` }));
    }

    // Los 2 siguientes (no computan ahora) que entrarían a puntuar.
    const sig = seg.ficha.filter(t => !t.es_computable && (Number(t.puntos) || 0) > 0)
      .sort((a, b) => (Number(b.puntos) || 0) - (Number(a.puntos) || 0)).slice(0, 2);
    if (sig.length) {
      c.append(el('h2', { style: 'margin-top:1rem', text: 'Siguientes (entrarían a puntuar)' }));
      const cont2 = el('div', { class: 'tarjeta' });
      sig.forEach(t => {
        const idT = idDe(t.nombre);
        const attrs = { class: 'partido' + (idT != null ? ' clicable' : '') };
        if (idT != null) { attrs.onclick = () => (location.hash = `#/torneo/${idT}`); attrs.title = 'Ver ficha del torneo'; }
        cont2.append(el('div', attrs, [
          el('div', { class: 'vs' }, [el('div', { text: t.nombre }), el('div', { class: 'sets', text: `${t.fecha_fin} · ${(t.nombre_edad || t.categoria || '').trim()}` })]),
          el('div', { class: 'marcador', text: `${t.puntos} pts` }),
        ]));
      });
      c.append(cont2);
    }
    c.append(el('p', { class: 'silencio', style: 'margin-top:.6rem', text: 'Pulsa “Ficha oficial” para ver el detalle completo y “Partidos” para los resultados.' }));
  } else {
    c.append(el('div', { class: 'aviso', html: 'Sigue a este jugador para descargar sus torneos y partidos. Mientras, puedes ver su <b>Ficha oficial</b>.' }));
  }
  return c;
}

function tabFicha(id) {
  const idR = D.estado.meta?.ranking?.id_ranking;
  const url = `https://tenis.isquad.es/tenis_ficha_jugador_ranking.php?id_jugador=${id}&id_ranking=${idR}`;
  const c = el('div');
  c.append(el('p', { class: 'silencio', style: 'font-size:.82rem', text: 'Ficha oficial de iSquad (en vivo).' }));
  c.append(el('iframe', { class: 'frame-ficha', src: url, loading: 'lazy' }));
  return c;
}

function msFecha(f) { // "dd-mm-yyyy hh:mm" -> ms
  const m = String(f || '').match(/(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)).getTime() : 0;
}
// Nombre normalizado para cruzar ficha y partidos (mayúsculas, sin acentos).
function normNom(s) { return String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim(); }
// La ficha codifica la ronda como nº de partidos de esa ronda (solo en eliminatoria).
const ETIQ_RONDA = { 1: 'Final', 2: 'Semifinal', 4: 'Cuartos', 8: 'Octavos', 16: '1/16', 32: '1/32', 64: '1/64', 128: '1/128' };

// Nombre de jugador como enlace a su ficha (o texto si no hay id).
function enlaceJug(nombre, pid) {
  const nm = nombre || '—';
  if (Number(pid) > 0) return el('span', { class: 'enlace-jug', title: 'Ver su ficha', text: nm, onclick: (ev) => { ev.stopPropagation(); location.hash = `#/jugador/${pid}`; } });
  return document.createTextNode(nm);
}

function tabPartidos(id, seg) {
  const c = el('div');
  if (!seg) {
    if (D.sigue(id)) c.append(el('div', { class: 'aviso', html: 'Descargando sus partidos… puede tardar ~1 minuto. Pulsa <b>⟳</b> (arriba) para comprobar.' }));
    else c.append(el('div', { class: 'aviso', html: 'Síguelo para ver sus partidos. Pulsa <b>☆ Seguir</b> arriba.' }));
    return c;
  }
  const partidos = seg.partidos || [];
  if (!partidos.length) { c.append(el('p', { class: 'silencio', text: 'Sin partidos registrados.' })); return c; }

  // agrupar por categoría dentro del torneo (id_comp): un torneo con 2 categorías
  // se muestra como dos bloques distintos. El nombre del torneo está en p.torneo.
  const grupos = new Map();
  for (const p of partidos) {
    // separa también por modalidad: un torneo de equipos mezcla individuales y dobles,
    // y cada modalidad va en su propia tabla (columnas distintas).
    const base = p.id_comp ?? p.id_campeonato ?? p.torneo ?? '—';
    const k = base + '|' + (p.dobles ? 'D' : 'S');
    if (!grupos.has(k)) grupos.set(k, { nombre: p.torneo || '—', cat: p.cat || '', dobles: !!p.dobles, ps: [] });
    grupos.get(k).ps.push(p);
  }
  // dentro de cada torneo, por fecha ascendente; torneos, el más reciente primero
  const arr = [...grupos.values()].map(g => {
    g.ps.sort((a, b) => msFecha(a.fecha) - msFecha(b.fecha));
    g.max = Math.max(...g.ps.map(x => msFecha(x.fecha)));
    return g;
  }).sort((a, b) => b.max - a.max);

  // Ronda real: la ficha trae, por torneo, sus partidos con 'ronda' (nº de partidos
  // de esa ronda) y el tipo de cuadro. Solo se traduce en eliminatoria (tipo_cuadro==1);
  // en liga se conserva la jornada. Se cruza por torneo + rival (y por posición si falla).
  const fichaIdx = new Map();
  for (const t of (seg.ficha || [])) {
    if (t.tipo_cuadro != 1) continue; // solo eliminatoria
    const ms = (t.partidos || []).filter(m => m.rival && normNom(m.rival) !== 'BYE')
      .map(m => ({ rival: normNom(m.rival), ronda: Number(m.ronda) }));
    if (!ms.length) continue;
    const k = normNom(t.nombre);
    if (!fichaIdx.has(k)) fichaIdx.set(k, []);
    fichaIdx.get(k).push({ edad: normNom(t.nombre_edad || t.categoria || ''), matches: ms });
  }
  function fichaDeGrupo(g) {
    const k = normNom(g.nombre);
    let cands = fichaIdx.get(k);
    if (!cands) for (const [kk, v] of fichaIdx) { if (kk && (kk.includes(k.slice(0, 16)) || k.includes(kk.slice(0, 16)))) { cands = v; break; } }
    if (!cands || !cands.length) return null;
    if (cands.length === 1) return cands[0];
    const gc = normNom(g.cat);
    return cands.find(c => c.edad && gc && (c.edad.includes(gc) || gc.includes(c.edad))) || cands[0];
  }
  for (const g of arr) {
    const fich = fichaDeGrupo(g);
    const n = g.ps.length;
    g.rondas = new Array(n).fill(null);
    if (!fich) continue;
    const rivs = fich.matches.map(m => m.rival), rnd = fich.matches.map(m => m.ronda);
    const usado = new Array(rivs.length).fill(false);
    g.ps.forEach((p, i) => { // 1) por rival
      const nr = normNom(p.id_local === id ? p.visitante : p.local);
      const j = rivs.findIndex((r, k) => !usado[k] && r === nr);
      if (j >= 0) { usado[j] = true; g.rondas[i] = rnd[j]; }
    });
    if (rivs.length === n) g.ps.forEach((p, i) => { // 2) relleno posicional si cuadran los conteos
      if (g.rondas[i] == null) { const j = usado.findIndex(u => !u); if (j >= 0) { usado[j] = true; g.rondas[i] = rnd[j]; } }
    });
    g.rondas = g.rondas.map(r => (r == null ? null : (ETIQ_RONDA[r] || null)));
  }

  // ¿El jugador está en el lado local? En dobles su id está en uno de los 4 slots.
  const esLocal = p => (p.dobles && p.dob)
    ? (p.dob.l.some(x => Number(x[0]) === id) || !p.dob.v.some(x => Number(x[0]) === id))
    : (p.id_local === id);

  let gTot = 0, pTot = 0;
  partidos.forEach(p => { if (!p.ganador) return; (p.ganador === (esLocal(p) ? 'local' : 'visitante')) ? gTot++ : pTot++; });
  c.append(el('p', { class: 'silencio', style: 'margin:.2rem 0 .8rem', text: `${partidos.length} partidos · ${gTot} ganados / ${pTot} perdidos` }));

  for (const g of arr) {
    const esDobles = g.dobles;
    const cont = el('div', { class: 'tarjeta bloque-torneo' });
    const f0 = (g.ps[0].fecha || '').slice(0, 10), f1 = (g.ps.at(-1).fecha || '').slice(0, 10);
    cont.append(el('div', { class: 'cab' }, [
      el('span', {}, [g.nombre,
        g.cat ? el('span', { class: 'badge verde', style: 'margin-left:.5rem', text: g.cat }) : '',
        esDobles ? el('span', { class: 'badge azul', style: 'margin-left:.4rem', text: 'Dobles' }) : '']),
      el('span', { class: 'silencio', text: f0 === f1 ? f0 : `${f0} – ${f1}` }),
    ]));

    const tbody = el('tbody');
    g.ps.forEach((p, i) => {
      const local = esLocal(p);
      const gano = p.ganador && p.ganador === (local ? 'local' : 'visitante');
      const perdio = p.ganador && !gano;
      const detalle = (p.sets || []).map(s => {
        const a = local ? s[0] : s[1], b = local ? s[1] : s[0];
        return s.length > 2 ? `${a}-${b}(${local ? s[2] : s[3]})` : `${a}-${b}`;
      }).join(' ');
      const res = detalle || (p.mostrar_resultado == 1 ? '' : (p.estado || '—'));
      const ronda = g.rondas[i] || p.ronda || ''; // ronda real si se pudo cruzar; si no, la jornada

      const celdas = [
        el('td', { class: 'col-fecha', text: (p.fecha || '').slice(0, 10) }),
        el('td', { class: 'col-ronda', text: ronda, title: g.rondas[i] ? (p.ronda || '') : '' }),
      ];
      if (esDobles && p.dob) {
        const mi = local ? p.dob.l : p.dob.v, otro = local ? p.dob.v : p.dob.l;
        const comp = mi.find(x => Number(x[0]) !== id) || mi[0] || [0, '—'];
        const tdComp = el('td', { class: 'col-rival' }, [enlaceJug(comp[1], comp[0])]);
        const tdRiv = el('td', { class: 'col-rival' });
        otro.forEach((x, idx) => { if (idx) tdRiv.append(document.createTextNode(' / ')); tdRiv.append(enlaceJug(x[1], x[0])); });
        celdas.push(tdComp, tdRiv);
      } else {
        const rival = local ? p.visitante : p.local;
        const rid = Number(local ? p.id_visitante : p.id_local) || 0;
        celdas.push(rid
          ? el('td', { class: 'col-rival enlace', text: rival, title: 'Ver su ficha', onclick: (ev) => { ev.stopPropagation(); location.hash = `#/jugador/${rid}`; } })
          : el('td', { class: 'col-rival', text: rival }));
      }
      celdas.push(el('td', { class: 'col-res', text: res }), el('td', { class: 'col-gp', text: gano ? 'G' : perdio ? 'P' : '' }));
      tbody.append(el('tr', { class: gano ? 'fila-gano' : perdio ? 'fila-perdio' : '' }, celdas));
    });

    const cabeceras = esDobles
      ? ['Fecha', 'Ronda', 'Compañero', 'Rivales', 'Resultado', '']
      : ['Fecha', 'Ronda', 'Rival', 'Resultado', ''];
    const thead = el('thead', {}, el('tr', {}, cabeceras.map(t => el('th', { text: t }))));
    cont.append(el('div', { class: 'tabla-env' }, el('table', { class: 'partidos' }, [thead, tbody])));
    c.append(cont);
  }
  return c;
}

// ===========================================================================
// TORNEOS
// ===========================================================================
const estadoTor = { busca: '', soloSeguidos: false, soloTorneosSeg: true, col: {}, orden: 'start', asc: false };

// Botón de seguir torneo (para la tabla/tarjetas del listado).
function botonEstrellaTorneo(id) {
  const b = el('button', { class: 'estrella' + (D.sigueTorneo(id) ? ' on' : ''), text: D.sigueTorneo(id) ? '★' : '☆', title: 'Seguir torneo' });
  b.addEventListener('click', async (ev) => {
    ev.stopPropagation();
    b.disabled = true;
    try {
      const a = await D.alternarTorneoSeguido(id);
      b.className = 'estrella' + (a ? ' on' : ''); b.textContent = a ? '★' : '☆';
      if (a) refrescarRegistro('torneo', id, 'sus inscritos'); else toast('Dejaste de seguir el torneo.');
    } catch (e) { toast('No se pudo guardar: ' + e.message); }
    finally { b.disabled = false; }
  });
  return b;
}

async function pagTorneos() {
  cargando('Cargando torneos…');
  const torneos = await D.cargarTorneos();
  const indice = D.estado.indice || (D.estado.indice = (await gh.leerJson('data/indice_inscritos.json').catch(() => null)) || {});
  const seguidosSet = new Set((D.estado.config.seguidos || []).map(Number));
  const esEscritorio = window.matchMedia('(min-width: 820px)').matches;

  // Columnas: get() devuelve lo que se muestra/filtra; fecha ordena como texto YYYY-MM-DD.
  const finInsc = t => (indice[t.id]?.fin_inscripcion || '').slice(0, 10);
  const COLS_TOR = [
    { k: 'start', t: 'Inicio', get: t => (t.start || '').slice(0, 10) },
    { k: 'end', t: 'Fin', get: t => (t.end || '').slice(0, 10) },
    { k: 'fin_insc', t: 'Fin inscr.', get: t => finInsc(t) || '—' },
    { k: 'title', t: 'Torneo', get: t => t.title || '', ancho: true },
    { k: 'siglas', t: 'Fed.', get: t => t.siglas || '' },
  ];

  limpiar(vista());
  vista().append(el('div', { class: 'cabecera-pag' }, [
    el('h1', { text: 'Torneos', style: 'margin:0' }),
    el('span', { class: 'sub', text: `${torneos.length} en la ventana descargada` }),
  ]));

  const barra = el('div', { class: 'barra-filtros' });
  const busca = el('input', { type: 'search', class: 'busca', placeholder: 'Buscar torneo…', value: estadoTor.busca });
  busca.addEventListener('input', () => { estadoTor.busca = busca.value; actualizar(); });
  barra.append(busca);
  barra.append((() => { const b = el('button', { class: 'chip' + (estadoTor.soloSeguidos ? ' activo' : ''), text: '★ Con seguidos inscritos' }); b.addEventListener('click', () => { estadoTor.soloSeguidos = !estadoTor.soloSeguidos; b.classList.toggle('activo'); actualizar(); }); return b; })());
  barra.append((() => { const b = el('button', { class: 'chip' + (estadoTor.soloTorneosSeg ? ' activo' : ''), text: '★ Torneos que sigo' }); b.addEventListener('click', () => { estadoTor.soloTorneosSeg = !estadoTor.soloTorneosSeg; b.classList.toggle('activo'); actualizar(); }); return b; })());
  vista().append(barra);

  function filtrar() {
    const q = estadoTor.busca.toLowerCase();
    let l = torneos;
    if (q) l = l.filter(t => (t.title || '').toLowerCase().includes(q) || (t.siglas || '').toLowerCase().includes(q) || (t.provincia || '').toLowerCase().includes(q));
    if (estadoTor.soloSeguidos) l = l.filter(t => (indice[t.id]?.seguidos || []).some(id => seguidosSet.has(Number(id))));
    if (estadoTor.soloTorneosSeg) l = l.filter(t => D.sigueTorneo(t.id));
    for (const c of COLS_TOR) {
      const f = (estadoTor.col[c.k] || '').trim().toLowerCase();
      if (f) l = l.filter(t => String(c.get(t)).toLowerCase().includes(f));
    }
    const col = COLS_TOR.find(c => c.k === estadoTor.orden) || COLS_TOR[0];
    const dir = estadoTor.asc ? 1 : -1;
    return [...l].sort((a, b) => {
      const va = col.get(a), vb = col.get(b);
      if (col.k === 'fin_insc') { const na = va === '—', nb = vb === '—'; if (na && nb) return 0; if (na) return 1; if (nb) return -1; }
      const r = (col.k === 'title' || col.k === 'siglas') ? String(va).localeCompare(String(vb), 'es') : (va < vb ? -1 : va > vb ? 1 : 0);
      return r * dir;
    });
  }

  function badgesTorneo(t) {
    const info = indice[t.id];
    const tieneSeguidos = info && (info.seguidos || []).some(id => seguidosSet.has(Number(id)));
    const b = [];
    if (info) b.push(el('span', { class: 'badge verde', text: 'Inscritos' }));
    if (tieneSeguidos) b.push(el('span', { class: 'badge', text: '★ seguidos' }));
    if (D.sigueTorneo(t.id)) b.push(el('span', { class: 'badge azul', text: 'Siguiendo' }));
    return b;
  }

  const cont = el('div'); vista().append(cont);
  const contador = el('p', { class: 'silencio', style: 'margin:.3rem 0 .6rem' });
  let cuerpo;

  if (esEscritorio) {
    const trHead = el('tr'), trFiltro = el('tr'), headerThs = [], filtroThs = [];
    const flecha = k => (estadoTor.orden === k ? (estadoTor.asc ? ' ▲' : ' ▼') : '');
    for (const c of COLS_TOR) {
      const th = el('th', { class: 'col-head' + (c.ancho ? ' ancho' : ''), text: c.t + flecha(c.k) });
      th.addEventListener('click', () => {
        if (estadoTor.orden === c.k) estadoTor.asc = !estadoTor.asc; else { estadoTor.orden = c.k; estadoTor.asc = true; }
        [...trHead.children].forEach((h, i) => { if (COLS_TOR[i]) h.textContent = COLS_TOR[i].t + flecha(COLS_TOR[i].k); });
        actualizar();
      });
      headerThs.push(th); trHead.append(th);
      const thf = el('th', { class: 'col-filtro' });
      const inp = el('input', { class: 'f-col', type: 'text', placeholder: 'filtrar…', value: estadoTor.col[c.k] || '' });
      inp.addEventListener('click', e => e.stopPropagation());
      inp.addEventListener('input', () => { estadoTor.col[c.k] = inp.value; actualizar(); });
      thf.append(inp); filtroThs.push(thf); trFiltro.append(thf);
    }
    const thS = el('th', { class: 'col-head', text: '' }); headerThs.push(thS); trHead.append(thS);
    const thSf = el('th', { class: 'col-filtro' }); filtroThs.push(thSf); trFiltro.append(thSf);
    const tbody = el('tbody'); cuerpo = tbody;
    const tabla = el('table', { class: 'rk' }, [el('thead', {}, [trHead, trFiltro]), tbody]);
    cont.append(contador, el('div', { class: 'tarjeta tabla-rk' }, tabla));
    requestAnimationFrame(() => {
      const barraH = document.querySelector('.barra-sup').offsetHeight;
      const hRow = tabla.tHead.rows[0].offsetHeight;
      headerThs.forEach(th => (th.style.top = barraH + 'px'));
      filtroThs.forEach(th => (th.style.top = (barraH + hRow) + 'px'));
    });
  } else {
    cuerpo = el('div', { class: 'tarjeta' });
    cont.append(contador, cuerpo);
  }

  function filaTablaTorneo(t) {
    const tr = el('tr', { onclick: () => (location.hash = `#/torneo/${t.id}`) });
    tr.append(el('td', { class: 'num', text: COLS_TOR[0].get(t) }));
    tr.append(el('td', { class: 'num', text: COLS_TOR[1].get(t) }));
    tr.append(el('td', { class: 'num', text: COLS_TOR[2].get(t) }));
    const tdNom = el('td'); tdNom.append(el('div', {}, [t.title || '', ...badgesTorneo(t).map(b => { b.style.marginLeft = '.35rem'; return b; })]));
    tr.append(tdNom);
    tr.append(el('td', { text: t.siglas || '', title: t.federacion || '' }));
    const tdEst = el('td'); tdEst.append(botonEstrellaTorneo(t.id)); tr.append(tdEst);
    return tr;
  }
  function filaTarjetaTorneo(t) {
    const badges = el('div', { style: 'display:flex; gap:.3rem; flex-wrap:wrap; margin-top:.2rem' }, badgesTorneo(t));
    const fi = finInsc(t);
    return el('div', { class: 'fila-jug', onclick: () => (location.hash = `#/torneo/${t.id}`) }, [
      el('div', { class: 'jug-info' }, [
        el('div', { class: 'jug-nom', text: t.title }),
        el('div', { class: 'jug-meta', text: `${(t.start || '').slice(0, 10)} → ${(t.end || '').slice(0, 10)} · ${t.siglas || ''}${fi ? ' · inscr. hasta ' + fi : ''}` }),
        badges,
      ]),
      botonEstrellaTorneo(t.id),
    ]);
  }

  function actualizar() {
    const l = filtrar();
    contador.textContent = `${l.length} torneos`;
    limpiar(cuerpo);
    for (const t of l) cuerpo.append(esEscritorio ? filaTablaTorneo(t) : filaTarjetaTorneo(t));
    if (!l.length) cuerpo.append(esEscritorio ? el('tr', {}, el('td', { colspan: 6, class: 'p1 silencio', text: 'No hay torneos con estos filtros.' })) : el('div', { class: 'p1 silencio', text: 'No hay torneos con estos filtros.' }));
  }
  actualizar();
}

// ===========================================================================
// TORNEO
// ===========================================================================

// Abre el PDF del cuadro (guardado en el repo privado) en una pestaña nueva. El PDF
// de iSquad exige token y no admite CORS, así que lo baja el descargador y aquí se
// lee por la API de GitHub como blob. La pestaña se abre YA (en el gesto del clic)
// para que el navegador no la bloquee, y luego se le asigna la URL del blob.
async function abrirCuadroPdf(boton, ruta) {
  const win = window.open('', '_blank');
  const txt = boton.textContent;
  boton.disabled = true; boton.textContent = 'Abriendo…';
  try {
    const blob = await gh.leerBlob(ruta, { cache: 'no-store' });
    if (!blob) { if (win) win.close(); toast('El PDF del cuadro aún no está disponible.'); return; }
    const url = URL.createObjectURL(blob);
    if (win) win.location = url; else window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    if (win) win.close();
    toast('No se pudo abrir el cuadro: ' + e.message);
  } finally {
    boton.disabled = false; boton.textContent = txt;
  }
}

async function pagTorneo(id) {
  cargando('Cargando torneo…');
  const torneos = await D.cargarTorneos();
  const t = torneos.find(x => x.id === id) || { id, title: `Torneo ${id}` };
  const insc = await D.cargarInscritos(id).catch(() => null);

  limpiar(vista());
  vista().append(botonVolver('#/torneos'));
  const cab = el('div', { class: 'tarjeta p1', style: 'margin-top:.7rem' });
  cab.append(el('h1', { style: 'margin:0 0 .3rem', text: t.title }));
  cab.append(el('div', { class: 'silencio', text: `${(t.start || '').slice(0, 10)} → ${(t.end || '').slice(0, 10)}${t.federacion ? ' · ' + t.federacion : ''}` }));
  const acciones = el('div', { style: 'display:flex; gap:.5rem; flex-wrap:wrap; margin-top:.7rem' });
  acciones.append(el('a', { class: 'btn btn-peq', href: `https://resultadostenis.isquad.es/17/campeonato/${id}`, target: '_blank', rel: 'noopener', text: 'Ver en iSquad ↗' }));
  const bSeg = el('button', { class: 'btn btn-peq ' + (D.sigueTorneo(id) ? 'activo-seguir' : ''), text: D.sigueTorneo(id) ? '★ Siguiendo torneo' : '☆ Seguir torneo' });
  bSeg.addEventListener('click', async () => {
    bSeg.disabled = true;
    try { const a = await D.alternarTorneoSeguido(id); bSeg.className = 'btn btn-peq ' + (a ? 'activo-seguir' : ''); bSeg.textContent = a ? '★ Siguiendo torneo' : '☆ Seguir torneo'; if (a) refrescarRegistro('torneo', id, 'sus inscritos'); else toast('Dejaste de seguir el torneo.'); }
    catch (e) { toast('Error: ' + e.message); } finally { bSeg.disabled = false; }
  });
  acciones.append(bSeg);
  cab.append(acciones);
  vista().append(cab);

  if (!insc) {
    vista().append(el('div', { class: 'aviso', style: 'margin-top:1rem', html: 'Todavía no hay inscritos descargados de este torneo. Si es de fuera de la Comunidad Valenciana, pulsa <b>☆ Seguir torneo</b> y llegarán en la próxima actualización.' }));
    return;
  }

  const seguidosSet = new Set((D.estado.config.seguidos || []).map(Number));
  for (const p of insc.pruebas) {
    const cont = el('div', { class: 'tarjeta bloque-torneo', style: 'margin-top:1rem' });
    const cuerpo = el('div');
    let abierto = true;
    const estrellas = estrellasCuadro(p.inscritos, p.sexo);
    // Suma de las 8 mejores valoraciones (Art.3): es la cifra que fija las estrellas del cuadro.
    const sv = valoracionTop8(p.inscritos, p.sexo);
    const sumaTop8 = sv > 0 ? sv : null;
    const panelPts = estrellas ? panelPuntosRonda(estrellas, p.categoria, sumaTop8) : null;
    const insignia = estrellas
      ? el('span', {
        class: 'estrellas clic',
        title: `${estrellas} estrella${estrellas === 1 ? '' : 's'} de nivel — pulsa para ver los puntos por ronda`,
        text: `★ ${estrellas}`,
        onclick: (e) => { e.stopPropagation(); panelPts.style.display = panelPts.style.display === 'none' ? '' : 'none'; },
      })
      : document.createTextNode('');
    const cab2 = el('div', { class: 'cab', onclick: () => { abierto = !abierto; cuerpo.style.display = abierto ? '' : 'none'; } }, [
      el('span', {}, [
        el('span', { text: `${p.categoria} ${p.sexo}` }),
        insignia,
        p.cuadro_sorteado ? el('span', { class: 'tag-cuadro', title: p.cuadro_visible === false ? 'El cuadro ya está sorteado (aún no publicado en la web de iSquad)' : 'El cuadro ya está sorteado', text: '✓ Cuadro sorteado' }) : document.createTextNode(''),
      ]),
      el('span', { class: 'silencio', text: `${p.inscritos.length} inscritos${p.fecha_sorteo ? ' · sorteo ' + p.fecha_sorteo : ''}` }),
    ]);
    cont.append(cab2);
    if (panelPts) cont.append(panelPts);
    if (p.cuadro_sorteado && p.cuadro_pdf) {
      const bPdf = el('button', { class: 'btn btn-peq btn-cuadro', text: '📄 Ver cuadro (PDF)' });
      bPdf.addEventListener('click', (e) => { e.stopPropagation(); abrirCuadroPdf(bPdf, p.cuadro_pdf); });
      cont.append(el('div', { class: 'cuadro-acciones' }, bPdf));
    }
    // ordenar: no bajas primero, por posición (0/null al final), bajas al final
    const ord = [...p.inscritos].sort((a, b) => {
      if (a.baja !== b.baja) return a.baja ? 1 : -1;
      const pa = a.posicion || 1e9, pb = b.posicion || 1e9;
      return pa - pb;
    });
    if (ord.length) {
      const tabla = el('table', { class: 'insc' }, [
        el('thead', {}, el('tr', {}, [
          el('th', { class: 'num', text: '#' }),
          el('th', { text: 'Jugador' }),
          el('th', { text: 'Club' }),
          el('th', { text: 'Nacimiento' }),
          el('th', { class: 'num', text: 'Pos.' }),
          el('th', { class: 'num', text: 'Puntos' }),
          el('th', { class: 'num', text: 'Puntos reales' }),
          el('th', { class: 'num', text: 'Otorga' }),
        ])),
      ]);
      const tb = el('tbody');
      ord.forEach((x, i) => {
        const mio = seguidosSet.has(Number(x.id));
        // puntos_otorga del ranking: por id y, si falla (id ofuscado para jugadores nuevos), por licencia
        const rk = (x.id != null ? D.estado.jugadores.get(Number(x.id)) : null)
          || (x.licencia != null ? D.estado.jugadoresPorLic?.get(String(x.licencia)) : null);
        const otorga = rk && rk.puntos_otorga != null ? num(rk.puntos_otorga) : '—';
        // puntos reales: índice precalculado (seguidos + inscritos descargados)
        const reales = x.id != null ? D.estado.puntosReales?.[String(x.id)] : null;
        tb.append(el('tr', { class: (x.baja ? 'baja ' : '') + (mio ? 'destacado' : ''), onclick: () => x.id && (location.hash = `#/jugador/${x.id}`) }, [
          el('td', { class: 'num', text: x.baja ? '—' : String(i + 1) }),
          el('td', {}, [el('span', {}, [(mio ? '★ ' : '') + x.nombre]), x.baja ? el('span', { class: 'badge', style: 'margin-left:.4rem', text: 'BAJA' }) : document.createTextNode('')]),
          el('td', { text: x.club || x.federacion || '—' }),
          el('td', { text: rk?.fecha_nacimiento || '—' }),
          el('td', { class: 'num', text: x.posicion ? `${num(x.posicion)}º` : '—' }),
          el('td', { class: 'num', text: x.posicion ? num(x.puntos) : '—' }),
          el('td', { class: 'num', text: reales == null ? '—' : num2(reales) }),
          el('td', { class: 'num', text: otorga }),
        ]));
      });
      tabla.append(tb);
      cuerpo.append(el('div', { class: 'tabla-env' }, tabla));
    } else {
      cuerpo.append(el('div', { class: 'p1 silencio', text: 'Sin inscritos.' }));
    }
    cont.append(cuerpo);
    vista().append(cont);
  }
}

// ===========================================================================
// AJUSTES
// ===========================================================================
const CATEGORIAS_CONOCIDAS = ['Sub-10', 'Alevín Sub-12', 'Infantil Sub-14', 'Cadete Sub-16', 'Absoluta'];

async function pagConfig() {
  limpiar(vista());
  vista().append(el('h1', { text: 'Ajustes' }));
  const cfg = D.estado.config;

  // categorías
  const c1 = el('div', { class: 'tarjeta p1' });
  c1.append(el('h2', { style: 'margin-top:0', text: 'Categorías (masculino)' }));
  c1.append(el('p', { class: 'silencio', style: 'font-size:.85rem', text: 'Deciden qué inscritos se descargan y qué pruebas se muestran en los torneos.' }));
  const checks = {};
  CATEGORIAS_CONOCIDAS.forEach(cat => {
    const id = 'cat_' + cat.replace(/\W/g, '');
    const chk = el('input', { type: 'checkbox', id, style: 'width:auto; margin-right:.5rem' });
    if ((cfg.categorias || []).some(c => c.trim().toLowerCase() === cat.toLowerCase())) chk.checked = true;
    checks[cat] = chk;
    c1.append(el('label', { for: id, style: 'display:flex; align-items:center; color:var(--texto); margin:.3rem 0' }, [chk, cat]));
  });
  c1.append(el('button', { class: 'btn btn-primario', style: 'margin-top:.6rem', text: 'Guardar categorías',
    onclick: async (ev) => {
      const sel = CATEGORIAS_CONOCIDAS.filter(cat => checks[cat].checked);
      ev.target.disabled = true;
      try { await D.guardarCategorias(sel); toast('Categorías guardadas. Se aplican en la próxima actualización.'); }
      catch (e) { toast('Error: ' + e.message); } finally { ev.target.disabled = false; }
    } }));
  vista().append(c1);

  // seguidos
  const c2 = el('div', { class: 'tarjeta p1', style: 'margin-top:1rem' });
  c2.append(el('h2', { style: 'margin-top:0', text: `Jugadores seguidos (${(cfg.seguidos || []).length})` }));
  if (!(cfg.seguidos || []).length) c2.append(el('p', { class: 'silencio', text: 'Aún no sigues a nadie. Pulsa la estrella en el ranking.' }));
  (cfg.seguidos || []).forEach(id => {
    const j = D.estado.jugadores.get(Number(id));
    c2.append(el('div', { class: 'fila-jug' }, [
      el('div', { class: 'jug-info', onclick: () => (location.hash = `#/jugador/${id}`) }, [
        el('div', { class: 'jug-nom', text: j ? j.nombre_completo : `Jugador ${id}` }),
        el('div', { class: 'jug-meta', text: j ? (j.nombre_club || '') : '' }),
      ]),
      el('button', { class: 'btn btn-peq', text: 'Quitar', onclick: async (ev) => { ev.target.disabled = true; try { await D.alternarSeguido(id); pagConfig(); } catch (e) { toast(e.message); } } }),
    ]));
  });
  vista().append(c2);

  // torneos seguidos
  const c3 = el('div', { class: 'tarjeta p1', style: 'margin-top:1rem' });
  c3.append(el('h2', { style: 'margin-top:0', text: `Torneos seguidos (${(cfg.torneos_seguidos || []).length})` }));
  const tors = await D.cargarTorneos();
  if (!(cfg.torneos_seguidos || []).length) c3.append(el('p', { class: 'silencio', text: 'Sigue un torneo desde su página para descargar sus inscritos.' }));
  (cfg.torneos_seguidos || []).forEach(id => {
    const t = tors.find(x => x.id === Number(id));
    c3.append(el('div', { class: 'fila-jug' }, [
      el('div', { class: 'jug-info', onclick: () => (location.hash = `#/torneo/${id}`) }, [el('div', { class: 'jug-nom', text: t ? t.title : `Torneo ${id}` })]),
      el('button', { class: 'btn btn-peq', text: 'Quitar', onclick: async (ev) => { ev.target.disabled = true; try { await D.alternarTorneoSeguido(id); pagConfig(); } catch (e) { toast(e.message); } } }),
    ]));
  });
  vista().append(c3);

  // datos / actualización
  const c4 = el('div', { class: 'tarjeta p1', style: 'margin-top:1rem' });
  c4.append(el('h2', { style: 'margin-top:0', text: 'Datos' }));
  const m = D.estado.meta;
  c4.append(el('p', { class: 'silencio', style: 'font-size:.85rem', html: `Última actualización: <b>${new Date(m.generado).toLocaleString('es-ES')}</b><br>Ranking: ${m.ranking?.descripcion} (${m.ranking?.fecha})<br>Torneos: ${m.contadores?.torneos ?? '—'} · con inscritos: ${m.contadores?.torneos_con_inscritos ?? '—'}` }));
  c4.append(el('p', { class: 'silencio', style: 'font-size:.82rem; margin:.5rem 0 0', html: 'Los datos se descargan automáticamente en el ordenador (tarea programada, 2 veces al día): iSquad no permite descargas desde servidores externos. Cuando quieras ver lo más reciente, pulsa <b>⟳</b> arriba para recargar.' }));
  vista().append(c4);

  // conexión
  const c5 = el('div', { class: 'tarjeta p1', style: 'margin-top:1rem' });
  c5.append(el('h2', { style: 'margin-top:0', text: 'Conexión' }));
  c5.append(el('p', { class: 'silencio', text: `${gh.conexion.owner}/${gh.conexion.repo} (rama ${gh.conexion.rama})` }));
  c5.append(el('button', { class: 'btn', text: 'Cambiar o desconectar', onclick: () => { gh.conexion.borrar(); iniciado = false; pantallaConectar(); } }));
  vista().append(c5);
}

// --- init -------------------------------------------------------------------
$('#btn-recargar').addEventListener('click', async () => {
  iniciado = false; D.estado.torneos = null; D.estado.indice = null;
  cargando('Recargando…');
  try { await D.limpiarCache(); await D.cargarTodo(); iniciado = true; enrutar(); toast('Datos recargados.'); }
  catch (e) { toast('Error: ' + e.message); }
});
window.addEventListener('hashchange', enrutar);
enrutar();

// registra el service worker (modo app / sin conexión parcial) y, cuando se activa
// una versión nueva, recarga automáticamente para que siempre veas lo último.
if ('serviceWorker' in navigator) {
  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!recargando) { recargando = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
