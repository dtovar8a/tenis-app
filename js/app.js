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
async function enrutar() {
  const hash = location.hash || '#/ranking';
  const partes = hash.slice(2).split('/'); // "ranking" | "jugador/123"

  if (!gh.conexion.configurada) return pantallaConectar();

  if (!iniciado) {
    cargando('Conectando con tus datos…');
    try { await D.cargarTodo(); iniciado = true; $('#btn-recargar').hidden = false; }
    catch (e) { return pantallaConectar(e.message); }
  }

  const sec = partes[0] || 'ranking';
  pintarNav(['jugador'].includes(sec) ? 'ranking' : ['torneo'].includes(sec) ? 'torneos' : sec);
  vista().classList.toggle('ancho-completo', sec === 'ranking'); // el listado usa todo el ancho
  try {
    if (sec === 'ranking') return pagRanking();
    if (sec === 'jugador') return pagJugador(Number(partes[1]));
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
const estadoRk = { busca: '', soloSeguidos: false, misCategorias: false, cat: '', fed: '', col: {}, limite: 100, orden: 'posicion', asc: true };

// Columnas de la tabla (escritorio). disp: cómo se muestra; num: filtro numérico con operadores.
const COLS_TABLA = [
  { k: 'posicion', t: 'Pos.', num: true, cls: 'num' },
  { k: 'nombre_completo', t: 'Jugador' },
  { k: 'nombre_club', t: 'Club', disp: v => v || '—' },
  { k: 'edad', t: 'Edad' },
  { k: 'nombre_territorial', t: 'Federación', disp: v => (v || '').replace('FEDERACION ', 'Fed. ') },
  { k: 'puntos', t: 'Puntos', num: true, cls: 'num', disp: v => num(v) },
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

function botonEstrella(id) {
  const b = el('button', { class: 'estrella' + (D.sigue(id) ? ' on' : ''), text: D.sigue(id) ? '★' : '☆', title: 'Seguir' });
  b.addEventListener('click', async (ev) => {
    ev.stopPropagation();
    b.disabled = true;
    try { const ahora = await D.alternarSeguido(id); b.className = 'estrella' + (ahora ? ' on' : ''); b.textContent = ahora ? '★' : '☆'; toast(ahora ? 'Siguiendo. Se descargarán sus partidos en la próxima actualización.' : 'Dejaste de seguir.'); }
    catch (e) { toast('No se pudo guardar: ' + e.message); }
    finally { b.disabled = false; }
  });
  return b;
}

function filaTarjeta(j) {
  return el('div', { class: 'fila-jug', onclick: () => (location.hash = `#/jugador/${j.id_jugador}`) }, [
    el('div', { class: 'pos', text: j.posicion }),
    el('div', { class: 'jug-info' }, [
      el('div', { class: 'jug-nom', text: j.nombre_completo }),
      el('div', { class: 'jug-meta', text: `${j.nombre_club || '—'} · ${j.edad || ''}` }),
    ]),
    el('div', { class: 'pts', text: num(j.puntos) }),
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
async function pagJugador(id) {
  cargando('Cargando jugador…');
  const base = D.estado.jugadores.get(id);
  const seg = await D.cargarSeguido(id).catch(() => null);
  const datos = base || seg?.base;
  if (!datos) { limpiar(vista()); vista().append(el('div', { class: 'aviso', text: 'Jugador no encontrado en el ranking actual.' })); return; }

  const preinscrito = await D.torneosInscrito(id).catch(() => []);

  limpiar(vista());
  vista().append(el('a', { href: '#/ranking', class: 'btn btn-peq', text: '← Ranking' }));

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
  let activa = 'resumen';
  function pintarTab() {
    [...pestanas.children].forEach((b, i) => b.className = tabs[i][0] === activa ? 'activo' : '');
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
    try { const a = await D.alternarSeguido(id); b.className = 'btn ' + (a ? 'activo-seguir' : 'btn-primario'); b.textContent = a ? '★ Siguiendo' : '☆ Seguir'; toast(a ? 'Siguiendo. Sus partidos llegarán en la próxima actualización.' : 'Dejaste de seguir.'); }
    catch (e) { toast('Error: ' + e.message); } finally { b.disabled = false; }
  });
  return b;
}

function tabResumen(datos, seg, preinscrito = []) {
  const c = el('div');
  // torneos en los que está preinscrito (de los datos descargados)
  if (preinscrito.length) {
    c.append(el('h2', { text: `Preinscrito en (${preinscrito.length})` }));
    const cont = el('div', { class: 'tarjeta' });
    preinscrito.forEach(t => cont.append(el('div', { class: 'fila-jug', onclick: () => (location.hash = `#/torneo/${t.id}`) }, [
      el('div', { class: 'jug-info' }, [
        el('div', { class: 'jug-nom', text: t.title }),
        el('div', { class: 'jug-meta', text: `${(t.start || '').slice(0, 10)} → ${(t.end || '').slice(0, 10)}${t.siglas ? ' · ' + t.siglas : ''}` }),
      ]),
      el('span', { class: 'silencio', text: '›' }),
    ])));
    c.append(cont);
  } else if (D.sigue(datos.id_jugador)) {
    c.append(el('p', { class: 'silencio', style: 'margin:.2rem 0 .8rem', text: 'No aparece inscrito en ningún torneo de los descargados (Comunidad Valenciana y torneos seguidos, en tus categorías).' }));
  }
  // torneos que computan (de la ficha) si está seguido
  if (seg?.ficha?.length) {
    const comp = seg.ficha.filter(t => t.es_computable);
    c.append(el('h2', { text: `Torneos que computan (${comp.length})` }));
    const cont = el('div', { class: 'tarjeta' });
    comp.forEach(t => cont.append(el('div', { class: 'partido' }, [
      el('div', { class: 'vs' }, [el('div', { text: t.nombre }), el('div', { class: 'sets', text: `${t.fecha_mostrar} · ${t.categoria?.trim?.() || ''}` })]),
      el('div', { class: 'marcador gano', text: `${t.puntos} pts` }),
    ])));
    c.append(cont);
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
function rondaCorta(r) { const m = String(r || '').match(/Jornada\s*(\d+)/i); return m ? 'J' + m[1] : (r || ''); }

function tabPartidos(id, seg) {
  const c = el('div');
  if (!seg) { c.append(el('div', { class: 'aviso', html: 'Síguelo para ver sus partidos. Pulsa <b>☆ Seguir</b> arriba.' })); return c; }
  const partidos = seg.partidos || [];
  if (!partidos.length) { c.append(el('p', { class: 'silencio', text: 'Sin partidos registrados.' })); return c; }

  // agrupar por torneo real (id_campeonato); el nombre está en p.torneo
  const grupos = new Map();
  for (const p of partidos) {
    const k = p.id_campeonato ?? p.torneo ?? '—';
    if (!grupos.has(k)) grupos.set(k, { nombre: p.torneo || '—', ps: [] });
    grupos.get(k).ps.push(p);
  }
  // dentro de cada torneo, por fecha ascendente; torneos, el más reciente primero
  const arr = [...grupos.values()].map(g => {
    g.ps.sort((a, b) => msFecha(a.fecha) - msFecha(b.fecha));
    g.max = Math.max(...g.ps.map(x => msFecha(x.fecha)));
    return g;
  }).sort((a, b) => b.max - a.max);

  let gTot = 0, pTot = 0;
  partidos.forEach(p => { if (!p.ganador) return; (p.ganador === (p.id_local === id ? 'local' : 'visitante')) ? gTot++ : pTot++; });
  c.append(el('p', { class: 'silencio', style: 'margin:.2rem 0 .8rem', text: `${partidos.length} partidos · ${gTot} ganados / ${pTot} perdidos` }));

  for (const g of arr) {
    const cont = el('div', { class: 'tarjeta bloque-torneo' });
    const f0 = (g.ps[0].fecha || '').slice(0, 10), f1 = (g.ps.at(-1).fecha || '').slice(0, 10);
    cont.append(el('div', { class: 'cab' }, [el('span', { text: g.nombre }), el('span', { class: 'silencio', text: f0 === f1 ? f0 : `${f0} – ${f1}` })]));

    const tbody = el('tbody');
    for (const p of g.ps) {
      const yl = p.id_local === id;
      const rival = yl ? p.visitante : p.local;
      const gano = p.ganador && p.ganador === (yl ? 'local' : 'visitante');
      const perdio = p.ganador && !gano;
      const detalle = (p.sets || []).map(s => {
        const a = yl ? s[0] : s[1], b = yl ? s[1] : s[0];
        return s.length > 2 ? `${a}-${b}(${yl ? s[2] : s[3]})` : `${a}-${b}`;
      }).join(' ');
      const res = detalle || (p.mostrar_resultado == 1 ? '' : (p.estado || '—'));
      tbody.append(el('tr', { class: gano ? 'fila-gano' : perdio ? 'fila-perdio' : '' }, [
        el('td', { class: 'col-fecha', text: (p.fecha || '').slice(0, 10) }),
        el('td', { class: 'col-ronda', text: rondaCorta(p.ronda) }),
        el('td', { class: 'col-rival', text: rival }),
        el('td', { class: 'col-res', text: res }),
        el('td', { class: 'col-gp', text: gano ? 'G' : perdio ? 'P' : '' }),
      ]));
    }
    const thead = el('thead', {}, el('tr', {}, [
      el('th', { text: 'Fecha' }), el('th', { text: 'Ronda' }), el('th', { text: 'Rival' }), el('th', { text: 'Resultado' }), el('th', { text: '' }),
    ]));
    cont.append(el('div', { class: 'tabla-env' }, el('table', { class: 'partidos' }, [thead, tbody])));
    c.append(cont);
  }
  return c;
}

// ===========================================================================
// TORNEOS
// ===========================================================================
const estadoTor = { mes: '', fed: '', busca: '', soloSeguidos: false };

function mesDe(fechaStr) { return (fechaStr || '').slice(0, 7); }
function nombreMes(ym) {
  if (!ym) return '';
  const [a, m] = ym.split('-');
  return new Date(a, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
}

async function pagTorneos() {
  cargando('Cargando torneos…');
  const torneos = await D.cargarTorneos();
  const indice = D.estado.indice || (D.estado.indice = (await gh.leerJson('data/indice_inscritos.json').catch(() => null)) || {});
  limpiar(vista());
  vista().append(el('h1', { text: 'Torneos' }));

  // meses presentes (por fecha de inicio)
  const meses = [...new Set(torneos.map(t => mesDe(t.start)).filter(Boolean))].sort().reverse();
  if (!estadoTor.mes && meses.length) estadoTor.mes = meses.includes(mesDe(new Date().toISOString())) ? mesDe(new Date().toISOString()) : meses[0];
  const feds = [...new Set(torneos.map(t => t.siglas).filter(Boolean))].sort();

  const barra = el('div', { class: 'barra-filtros' });
  const selMes = el('select'); selMes.append(el('option', { value: '', text: 'Todos los meses' }));
  meses.forEach(m => selMes.append(el('option', { value: m, text: nombreMes(m), selected: estadoTor.mes === m })));
  selMes.addEventListener('change', () => { estadoTor.mes = selMes.value; render(); });
  const selFed = el('select'); selFed.append(el('option', { value: '', text: 'Todas las federaciones' }));
  feds.forEach(f => selFed.append(el('option', { value: f, text: f, selected: estadoTor.fed === f })));
  selFed.addEventListener('change', () => { estadoTor.fed = selFed.value; render(); });
  const busca = el('input', { type: 'search', class: 'busca', placeholder: 'Buscar torneo…', value: estadoTor.busca });
  busca.addEventListener('input', () => { estadoTor.busca = busca.value; render(); });
  barra.append(selMes, selFed, busca);
  vista().append(barra);

  const barra2 = el('div', { class: 'barra-filtros' });
  barra2.append(el('button', { class: 'chip' + (estadoTor.soloSeguidos ? ' activo' : ''), text: '★ Con seguidos inscritos',
    onclick: () => { estadoTor.soloSeguidos = !estadoTor.soloSeguidos; render(); } }));
  vista().append(barra2);

  const cont = el('div'); vista().append(cont);
  const seguidosSet = new Set((D.estado.config.seguidos || []).map(Number));

  function render() {
    const q = estadoTor.busca.toLowerCase();
    let l = torneos;
    if (estadoTor.mes) l = l.filter(t => mesDe(t.start) === estadoTor.mes || mesDe(t.end) === estadoTor.mes);
    if (estadoTor.fed) l = l.filter(t => t.siglas === estadoTor.fed);
    if (q) l = l.filter(t => (t.title || '').toLowerCase().includes(q));
    if (estadoTor.soloSeguidos) l = l.filter(t => (indice[t.id]?.seguidos || []).some(id => seguidosSet.has(Number(id))));
    limpiar(cont);
    cont.append(el('p', { class: 'silencio', style: 'margin:.2rem 0 .6rem', text: `${l.length} torneos` }));
    const lista = el('div', { class: 'tarjeta' });
    for (const t of l) {
      const info = indice[t.id];
      const tieneSeguidos = info && (info.seguidos || []).some(id => seguidosSet.has(Number(id)));
      const badges = el('div', { style: 'display:flex; gap:.3rem; flex-wrap:wrap; margin-top:.2rem' });
      if (info) badges.append(el('span', { class: 'badge verde', text: 'Inscritos' }));
      if (tieneSeguidos) badges.append(el('span', { class: 'badge', text: '★ seguidos' }));
      if (D.sigueTorneo(t.id)) badges.append(el('span', { class: 'badge azul', text: 'Siguiendo' }));
      lista.append(el('div', { class: 'fila-jug', onclick: () => (location.hash = `#/torneo/${t.id}`) }, [
        el('div', { class: 'jug-info' }, [
          el('div', { class: 'jug-nom', text: t.title }),
          el('div', { class: 'jug-meta', text: `${(t.start || '').slice(0, 10)} → ${(t.end || '').slice(0, 10)} · ${t.siglas}${t.provincia ? ' · ' + t.provincia : ''}` }),
          badges,
        ]),
        el('span', { class: 'silencio', text: '›' }),
      ]));
    }
    if (!l.length) lista.append(el('div', { class: 'p1 silencio', text: 'No hay torneos con estos filtros.' }));
    cont.append(lista);
  }
  render();
}

// ===========================================================================
// TORNEO
// ===========================================================================
async function pagTorneo(id) {
  cargando('Cargando torneo…');
  const torneos = await D.cargarTorneos();
  const t = torneos.find(x => x.id === id) || { id, title: `Torneo ${id}` };
  const insc = await D.cargarInscritos(id).catch(() => null);

  limpiar(vista());
  vista().append(el('a', { href: '#/torneos', class: 'btn btn-peq', text: '← Torneos' }));
  const cab = el('div', { class: 'tarjeta p1', style: 'margin-top:.7rem' });
  cab.append(el('h1', { style: 'margin:0 0 .3rem', text: t.title }));
  cab.append(el('div', { class: 'silencio', text: `${(t.start || '').slice(0, 10)} → ${(t.end || '').slice(0, 10)}${t.federacion ? ' · ' + t.federacion : ''}` }));
  const acciones = el('div', { style: 'display:flex; gap:.5rem; flex-wrap:wrap; margin-top:.7rem' });
  acciones.append(el('a', { class: 'btn btn-peq', href: `https://resultadostenis.isquad.es/17/campeonato/${id}`, target: '_blank', rel: 'noopener', text: 'Ver en iSquad ↗' }));
  const bSeg = el('button', { class: 'btn btn-peq ' + (D.sigueTorneo(id) ? 'activo-seguir' : ''), text: D.sigueTorneo(id) ? '★ Siguiendo torneo' : '☆ Seguir torneo' });
  bSeg.addEventListener('click', async () => {
    bSeg.disabled = true;
    try { const a = await D.alternarTorneoSeguido(id); bSeg.className = 'btn btn-peq ' + (a ? 'activo-seguir' : ''); bSeg.textContent = a ? '★ Siguiendo torneo' : '☆ Seguir torneo'; toast(a ? 'Siguiendo torneo. Sus inscritos llegarán en la próxima actualización.' : 'Dejaste de seguir el torneo.'); }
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
    const cab2 = el('div', { class: 'cab', onclick: () => { abierto = !abierto; cuerpo.style.display = abierto ? '' : 'none'; } }, [
      el('span', { text: `${p.categoria} ${p.sexo}` }),
      el('span', { class: 'silencio', text: `${p.inscritos.length} inscritos${p.fecha_sorteo ? ' · sorteo ' + p.fecha_sorteo : ''}` }),
    ]);
    cont.append(cab2);
    // ordenar: no bajas primero, por posición (0/null al final), bajas al final
    const ord = [...p.inscritos].sort((a, b) => {
      if (a.baja !== b.baja) return a.baja ? 1 : -1;
      const pa = a.posicion || 1e9, pb = b.posicion || 1e9;
      return pa - pb;
    });
    ord.forEach((x, i) => {
      const mio = seguidosSet.has(Number(x.id));
      cuerpo.append(el('div', { class: 'partido' + (x.baja ? ' baja' : '') + (mio ? ' destacado' : ''), onclick: () => x.id && (location.hash = `#/jugador/${x.id}`) }, [
        el('div', { class: 'pos', text: x.baja ? '—' : (i + 1) }),
        el('div', { class: 'vs' }, [
          el('div', { text: (mio ? '★ ' : '') + x.nombre }),
          el('div', { class: 'sets', text: `${x.club || x.federacion || ''}${x.baja ? ' · BAJA' : ''}` }),
        ]),
        el('div', { class: 'marcador', text: x.posicion ? `${num(x.posicion)}º · ${num(x.puntos)}` : 'sin ranking' }),
      ]));
    });
    if (!p.inscritos.length) cuerpo.append(el('div', { class: 'p1 silencio', text: 'Sin inscritos.' }));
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
  const estadoRun = el('div', { class: 'silencio', style: 'font-size:.82rem; margin:.4rem 0' });
  c4.append(el('button', { class: 'btn btn-primario', text: 'Actualizar ahora',
    onclick: async (ev) => {
      ev.target.disabled = true; estadoRun.textContent = 'Lanzando descarga…';
      try { await gh.lanzarDescarga(); estadoRun.textContent = 'Descarga en marcha. Tarda 1-2 min; luego recarga la app.'; toast('Actualización lanzada.'); }
      catch (e) { estadoRun.textContent = e.message; } finally { ev.target.disabled = false; }
    } }));
  c4.append(estadoRun);
  gh.ultimaEjecucion().then(r => { if (r) estadoRun.textContent = `Última descarga: ${r.estado}${r.resultado ? ' / ' + r.resultado : ''} (${new Date(r.fecha).toLocaleString('es-ES')}).`; }).catch(() => {});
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
