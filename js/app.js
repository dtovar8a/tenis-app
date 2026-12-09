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
const estadoRk = { busca: '', soloSeguidos: false, misCategorias: false, cat: '', edad: '', fed: '', limite: 100, orden: 'posicion', asc: true };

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
  vista().append(el('div', { class: 'cabecera-pag' }, [
    el('h1', { text: 'Ranking', style: 'margin:0' }),
    el('span', { class: 'sub', text: `${r.descripcion} · ${r.fecha}` }),
  ]));

  // filtros
  const barra = el('div', { class: 'barra-filtros' });
  const busca = el('input', { type: 'search', class: 'busca', placeholder: 'Buscar por nombre, licencia o club…', value: estadoRk.busca });
  busca.addEventListener('input', () => { estadoRk.busca = busca.value; estadoRk.limite = 100; render(); });
  barra.append(busca);
  const chip = (txt, activo, on) => el('button', { class: 'chip' + (activo ? ' activo' : ''), text: txt, onclick: on });
  barra.append(chip('★ Seguidos', estadoRk.soloSeguidos, () => { estadoRk.soloSeguidos = !estadoRk.soloSeguidos; estadoRk.limite = 100; render(); }));
  barra.append(chip('Mis categorías', estadoRk.misCategorias, () => { estadoRk.misCategorias = !estadoRk.misCategorias; estadoRk.limite = 100; render(); }));
  vista().append(barra);

  // filtros select (edad y federación)
  const edades = [...new Set(D.estado.lista.map(j => j.edad).filter(Boolean))].sort();
  const feds = [...new Set(D.estado.lista.map(j => j.nombre_territorial).filter(Boolean))].sort();
  const barra2 = el('div', { class: 'barra-filtros' });
  const selEdad = el('select'); selEdad.append(el('option', { value: '', text: 'Todas las edades' }));
  edades.forEach(e => selEdad.append(el('option', { value: e, text: e, selected: estadoRk.cat === e })));
  selEdad.addEventListener('change', () => { estadoRk.cat = selEdad.value; estadoRk.limite = 100; render(); });
  const selFed = el('select', { style: 'flex:1 1 220px' }); selFed.append(el('option', { value: '', text: 'Todas las federaciones' }));
  feds.forEach(f => selFed.append(el('option', { value: f, text: f.replace('FEDERACION ', 'Fed. '), selected: estadoRk.fed === f })));
  selFed.addEventListener('change', () => { estadoRk.fed = selFed.value; estadoRk.limite = 100; render(); });
  barra2.append(el('div', { style: 'flex:0 0 auto' }, selEdad), selFed);
  vista().append(barra2);

  const cont = el('div');
  vista().append(cont);

  function render() {
    const lista = filtrarRanking();
    limpiar(cont);
    cont.append(el('p', { class: 'silencio', style: 'margin:.3rem 0 .6rem', text: `${num(lista.length)} jugadores` }));
    const esEscritorio = window.matchMedia('(min-width: 820px)').matches;
    const slice = lista.slice(0, estadoRk.limite);
    cont.append(esEscritorio ? tablaRanking(slice) : tarjetasRanking(slice));
    if (lista.length > estadoRk.limite) {
      cont.append(el('button', { class: 'btn', style: 'margin:1rem auto; display:block', text: `Cargar más (${num(lista.length - estadoRk.limite)} restantes)`,
        onclick: () => { estadoRk.limite += 200; render(); } }));
    }
  }
  render();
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

function tarjetasRanking(lista) {
  const cont = el('div', { class: 'tarjeta' });
  for (const j of lista) {
    const fila = el('div', { class: 'fila-jug', onclick: () => (location.hash = `#/jugador/${j.id_jugador}`) }, [
      el('div', { class: 'pos', text: j.posicion }),
      el('div', { class: 'jug-info' }, [
        el('div', { class: 'jug-nom', text: j.nombre_completo }),
        el('div', { class: 'jug-meta', text: `${j.nombre_club || '—'} · ${j.edad || ''}` }),
      ]),
      el('div', { class: 'pts', text: num(j.puntos) }),
      botonEstrella(j.id_jugador),
    ]);
    cont.append(fila);
  }
  return cont;
}

function tablaRanking(lista) {
  const cols = [
    ['posicion', 'Pos.', true], ['nombre_completo', 'Jugador', false], ['nombre_club', 'Club', false],
    ['edad', 'Edad', false], ['nombre_territorial', 'Federación', false], ['puntos', 'Puntos', true],
  ];
  const thead = el('tr');
  for (const [k, t] of cols) {
    const th = el('th', { text: t + (estadoRk.orden === k ? (estadoRk.asc ? ' ▲' : ' ▼') : '') });
    th.addEventListener('click', () => { if (estadoRk.orden === k) estadoRk.asc = !estadoRk.asc; else { estadoRk.orden = k; estadoRk.asc = true; } location.hash === '#/ranking' && pagRanking(); });
    thead.append(th);
  }
  thead.append(el('th', { text: '' }));
  const tbody = el('tbody');
  for (const j of lista) {
    const tr = el('tr', { onclick: () => (location.hash = `#/jugador/${j.id_jugador}`) }, [
      el('td', { class: 'num', text: j.posicion }),
      el('td', { text: j.nombre_completo }),
      el('td', { text: j.nombre_club || '—' }),
      el('td', { text: j.edad || '' }),
      el('td', { text: (j.nombre_territorial || '').replace('FEDERACION ', 'Fed. ') }),
      el('td', { class: 'num', text: num(j.puntos) }),
    ]);
    const tdEstrella = el('td'); tdEstrella.append(botonEstrella(j.id_jugador)); tr.append(tdEstrella);
    tbody.append(tr);
  }
  const tabla = el('table', { class: 'rk' }, [el('thead', {}, thead), tbody]);
  return el('div', { class: 'tabla-env tarjeta' }, tabla);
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

function tabPartidos(id, seg) {
  const c = el('div');
  if (!seg) { c.append(el('div', { class: 'aviso', html: 'Síguelo para ver sus partidos. Pulsa <b>☆ Seguir</b> arriba.' })); return c; }
  const partidos = seg.partidos || [];
  if (!partidos.length) { c.append(el('p', { class: 'silencio', text: 'Sin partidos registrados.' })); return c; }
  // agrupar por torneo manteniendo orden (ya vienen recientes primero)
  const grupos = new Map();
  for (const p of partidos) { const k = p.torneo || '—'; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(p); }
  for (const [torneo, ps] of grupos) {
    const cont = el('div', { class: 'tarjeta bloque-torneo' });
    cont.append(el('div', { class: 'cab' }, [el('span', { text: torneo }), el('span', { class: 'silencio', text: ps[0].categoria || '' })]));
    for (const p of ps) {
      const yoLocal = p.id_local === id;
      const rival = yoLocal ? p.visitante : p.local;
      const gano = p.ganador && (p.ganador === (yoLocal ? 'local' : 'visitante'));
      const perdio = p.ganador && !gano;
      const marc = p.mostrar_resultado == 1
        ? (yoLocal ? `${p.sets_local}-${p.sets_visitante}` : `${p.sets_visitante}-${p.sets_local}`)
        : (p.estado || '');
      const sets = (p.sets || []).map(s => {
        const g = yoLocal ? `${s[0]}-${s[1]}` : `${s[1]}-${s[0]}`;
        return s.length > 2 ? `${g}(${yoLocal ? s[2] : s[3]})` : g; // tie-break
      }).join('  ');
      cont.append(el('div', { class: 'partido' }, [
        el('div', { class: 'vs' }, [
          el('div', { text: `vs ${rival}` }),
          el('div', { class: 'sets', text: `${(p.fecha || '').slice(0, 10)}${sets ? ' · ' + sets : ''}` }),
        ]),
        el('div', { class: 'marcador ' + (gano ? 'gano' : perdio ? 'perdio' : ''), text: marc }),
      ]));
    }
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
  try { await D.cargarTodo(); iniciado = true; enrutar(); toast('Datos recargados.'); }
  catch (e) { toast('Error: ' + e.message); }
});
window.addEventListener('hashchange', enrutar);
enrutar();

// registra el service worker (modo app / sin conexión parcial)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
