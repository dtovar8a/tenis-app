// Acceso al repositorio PRIVADO de datos a través de la API de GitHub.
//
// La app es una web estática (sin servidor): para leer los datos privados y para
// guardar a quién sigues usa un "código de acceso" de GitHub (token fino) que tú
// pegas una vez en cada dispositivo. El token se guarda solo en este navegador.

const LS = {
  owner: 'tenis.owner',
  repo: 'tenis.repo',
  token: 'tenis.token',
  rama: 'tenis.rama',
};

export const conexion = {
  get owner() { return localStorage.getItem(LS.owner) || ''; },
  get repo() { return localStorage.getItem(LS.repo) || ''; },
  get token() { return localStorage.getItem(LS.token) || ''; },
  get rama() { return localStorage.getItem(LS.rama) || 'main'; },
  get configurada() { return !!(this.owner && this.repo && this.token); },
  guardar({ owner, repo, token, rama }) {
    localStorage.setItem(LS.owner, owner.trim());
    localStorage.setItem(LS.repo, repo.trim());
    localStorage.setItem(LS.token, token.trim());
    localStorage.setItem(LS.rama, (rama || 'main').trim());
  },
  borrar() { Object.values(LS).forEach(k => localStorage.removeItem(k)); },
};

function apiBase() {
  return `https://api.github.com/repos/${conexion.owner}/${conexion.repo}`;
}

function cabeceras(extra = {}) {
  return {
    'Authorization': `Bearer ${conexion.token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  };
}

// Lee un fichero del repo como texto (media raw: admite hasta 100 MB).
// Devuelve { texto, sha } o null si no existe (404).
export async function leerFichero(ruta, { cache = 'default' } = {}) {
  const url = `${apiBase()}/contents/${ruta}?ref=${encodeURIComponent(conexion.rama)}`;
  const res = await fetch(url, { headers: cabeceras({ 'Accept': 'application/vnd.github.raw' }), cache });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub ${res.status} al leer ${ruta}`);
  const sha = res.headers.get('etag')?.replace(/[",]/g, '') || null;
  const texto = await res.text();
  return { texto, sha };
}

export async function leerJson(ruta, opts) {
  const r = await leerFichero(ruta, opts);
  return r ? JSON.parse(r.texto) : null;
}

// Lee un fichero binario del repo (p. ej. el PDF de un cuadro) como Blob.
// Devuelve el Blob o null si no existe (404). La media raw entrega los bytes tal cual.
export async function leerBlob(ruta, { cache = 'default' } = {}) {
  const url = `${apiBase()}/contents/${ruta}?ref=${encodeURIComponent(conexion.rama)}`;
  const res = await fetch(url, { headers: cabeceras({ 'Accept': 'application/vnd.github.raw' }), cache });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub ${res.status} al leer ${ruta}`);
  return res.blob();
}

// Obtiene el sha (blob) actual de un fichero, necesario para sobrescribirlo.
// Sin caché: si el navegador reutiliza una respuesta vieja, el sha estaría caducado
// y GitHub rechazaría la escritura con un 409.
async function shaDe(ruta) {
  const url = `${apiBase()}/contents/${ruta}?ref=${encodeURIComponent(conexion.rama)}&t=${Date.now()}`;
  const res = await fetch(url, { headers: cabeceras({ 'Accept': 'application/vnd.github.object' }), cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub ${res.status} al consultar ${ruta}`);
  const j = await res.json();
  return j.sha || null;
}

function base64Utf8(str) {
  return btoa(unescape(encodeURIComponent(str)));
}

// Escribe (crea o actualiza) un fichero de texto en el repo.
// Si GitHub responde 409 (el sha quedó obsoleto porque el fichero cambió entre medias),
// reintenta una vez con el sha fresco.
export async function escribirFichero(ruta, texto, mensaje) {
  const url = `${apiBase()}/contents/${ruta}`;
  let ultimoError = '';
  for (let intento = 0; intento < 3; intento++) {
    const sha = await shaDe(ruta);
    const cuerpo = { message: mensaje || `Actualiza ${ruta}`, content: base64Utf8(texto), branch: conexion.rama };
    if (sha) cuerpo.sha = sha;
    const res = await fetch(url, {
      method: 'PUT',
      headers: cabeceras({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(cuerpo),
    });
    if (res.ok) return res.json();
    ultimoError = `GitHub ${res.status}: ${(await res.text()).slice(0, 160)}`;
    if (res.status !== 409) break; // solo tiene sentido reintentar el conflicto de sha
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error(`No se pudo guardar ${ruta}. ${ultimoError}`);
}

// Lanza el flujo de descarga (workflow_dispatch). Requiere permiso de Actions.
export async function lanzarDescarga(fichero = 'descarga.yml') {
  const url = `${apiBase()}/actions/workflows/${fichero}/dispatches`;
  const res = await fetch(url, {
    method: 'POST',
    headers: cabeceras({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ ref: conexion.rama }),
  });
  if (res.status === 204) return true;
  throw new Error(`No se pudo lanzar la descarga (GitHub ${res.status}). ¿El token tiene permiso de Actions?`);
}

// Refresco dirigido de un solo registro (lo lanza la app al seguir).
// tipo: 'jugador' | 'torneo'. Requiere permiso de Actions.
export async function lanzarRefresco(tipo, id) {
  const url = `${apiBase()}/actions/workflows/refresca.yml/dispatches`;
  const res = await fetch(url, {
    method: 'POST',
    headers: cabeceras({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ ref: conexion.rama, inputs: { tipo, id: String(id) } }),
  });
  if (res.status === 204) return true;
  throw new Error(`No se pudo lanzar el refresco (GitHub ${res.status}).`);
}

// Estado de la última ejecución del flujo (para "Actualizar ahora").
export async function ultimaEjecucion(fichero = 'descarga.yml') {
  const url = `${apiBase()}/actions/workflows/${fichero}/runs?per_page=1`;
  const res = await fetch(url, { headers: cabeceras() });
  if (!res.ok) return null;
  const j = await res.json();
  const run = j.workflow_runs?.[0];
  return run ? { estado: run.status, resultado: run.conclusion, fecha: run.created_at, url: run.html_url } : null;
}

// Comprueba la conexión leyendo meta.json.
export async function comprobar() {
  const meta = await leerJson('data/meta.json', { cache: 'no-store' });
  if (!meta) throw new Error('Conectado, pero aún no hay datos (data/meta.json no existe). Lanza una descarga.');
  return meta;
}
