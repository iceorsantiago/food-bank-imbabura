/**
 * Verificación del acceso y los módulos, en un navegador real.
 *
 * Comprueba las cuatro cosas que importan y que no se ven compilando:
 *   1. sin sesión, cualquier ruta lleva al acceso;
 *   2. una credencial equivocada no entra;
 *   3. cada cuenta abre su inicio y ve el menú que le toca;
 *   4. una cuenta acotada NO puede abrir una ruta ajena escribiéndola a mano.
 *
 * El punto 4 es el que separa "esconder un enlace" de "aplicar un alcance".
 *
 *   node scripts/verificar-acceso.mjs [carpeta-de-capturas]
 */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { CHROME_PATH } from './navegador.mjs';

const BASE = 'http://localhost:5173';
const API = process.env.VITE_API_URL ?? 'http://localhost:8000';
const CLAVE = process.env.KN_CLAVE_DEMO ?? 'kernel-demo-2026';
const SALIDA = process.argv[2] ?? 'capturas';

const CHROME = CHROME_PATH;

if (!CHROME) { console.error('No se encontró Chrome ni Edge.'); process.exit(1); }
if (!(await fetch(`${API}/api/salud`).catch(() => null))?.ok) {
  console.error(`Backend apagado en ${API}: sin él no hay login que verificar.`);
  process.exit(1);
}
fs.mkdirSync(SALIDA, { recursive: true });

const navegador = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  timeout: 30_000,
});

let fallos = 0;
const comprobar = (ok, texto, detalle = '') => {
  if (!ok) fallos++;
  console.log(`[${ok ? 'ok   ' : 'FALLA'}] ${texto}${detalle ? ` — ${detalle}` : ''}`);
};

async function nuevaPagina() {
  const p = await navegador.newPage();
  await p.setViewport({ width: 1440, height: 1000 });
  p.on('pageerror', (e) => { console.log('   excepción:', e.message.slice(0, 120)); fallos++; });
  return p;
}

const esperarApp = (p) => p.waitForFunction(
  () => document.querySelector('h1, .page-title, .acceso-titulo, .selector-titulo'),
  { timeout: 25_000 },
);

/** Escribe correo y clave y pulsa Entrar. No espera al resultado. */
async function enviarCredenciales(p, correo, clave) {
  await p.evaluate(({ c, k }) => {
    const poner = (el, v) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    poner(document.querySelector('input[type=email]'), c);
    poner(document.querySelector('input[type=password]'), k);
  }, { c: correo, k: clave });
  await p.evaluate(() => document.querySelector('form button[type=submit]')?.click());
}

/* ── 1. Sin sesión: todo redirige al acceso ─────────────────────────────── */
{
  const p = await nuevaPagina();
  await p.goto(`${BASE}/lotes`, { waitUntil: 'domcontentloaded' });
  await esperarApp(p);
  comprobar(new URL(p.url()).pathname === '/acceso', 'Sin sesión, /lotes redirige a /acceso', p.url());

  const titulo = await p.$eval('.acceso-titulo', (e) => e.textContent).catch(() => null);
  comprobar(titulo === 'Bienvenido', 'La pantalla de acceso se dibuja', titulo ?? 'ausente');

  const campos = await p.evaluate(() => ({
    correo: Boolean(document.querySelector('input[type=email]')),
    clave: Boolean(document.querySelector('input[type=password]')),
  }));
  comprobar(campos.correo && campos.clave, 'Pide correo y contraseña');

  // El portal del benefactor tampoco es público: se entra o no se ve.
  await p.goto(`${BASE}/portal/DON-021`, { waitUntil: 'domcontentloaded' });
  await esperarApp(p);
  comprobar(new URL(p.url()).pathname === '/acceso',
    'Sin sesión, el portal del benefactor redirige al acceso', p.url());

  await p.goto(`${BASE}/acceso`, { waitUntil: 'domcontentloaded' });
  await esperarApp(p);
  await p.screenshot({ path: path.join(SALIDA, 'acceso.png') });
  await p.close();
}

/* ── 2. La contraseña se comprueba de verdad ────────────────────────────── */
{
  const p = await nuevaPagina();
  await p.goto(`${BASE}/acceso`, { waitUntil: 'domcontentloaded' });
  await esperarApp(p);
  await enviarCredenciales(p, 'operaciones@bancoalimentos.org', 'clave-que-no-es');
  await p.waitForFunction(() => document.querySelector('.acceso-error'), { timeout: 15_000 })
    .catch(() => null);
  const error = await p.$eval('.acceso-error', (e) => e.textContent).catch(() => null);
  comprobar(Boolean(error) && new URL(p.url()).pathname === '/acceso',
    'Una contraseña equivocada no entra', error ?? 'sin mensaje de error');
  await p.close();
}

/* ── 3 y 4. Cada cuenta entra donde le toca y no más allá ───────────────── */
const CASOS = [
  {
    correo: 'operaciones@bancoalimentos.org',
    nombre: 'Administración',
    eligeModulo: true,      // solo la fundación pasa por el selector
    tituloContiene: /resumen de operaci[oó]n|panel/i,
    veIngesta: true,
  },
  {
    correo: 'don-021@example.org',
    nombre: 'Benefactor o aliado',
    eligeModulo: false,
    tituloContiene: /pradera/i,
    veIngesta: false,
    portalPropio: '/portal/DON-021',
    portalAjeno: '/portal/DON-004',
  },
  {
    correo: 'org-006@example.org',
    nombre: 'Organización receptora',
    eligeModulo: false,
    tituloContiene: /semillas/i,
    veIngesta: false,
  },
];

for (const caso of CASOS) {
  const p = await nuevaPagina();
  await p.goto(`${BASE}/acceso`, { waitUntil: 'domcontentloaded' });
  await esperarApp(p);
  await enviarCredenciales(p, caso.correo, CLAVE);

  await p.waitForFunction(
    () => document.querySelector('.shell') || document.querySelector('.selector-titulo'),
    { timeout: 25_000 });

  const enSelector = Boolean(await p.$('.selector-titulo'));
  comprobar(enSelector === caso.eligeModulo,
    `${caso.nombre}: ${caso.eligeModulo ? 'pasa por' : 'se salta'} el selector de módulo`,
    enSelector ? 'selector' : 'directo');

  if (enSelector) {
    await p.screenshot({ path: path.join(SALIDA, 'selector-modulo.png') });
    const tarjetas = await p.$$eval('.modulo-card', (n) => n.length);
    comprobar(tarjetas === 3, `${caso.nombre}: el selector ofrece los 3 módulos`, `${tarjetas}`);
    await p.evaluate(() => document.querySelectorAll('.modulo-card button')[0]?.click());
  }

  await p.waitForFunction(() => document.querySelector('.shell h1'), { timeout: 30_000 });
  await new Promise((r) => setTimeout(r, 1200));

  const ruta = new URL(p.url()).pathname;
  comprobar(ruta === '/', `${caso.nombre}: entra en /`, ruta);

  const h1 = await p.$eval('h1', (e) => e.textContent).catch(() => '');
  comprobar(caso.tituloContiene.test(h1), `${caso.nombre}: el inicio es el suyo`, h1.slice(0, 48));

  const enlaces = await p.$$eval('.sidebar-link', (n) => n.map((x) => x.getAttribute('href')));
  comprobar(enlaces.includes('/ingesta') === caso.veIngesta,
    `${caso.nombre}: ${caso.veIngesta ? 've' : 'no ve'} la ingesta en el menú`,
    `${enlaces.length} enlaces`);

  const chip = await p.$eval('.modulo-activo-rol', (e) => e.textContent).catch(() => null);
  comprobar(chip === caso.nombre, `${caso.nombre}: la barra superior muestra el módulo`, chip ?? 'ausente');

  await p.screenshot({ path: path.join(SALIDA, `modulo-${caso.nombre.split(' ')[0].toLowerCase()}.png`) });

  if (!caso.veIngesta) {
    for (const prohibida of ['/lotes', '/ingesta', '/benefactores', '/auditoria', '/donaciones']) {
      await p.goto(`${BASE}${prohibida}`, { waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => document.querySelector('.shell'), { timeout: 20_000 });
      const final = new URL(p.url()).pathname;
      comprobar(final === '/', `${caso.nombre}: ${prohibida} escrito a mano se bloquea`,
        `acabó en ${final}`);
    }
  }

  if (caso.portalPropio) {
    await p.goto(`${BASE}${caso.portalPropio}`, { waitUntil: 'domcontentloaded' });
    await esperarApp(p);
    await new Promise((r) => setTimeout(r, 800));
    const suyo = await p.evaluate(() => document.body.innerText);
    comprobar(!/fuera de tu alcance/i.test(suyo), `${caso.nombre}: abre su propio portal`);

    await p.goto(`${BASE}${caso.portalAjeno}`, { waitUntil: 'domcontentloaded' });
    await esperarApp(p);
    await new Promise((r) => setTimeout(r, 800));
    const ajeno = await p.evaluate(() => document.body.innerText);
    comprobar(/fuera de tu alcance/i.test(ajeno),
      `${caso.nombre}: el portal de otro benefactor se rechaza`, ajeno.slice(0, 40).replace(/\n/g, ' '));
  }

  await p.close();
}

await navegador.close();
console.log(`\n${fallos === 0 ? 'Todas las comprobaciones pasaron.' : `${fallos} comprobaciones fallaron.`}`);
console.log(`Capturas en ${path.resolve(SALIDA)}`);
process.exit(fallos ? 1 : 0);
