import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import XLSX from 'xlsx';
import { CHROME_PATH } from './navegador.mjs';
XLSX.set_fs(fs);

// Requiere Vite en localhost:5173. Verifica tareas completas, no solo render.
const chrome = CHROME_PATH;
fs.mkdirSync('salida/flujo', { recursive: true });
const salida = fs.mkdtempSync(path.resolve('salida/flujo/prueba-'));
const libro = XLSX.readFile('data/base_banco_alimentos_imbabura.xlsm');
const invalido = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(invalido, XLSX.utils.aoa_to_sheet([['campo'], ['sin relaciones']]), 'Incompleto');
XLSX.writeFile(invalido, path.join(salida, 'invalido.xlsx'));
// Se copia el libro tal cual, con otro nombre. Reescribirlo con SheetJS
// convertiria las fechas en numeros de serie y el ETL lo rechazaria, con razon:
// lo que se quiere probar es la subida de un libro bueno, no la de uno roto.
fs.copyFileSync('data/base_banco_alimentos_imbabura.xlsm', path.join(salida, 'carga-verificada.xlsm'));
const API = process.env.VITE_API_URL ?? 'http://localhost:8000';
const acceso = await fetch(`${API}/api/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    correo: process.env.KN_CORREO_DEMO ?? 'operaciones@bancoalimentos.org',
    clave: process.env.KN_CLAVE_DEMO ?? 'kernel-demo-2026',
  }),
}).then((r) => (r.ok ? r.json() : null)).catch(() => null);
assert.ok(acceso?.token, `No se pudo entrar como fundación en ${API}: enciende el backend.`);

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
try {
  const page = await browser.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await page.setViewport({ width: 1440, height: 1000 });
  // Con la pantalla de acceso activa, entrar directo a /ingesta redirige al
  // login. Se siembra una sesión de administración para que esta prueba siga
  // ejerciendo el flujo de trabajo; la guarda de acceso se comprueba aparte,
  // en verificar-acceso.mjs. El token tiene que ser el de verdad: /api/datos
  // filtra por rol y sin él la pantalla se queda vacía.
  await page.evaluateOnNewDocument(({ sesion, token }) => {
    try {
      sessionStorage.setItem('kernel-nutritivo-sesion', sesion);
      sessionStorage.setItem('kernel-nutritivo-token', token);
    } catch { /* sin almacenamiento */ }
  }, {
    sesion: JSON.stringify({
      usuario: { nombre: acceso.usuario.nombre, correo: acceso.usuario.correo, rol: acceso.usuario.rol },
      moduloId: 'administracion',
      sujetoId: acceso.usuario.sujeto_id ?? null,
      desde: new Date().toISOString(),
    }),
    token: acceso.token,
  });
  await page.goto('http://localhost:5173/ingesta', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.load-success');
  assert.match(await page.$eval('.workflow-step[href="/reportes"]', (e) => e.textContent), /24 por destinatario/, 'Los informes deben existir antes de entrar en Reportes');
  const input = await page.$('input[type=file]');
  await input.uploadFile(path.join(salida, 'invalido.xlsx'));
  await page.waitForFunction(() => document.body.innerText.includes('No se reemplazaron los datos'));
  assert.match(await page.$eval('.workflow-step[href="/reportes"]', (e) => e.textContent), /24 por destinatario/);
  assert.match(await page.$eval('.load-success', (e) => e.textContent), /3.049/);
  await input.uploadFile(path.join(salida, 'carga-verificada.xlsm'));
  // El libro se sube a /api/carga y el ETL lo reimporta: puede tardar.
  await page.waitForFunction(
    () => document.body.innerText.includes('«carga-verificada.xlsm» validado, guardado en la DB y recargado.'),
    { timeout: 120_000 });
  assert.equal(await page.$('.session-notice[role=alert]'), null);
  await page.click('.load-success a');
  await page.waitForSelector('.report-ready-row');
  assert.equal(await page.$$eval('.report-ready-row', (rs) => rs.length), 24);
  await page.type('input[aria-label="Buscar informe por benefactor"]', 'LACTEOS');
  assert.equal(await page.$$eval('.report-ready-row', (rs) => rs.length), 1, 'La búsqueda debe ignorar tildes');
  const cdp = await page.createCDPSession();
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: salida });
  await page.click('.report-ready-row button');
  await page.waitForFunction(() => document.body.innerText.includes('Descarga preparada para'));
  let descargado;
  for (let i = 0; i < 50 && !descargado; i++) {
    await new Promise((r) => setTimeout(r, 100));
    descargado = fs.readdirSync(salida).find((f) => f.endsWith('.xlsx') && !['invalido.xlsx'].includes(f));
  }
  assert.ok(descargado, 'Debe descargarse el Excel');
  const hojas = XLSX.readFile(path.join(salida, descargado)).SheetNames;
  for (const hoja of ['Portada', 'Resumen', 'Trazabilidad', 'Metodología']) assert.ok(hojas.includes(hoja), `Falta la hoja ${hoja} en el informe`);
  await page.click('.report-ready-row a');
  await page.waitForFunction(() => location.pathname.startsWith('/reportes/'));
  assert.match(await page.$eval('main', (e) => e.textContent), /Lácteos Cayambe Norte/);
  // El origen que declara el informe es el sistema de registro, que desde que
  // la base manda es Postgres y no el archivo que se acaba de subir.
  assert.match(await page.$eval('main', (e) => e.textContent), /base de datos \(Postgres\)/);
  await page.click('.sidebar-link[href="/reportes"]');
  await page.waitForSelector('.report-custom');
  await page.click('.report-custom > summary');
  // Los meses salen de los datos, asi que se toman del propio desplegable:
  // fijarlos a mano ataba la prueba al calendario del conjunto de ese dia.
  const meses = await page.$$eval('#desde option', (os) => os.map((o) => o.value).filter(Boolean));
  assert.ok(meses.length >= 2, 'El selector de periodo debe ofrecer varios meses');
  const [primero, ultimo] = [meses[0], meses[meses.length - 1]];
  await page.select('#desde', ultimo);
  await page.select('#hasta', primero);
  await page.waitForFunction(() => document.body.innerText.includes('El mes inicial debe ser anterior'));
  await page.select('#hasta', ultimo);
  await page.waitForFunction(() => !document.body.innerText.includes('El mes inicial debe ser anterior'));
  await page.click('.sidebar-link[href="/trazabilidad"]');
  await page.waitForSelector('input[aria-label="Identificador a rastrear"]');
  await page.type('input[aria-label="Identificador a rastrear"]', 'lot-00001');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => location.pathname === '/trazabilidad/LOT-00001');
  await page.setViewport({ width: 390, height: 844 });
  await page.click('.topbar-menu');
  await page.waitForSelector('.sidebar.abierta');
  await page.click('.sidebar-link[href="/ingesta"]');
  await page.waitForSelector('.load-success');
  assert.equal(await page.$('.sidebar.abierta'), null, 'Navegar cierra el menú móvil');
  // El acta de validación ya no cuelga del flujo de trabajo -ese paso pasó a ser
  // el de trazabilidad-, pero sigue en la pantalla y tiene que poder abrirse:
  // es lo que demuestra las 19 comprobaciones delante de quien evalúa.
  await page.click('#validacion > summary');
  await page.waitForSelector('#validacion[open]');
  const acta = await page.$eval('#validacion', (e) => e.innerText);
  const cuantas = Number(acta.match(/(\d+) comprobaciones/)?.[1] ?? 0);
  assert.ok(cuantas >= 19, `El acta debe declarar sus comprobaciones; se leyeron ${cuantas}`);
  assert.match(acta, /Acta de validación/);
  // El flujo de trabajo lleva ahora a trazabilidad, y ese enlace tiene que ir a su sitio.
  await page.click('.workflow-step[href="/trazabilidad"]');
  await page.waitForFunction(() => location.pathname === '/trazabilidad');
  assert.deepEqual(errores, []);
  console.log('OK: generación automática, rechazo y recuperación, nueva carga, búsqueda, Excel, documento, rango de fechas, trazabilidad, acta de validación y menú móvil.');
} finally { await browser.close(); }
