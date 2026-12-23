/**
 * Smoke check for a running release (the compose bundle), used by the release
 * workflow and before tagging. It talks only to the published web port.
 *
 *   node scripts/smoke-release.mjs [base-url]     (default http://localhost:8080)
 *
 * 1. The SPA and a deep link load, and /api is proxied to a healthy API.
 * 2. The first staff account is created if the database is fresh, and it can log in.
 * 3. A headless browser signs in through the UI with no page or console errors.
 */
import puppeteer from 'puppeteer-core';
import { CHROME_PATH } from './navegador.mjs';

const BASE = (process.argv[2] ?? process.env.KN_BASE_URL ?? 'http://localhost:8080').replace(/\/$/, '');
const CORREO = process.env.KN_CORREO_DEMO ?? 'operaciones@bancoalimentos.org';
const CLAVE = process.env.KN_CLAVE_DEMO ?? 'kernel-demo-2026';

let fallos = 0;
const check = (ok, what, detail = '') => {
  if (!ok) fallos++;
  console.log(`[${ok ? 'ok  ' : 'FAIL'}] ${what}${detail ? ` (${detail})` : ''}`);
};
const json = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const inicio = await fetch(`${BASE}/`).catch(() => null);
const html = inicio ? await inicio.text() : '';
check(inicio?.status === 200 && html.includes('id="root"'), 'GET / serves the app', `status ${inicio?.status}`);

const profundo = await fetch(`${BASE}/trazabilidad`).catch(() => null);
check(profundo?.status === 200, 'Deep link /trazabilidad falls back to the app', `status ${profundo?.status}`);

const salud = await fetch(`${BASE}/api/salud`).then((r) => r.json()).catch(() => null);
check(salud?.ok === true, 'GET /api/salud through the proxy');

// Only the very first account can be created without a session; 403 means one already exists.
const alta = await fetch(`${BASE}/api/usuarios`,
  json({ correo: CORREO, clave: CLAVE, rol: 'fundacion', nombre: 'Operaciones' })).catch(() => null);
check(alta?.ok || alta?.status === 403, 'First staff account ready', `status ${alta?.status}`);

const login = await fetch(`${BASE}/api/login`, json({ correo: CORREO, clave: CLAVE })).catch(() => null);
const sesion = login?.ok ? await login.json() : null;
check(Boolean(sesion?.token) && sesion?.usuario?.rol === 'fundacion', 'POST /api/login returns a staff session');

if (sesion?.token) {
  const datos = await fetch(`${BASE}/api/datos`, { headers: { Authorization: `Bearer ${sesion.token}` } })
    .catch(() => null);
  check(datos?.ok, 'GET /api/datos returns the seeded data', `status ${datos?.status}`);
}

if (!CHROME_PATH) {
  check(false, 'Headless browser sign-in', 'no Chrome/Chromium/Edge found; set CHROME_PATH');
} else {
  const navegador = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await navegador.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    const errores = [];
    page.on('pageerror', (e) => errores.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('input[type=email]', { timeout: 15000 });
    await page.type('input[type=email]', CORREO);
    await page.type('input[type=password]', CLAVE);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !location.pathname.startsWith('/acceso') && location.pathname !== '/',
      { timeout: 15000 }).catch(() => {});
    const ruta = new URL(page.url()).pathname;
    check(ruta !== '/' && !ruta.startsWith('/acceso'), 'Headless browser signs in through the UI', `landed on ${ruta}`);
    check(errores.length === 0, 'No page or console errors', errores.slice(0, 3).join(' | '));
  } finally {
    await navegador.close();
  }
}

console.log(fallos ? `\n${fallos} check(s) failed against ${BASE}.` : `\nAll checks passed against ${BASE}.`);
process.exit(fallos ? 1 : 0);
