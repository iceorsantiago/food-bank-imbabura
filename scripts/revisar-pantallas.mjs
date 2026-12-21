/**
 * Revisión de pantallas en un navegador real.
 *
 * Abre cada ruta en Chrome sin interfaz, espera a que el pipeline termine y
 * recoge tres cosas: errores de consola, excepciones no controladas y una
 * captura. Compilar sin errores no garantiza que una pantalla se dibuje; esto
 * sí lo comprueba.
 *
 *   node scripts/revisar-pantallas.mjs [carpeta-de-capturas] [--tema=dark]
 */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { CHROME_PATH } from './navegador.mjs';

const BASE = 'http://localhost:5173';
const API = process.env.VITE_API_URL ?? 'http://localhost:8000';
const CLAVE = process.env.KN_CLAVE_DEMO ?? 'kernel-demo-2026';
const CORREO = process.env.KN_CORREO_DEMO ?? 'operaciones@bancoalimentos.org';
const SALIDA = process.argv[2] ?? 'capturas';
const TEMA = process.argv.find((a) => a.startsWith('--tema='))?.split('=')[1] ?? 'light';
const MOVIL = process.argv.includes('--movil');

const CHROME = CHROME_PATH;

const RUTAS = [
  ['panel', '/'],
  ['ingesta', '/ingesta'],
  ['registrar-ingreso', '/ingesta/nuevo'],
  ['registrar-entrega', '/entregas/nueva'],
  ['usuarios', '/usuarios'],
  ['seleccionar-modulo', '/seleccionar'],
  ['reportes', '/reportes'],
  ['trazabilidad', '/trazabilidad'],
  ['cadena-lote', '/trazabilidad/LOT-00001'],
  ['cadena-acta', '/trazabilidad/ACT-00001'],
  ['cadena-comprobante', '/trazabilidad/RECIBO-00051'],
  ['benefactores', '/benefactores'],
  ['benefactor-detalle', '/benefactores/DON-021'],
  ['organizaciones', '/organizaciones'],
  ['organizacion-detalle', '/organizaciones/ORG-006'],
  ['donaciones', '/donaciones'],
  ['lotes', '/lotes'],
  ['entregas', '/entregas'],
  ['incidencias', '/incidencias'],
  ['productos', '/productos'],
  ['auditoria', '/auditoria'],
  ['alcance', '/alcance'],
  ['diccionario', '/diccionario'],
  ['acerca', '/acerca'],
  ['portal', '/portal/DON-021'],
  ['no-encontrada', '/ruta-que-no-existe'],
];

/**
 * Sesión sembrada antes de navegar.
 *
 * Con la pantalla de acceso activa, visitar una ruta sin sesión redirige al
 * login y la comprobación pasaría sin haber dibujado nada. Se siembra una
 * sesión de administración para que el recorrido examine las pantallas de
 * verdad; la guarda de acceso se verifica aparte, en verificar-acceso.mjs.
 *
 * El token tiene que ser real: /api/datos filtra por rol y sin él devuelve 401,
 * así que una sesión inventada dejaría las 22 pantallas en blanco.
 */
const acceso = await fetch(`${API}/api/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ correo: CORREO, clave: CLAVE }),
}).then((r) => (r.ok ? r.json() : null)).catch(() => null);

if (!acceso?.token) {
  console.error(`No se pudo entrar como ${CORREO} en ${API}.`);
  console.error('Enciende el backend y crea las cuentas demo antes de revisar pantallas.');
  process.exit(1);
}

const TOKEN = acceso.token;
const SESION = JSON.stringify({
  usuario: { nombre: acceso.usuario.nombre, correo: acceso.usuario.correo, rol: acceso.usuario.rol },
  moduloId: 'administracion',
  sujetoId: acceso.usuario.sujeto_id ?? null,
  desde: new Date().toISOString(),
});

/** Mensajes de consola que no indican un problema del código. */
const RUIDO = [
  /Download the React DevTools/i,
  /\[vite\] connect/i,
  /React Router Future Flag/i,
];

if (!CHROME) {
  console.error('No se encontró Chrome ni Edge instalados.');
  process.exit(1);
}
fs.mkdirSync(SALIDA, { recursive: true });

const navegador = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--force-device-scale-factor=1'],
  timeout: 30_000,
});

let totalErrores = 0;
const informe = [];

for (const [nombre, ruta] of RUTAS) {
  const pagina = await navegador.newPage();
  await pagina.setViewport(MOVIL ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
  await pagina.evaluateOnNewDocument(({ sesion, token }) => {
    try {
      sessionStorage.setItem('kernel-nutritivo-sesion', sesion);
      sessionStorage.setItem('kernel-nutritivo-token', token);
    } catch { /* sin almacenamiento */ }
  }, { sesion: SESION, token: TOKEN });
  await pagina.emulateMediaFeatures([
    { name: 'prefers-color-scheme', value: TEMA },
  ]);

  const problemas = [];
  pagina.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    const texto = m.text();
    if (RUIDO.some((r) => r.test(texto))) return;
    problemas.push(`${m.type()}: ${texto.slice(0, 260)}`);
  });
  pagina.on('pageerror', (e) => problemas.push(`excepción: ${e.message.slice(0, 260)}`));
  pagina.on('requestfailed', (r) => problemas.push(`petición fallida: ${r.url().slice(0, 120)}`));

  try {
    // 'networkidle0' no sirve aquí: Vite mantiene abierto el websocket de
    // recarga en caliente y la red nunca queda inactiva.
    await pagina.goto(`${BASE}${ruta}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    // El pipeline corre al arrancar; se espera a que el shell esté dibujado
    await pagina.waitForFunction(
      () => !document.querySelector('.pantalla-carga') && document.querySelector('h1, .page-title'),
      { timeout: 25_000 },
    );
    // Un respiro para que los gráficos midan su contenedor y pinten
    await new Promise((r) => setTimeout(r, 450));

    if (new URL(pagina.url()).pathname === '/acceso' && ruta !== '/acceso') {
      problemas.push('la sesión no se aplicó: acabó en la pantalla de acceso');
    }

    const vacia = await pagina.evaluate(() => (document.body.innerText ?? '').trim().length < 60);
    if (vacia) problemas.push('la página quedó prácticamente vacía');

    const roto = await pagina.evaluate(() =>
      Boolean([...document.querySelectorAll('h1')].find((h) => /no pudo dibujarse/i.test(h.textContent))));
    if (roto) problemas.push('se activó el límite de error de la interfaz');

    // Desbordamiento horizontal: rompe la lectura en pantallas pequeñas
    const desborda = await pagina.evaluate(() =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
    if (desborda) problemas.push('desbordamiento horizontal de la página');

    await pagina.screenshot({ path: path.join(SALIDA, `${MOVIL ? 'movil-' : ''}${TEMA}-${nombre}.png`), fullPage: false });
  } catch (e) {
    problemas.push(`fallo al cargar: ${e.message.slice(0, 200)}`);
  }

  const estado = problemas.length ? 'FALLA' : 'ok';
  if (problemas.length) totalErrores++;
  informe.push({ nombre, ruta, estado, problemas });
  console.log(`[${estado.padEnd(5)}] ${nombre.padEnd(22)} ${ruta}`);
  for (const p of problemas.slice(0, 4)) console.log(`          · ${p}`);

  await pagina.close();
}

await navegador.close();

console.log(`\n${RUTAS.length - totalErrores}/${RUTAS.length} pantallas sin incidencias (tema ${TEMA}).`);
console.log(`Capturas en ${path.resolve(SALIDA)}`);
process.exit(totalErrores ? 1 : 0);
