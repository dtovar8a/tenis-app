// Capa de datos: carga los ficheros del repo (vía github.js) y cachea el ranking
// (que es grande) en IndexedDB para no volver a descargarlo si no ha cambiado.

import * as gh from './github.js';

// --- caché mínima en IndexedDB ---------------------------------------------

const DB = 'tenis-cache';
const STORE = 'kv';

function abrirDB() {
  return new Promise((ok, err) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => ok(req.result);
    req.onerror = () => err(req.error);
  });
}
async function cacheGet(clave) {
  const db = await abrirDB();
  return new Promise((ok, err) => {
    const r = db.transaction(STORE).objectStore(STORE).get(clave);
    r.onsuccess = () => ok(r.result); r.onerror = () => err(r.error);
  });
}
async function cacheSet(clave, valor) {
  const db = await abrirDB();
  return new Promise((ok, err) => {
    const r = db.transaction(STORE, 'readwrite').objectStore(STORE).put(valor, clave);
    r.onsuccess = () => ok(); r.onerror = () => err(r.error);
  });
}
export async function limpiarCache() {
  try {
    const db = await abrirDB();
    await new Promise((ok, err) => { const r = db.transaction(STORE, 'readwrite').objectStore(STORE).clear(); r.onsuccess = () => ok(); r.onerror = () => err(r.error); });
  } catch { /* sin caché que limpiar */ }
}

// --- estado en memoria ------------------------------------------------------

export const estado = {
  meta: null,
  ranking: null,     // { id_ranking, descripcion, fecha, cols, rows }
  jugadores: null,   // Map id_jugador -> objeto jugador (desde el ranking, deserializado)
  jugadoresPorLic: null, // Map licencia -> objeto jugador (para cruzar cuando el id del ranking está ofuscado)
  puntosReales: null, // objeto id_jugador -> puntos reales (suma de torneos que puntúan): seguidos + inscritos descargados
  config: null,      // config.json (seguidos, categorías, torneos seguidos)
  torneos: null,
};

// Convierte las filas compactas del ranking (arrays) en objetos.
function expandirRanking(r) {
  const idx = Object.fromEntries(r.cols.map((c, i) => [c, i]));
  const jugadores = r.rows.map(fila => {
    const o = {};
    for (const c of r.cols) o[c] = fila[idx[c]];
    o.nombre_completo = `${o.apellidos}, ${o.nombre}`;
    return o;
  });
  return jugadores;
}

export async function cargarTodo() {
  estado.meta = await gh.comprobar();
  estado.config = (await gh.leerJson('config.json', { cache: 'no-store' })) || {
    categorias: ['Sub-10', 'Alevín Sub-12'], seguidos: [], torneos_seguidos: [],
  };
  await cargarRanking();
  return estado;
}

// Descarga el ranking solo si cambió (clave = id+fecha del ranking en meta).
export async function cargarRanking() {
  const sello = `${estado.meta?.ranking?.id_ranking}-${estado.meta?.ranking?.fecha}`;
  const cacheado = await cacheGet('ranking');
  const valido = c => c && c.sello === sello && c.datos && Array.isArray(c.datos.rows) && c.datos.rows.length > 0;
  if (valido(cacheado)) {
    estado.ranking = cacheado.datos;
  } else {
    const r = await gh.leerJson('data/ranking.json', { cache: 'no-store' });
    if (!r || !Array.isArray(r.rows) || !r.rows.length) throw new Error('El fichero del ranking llegó vacío o incompleto. Pulsa ⟳ para reintentar.');
    estado.ranking = r;
    await cacheSet('ranking', { sello, datos: r }).catch(() => {});
  }
  const jugadores = expandirRanking(estado.ranking);
  estado.lista = jugadores;
  estado.jugadores = new Map(jugadores.map(j => [j.id_jugador, j]));
  // Índice por licencia: los jugadores nuevos traen el id ofuscado en el ranking
  // pero su id numérico en los inscritos; la licencia sí casa en ambos lados.
  estado.jugadoresPorLic = new Map(jugadores.filter(j => j.licencia != null).map(j => [String(j.licencia), j]));
  // Puntos reales (suma de torneos que puntúan), índice precalculado al descargar:
  // contiene seguidos (frescos) + inscritos de torneos descargados. Se lee fresco.
  // En el RANKING solo se anotan los seguidos (acordado por coste); la columna de la
  // ficha de torneo usa el índice completo (estado.puntosReales) para cualquier inscrito.
  // El índice guarda { id: { p: puntos, r: id_ranking } } (r = marca de versión para
  // refrescar al cambiar de mes); se admite el formato antiguo { id: numero }. Se aplana
  // a id -> número para el resto de la app.
  const idxRaw = (await gh.leerJson('data/jugadores_puntos.json', { cache: 'no-store' }).catch(() => null)) || {};
  estado.puntosReales = {};
  for (const [id, v] of Object.entries(idxRaw)) {
    const p = (v && typeof v === 'object') ? v.p : v;
    if (p != null) estado.puntosReales[id] = Number(p);
  }
  const sonSeguidos = new Set((estado.config?.seguidos || []).map(String));
  for (const j of jugadores) {
    const pr = estado.puntosReales[String(j.id_jugador)];
    if (pr != null && sonSeguidos.has(String(j.id_jugador))) j.puntos_reales = pr;
  }
  return estado.ranking;
}

export async function cargarTorneos() {
  if (!estado.torneos) estado.torneos = (await gh.leerJson('data/torneos.json', { cache: 'no-store' })) || [];
  return estado.torneos;
}

export async function cargarIndice() {
  if (!estado.indice) estado.indice = (await gh.leerJson('data/indice_inscritos.json').catch(() => null)) || {};
  return estado.indice;
}

// Torneos (de los datos descargados) en los que un jugador aparece inscrito.
export async function torneosInscrito(idJugador) {
  const [indice, torneos] = [await cargarIndice(), await cargarTorneos()];
  const porId = new Map(torneos.map(t => [t.id, t]));
  return Object.entries(indice)
    .filter(([, info]) => (info.seguidos || []).map(Number).includes(Number(idJugador)))
    .map(([cid]) => porId.get(Number(cid)) || { id: Number(cid), title: `Torneo ${cid}` })
    .sort((a, b) => (a.start < b.start ? 1 : -1));
}

export async function cargarSeguido(idJugador) {
  return gh.leerJson(`data/seguidos/${idJugador}.json`, { cache: 'no-store' });
}

export async function cargarInscritos(idCampeonato) {
  return gh.leerJson(`data/inscritos/${idCampeonato}.json`, { cache: 'no-store' });
}

// --- actualización a petición -----------------------------------------------
// La web deja una "solicitud" en data/solicitudes.json (solo el campo 'pedido').
// Una tarea "vigía" en el PC del usuario la detecta (~1 min), ejecuta la descarga
// (iSquad bloquea los servidores de GitHub, el PC no) y publica el resultado en
// data/solicitudes_estado.json (solo ella escribe ahí: un escritor por fichero,
// sin conflictos de git). modo: 'ranking' | 'seguidos'.
export async function solicitarActualizacion(modo) {
  const r = (await gh.leerJson('data/solicitudes.json', { cache: 'no-store' }).catch(() => null)) || {};
  r[modo] = { ...(r[modo] || {}), pedido: new Date().toISOString() };
  await gh.escribirFichero('data/solicitudes.json', JSON.stringify(r, null, 2), `Solicita actualizar ${modo}`);
  return r[modo].pedido;
}
export async function estadoSolicitudes() {
  return (await gh.leerJson('data/solicitudes_estado.json', { cache: 'no-store' }).catch(() => null)) || {};
}

// --- seguir / dejar de seguir (escriben config.json) -----------------------

async function guardarConfig(mensaje) {
  await gh.escribirFichero('config.json', JSON.stringify(estado.config, null, 2), mensaje);
}

export function sigue(idJugador) {
  return (estado.config?.seguidos || []).map(Number).includes(Number(idJugador));
}
export function sigueTorneo(idCampeonato) {
  return (estado.config?.torneos_seguidos || []).map(Number).includes(Number(idCampeonato));
}

export async function alternarSeguido(idJugador) {
  const id = Number(idJugador);
  const s = new Set((estado.config.seguidos || []).map(Number));
  s.has(id) ? s.delete(id) : s.add(id);
  estado.config.seguidos = [...s];
  await guardarConfig(`Seguir/dejar jugador ${id}`);
  return s.has(id);
}

export async function alternarTorneoSeguido(idCampeonato) {
  const id = Number(idCampeonato);
  const s = new Set((estado.config.torneos_seguidos || []).map(Number));
  s.has(id) ? s.delete(id) : s.add(id);
  estado.config.torneos_seguidos = [...s];
  await guardarConfig(`Seguir/dejar torneo ${id}`);
  return s.has(id);
}

export async function guardarCategorias(categorias) {
  estado.config.categorias = categorias;
  await guardarConfig('Cambia categorías');
}
