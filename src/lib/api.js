/* Capa de red mínima hacia backend/api (Flask). Sin axios ni React Query:
   la API tiene 5 rutas y dos formularios de escritura. */

const API_URL = (import.meta.env?.VITE_API_URL ?? 'http://localhost:8000').replace(/\/$/, '');

const CLAVE_TOKEN = 'kernel-nutritivo-token';

/** Token opaco de /api/login. Vive en sessionStorage como la sesión. */
export const obtenerToken = () => {
  try { return sessionStorage.getItem(CLAVE_TOKEN); } catch { return null; }
};
export const guardarToken = (t) => {
  try { if (t) sessionStorage.setItem(CLAVE_TOKEN, t); } catch { /* privado */ }
};
export const limpiarToken = () => {
  try { sessionStorage.removeItem(CLAVE_TOKEN); } catch { /* privado */ }
};

const conAuth = (token) => (token ? { Authorization: `Bearer ${token}` } : {});

async function leerError(res) {
  try {
    const j = await res.json();
    return j.detalle ? `${j.error} (${j.detalle})` : (j.error ?? `HTTP ${res.status}`);
  } catch {
    return `HTTP ${res.status}`;
  }
}

/** GET /api/salud. false si el backend está apagado (modo local intacto). */
export async function comprobarSalud() {
  try {
    const res = await fetch(`${API_URL}/api/salud`, { signal: AbortSignal.timeout(5000) });
    return res.ok;
  } catch {
    return false;
  }
}

/** GET /api/catalogos?tipo=. Lanza en fallo para usar el store local. */
export async function obtenerCatalogos(tipo) {
  const qs = tipo ? `?tipo=${encodeURIComponent(tipo)}` : '';
  const res = await fetch(`${API_URL}/api/catalogos${qs}`, { headers: conAuth(obtenerToken()), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(await leerError(res));
  return res.json();
}

/** POST /api/ingresos. Mapea 400/409 a Error con el mensaje de la DB. */
export async function enviarIngreso(payload, token = obtenerToken()) {
  const res = await fetch(`${API_URL}/api/ingresos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...conAuth(token) },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(await leerError(res));
  return res.json();
}

/** POST /api/entregas. Mismo mapeo de errores que ingresos. */
export async function enviarEntrega(payload, token = obtenerToken()) {
  const res = await fetch(`${API_URL}/api/entregas`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...conAuth(token) },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(await leerError(res));
  return res.json();
}

/** GET /api/impacto/:idDonante. Lo que el reporte afirma, desde las vistas SQL. */
export async function obtenerImpacto(idDonante, token = obtenerToken()) {
  const res = await fetch(`${API_URL}/api/impacto/${encodeURIComponent(idDonante)}`,
    { headers: conAuth(token), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(await leerError(res));
  return res.json();
}

/** POST /api/login. Devuelve {token, usuario} y guarda el token. */
export async function iniciarSesion(correo, clave) {
  const res = await fetch(`${API_URL}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ correo, clave }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(await leerError(res));
  const j = await res.json();
  guardarToken(j.token);
  return j;
}

/** POST /api/logout. Invalida el token actual. */
export async function cerrarSesion() {
  const token = obtenerToken();
  limpiarToken();
  if (!token) return { ok: true };
  try {
    const res = await fetch(`${API_URL}/api/logout`, {
      method: 'POST',
      headers: conAuth(token),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(await leerError(res));
    return res.json();
  } catch {
    return { ok: true }; // ponytail: logout local siempre vale, aunque el backend caiga
  }
}

/** GET /api/sesion. Usuario del token actual. */
export async function obtenerSesion(token = obtenerToken()) {
  const res = await fetch(`${API_URL}/api/sesion`, {
    headers: conAuth(token),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(await leerError(res));
  return res.json();
}

/** GET /api/usuarios. Solo fundación. */
export async function listarUsuarios(token = obtenerToken()) {
  const res = await fetch(`${API_URL}/api/usuarios`, {
    headers: conAuth(token),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(await leerError(res));
  return res.json();
}

/** POST /api/usuarios. Crea cuenta con rol (bootstrap sin token si tabla vacía). */
export async function crearUsuario(datos, token = obtenerToken()) {
  const res = await fetch(`${API_URL}/api/usuarios`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...conAuth(token) },
    body: JSON.stringify(datos),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(await leerError(res));
  return res.json();
}

/**
 * GET /api/datos. La fuente del frontend.
 *
 * Va con el token porque el servidor recorta las filas según el rol: sin él
 * responde 401. Ese recorte es el que vale; el de `construirVista` en el
 * cliente sigue estando, pero ahora es la segunda barrera, no la única.
 */
export async function obtenerDatos(token = obtenerToken()) {
  const res = await fetch(`${API_URL}/api/datos`, {
    headers: conAuth(token),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(await leerError(res));
  return res.json();
}

/** POST /api/carga. Sube un .xlsm y lo importa con el ETL (solo fundación). */
export async function enviarCarga(file, token = obtenerToken()) {
  const cuerpo = new FormData();
  cuerpo.append('archivo', file);
  const res = await fetch(`${API_URL}/api/carga`, {
    method: 'POST',
    headers: conAuth(token),
    body: cuerpo,
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error(await leerError(res));
  return res.json();
}

export async function enviarCheckpoint(payload, token = obtenerToken()) {
  const res = await fetch(`${API_URL}/api/checkpoints`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...conAuth(token) },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(await leerError(res));
  return res.json();
}
