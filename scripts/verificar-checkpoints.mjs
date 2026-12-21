import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import QRCode from 'qrcode';
import ExcelJS from 'exceljs';
import { adaptarDatosDB } from '../src/lib/ingest/desdeDB.js';
import { validar } from '../src/lib/validate/validate.js';
import { construirModelo } from '../src/lib/model/buildStore.js';
import { construirCadena } from '../src/lib/trace/chain.js';
import { generarReporte } from '../src/lib/report/generate.js';
import { construirInformeXlsx } from '../src/lib/export/toXlsx.js';
import { CHROME_PATH } from './navegador.mjs';

const API = process.env.VITE_API_URL ?? 'http://localhost:8000';
const marca = `AUDQR-${Date.now()}`;
const salida = path.resolve('salida/auditoria');
fs.mkdirSync(salida, { recursive: true });
const chrome = CHROME_PATH;
const acceso = await fetch(`${API}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ correo: 'operaciones@bancoalimentos.org', clave: process.env.KN_CLAVE_DEMO ?? 'kernel-demo-2026' }) }).then((r) => r.json());
assert.ok(acceso.token, 'Se requiere la cuenta de pruebas de Fundación');
const auth = { Authorization: `Bearer ${acceso.token}` };
execFileSync('docker', ['cp', 'scripts/fixture-checkpoint.py', 'kernel_nutritivo_api:/tmp/fixture-checkpoint.py']);
const fixture = (accion) => execFileSync('docker', ['exec', 'kernel_nutritivo_api', 'python', '/tmp/fixture-checkpoint.py', accion, marca]);
let browser;
try {
  fixture('crear');
  browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  const qrURL = await QRCode.toDataURL(`KN:${marca}`, { width: 400, margin: 4 });
  await page.evaluateOnNewDocument(({ acceso, qrURL }) => {
    sessionStorage.setItem('kernel-nutritivo-token', acceso.token);
    sessionStorage.setItem('kernel-nutritivo-sesion', JSON.stringify({ usuario: acceso.usuario, moduloId: 'administracion', sujetoId: null }));
    // Vídeo sintético del QR: usa el mismo decoder y flujo de cámara que producción.
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 400;
      const img = new Image(); img.src = qrURL; await img.decode();
      const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
      const media = canvas.captureStream(10);
      const timer = setInterval(() => ctx.drawImage(img, 0, 0), 100);
      media.getTracks()[0].addEventListener('ended', () => clearInterval(timer));
      return media;
    };
  }, { acceso, qrURL });
  await page.setViewport({ width: 1440, height: 1000 });
  await page.goto('http://localhost:5173/trazabilidad', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.trace-scan-action button');
  await page.click('.trace-scan-action button');
  await page.waitForFunction((id) => location.pathname.endsWith(id), {}, marca);
  await page.waitForSelector('.checkpoint-register[open]');
  await page.type('input[placeholder="Ej. Bodega A · cámara fría"]', 'Zona de prueba QR');
  await page.select('.checkpoint-layout select', 'Salida_bodega');
  await page.click('.checkpoint-layout button.btn-primario');
  await page.waitForFunction(() => document.body.innerText.includes('El recorrido y los informes se actualizaron automáticamente.'));
  await page.screenshot({ path: path.join(salida, 'checkpoint-confirmado.png'), fullPage: true });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.checkpoint-history li');
  assert.match(await page.$eval('.checkpoint-history', (e) => e.textContent), /Despacho/);
  const crudo = await fetch(`${API}/api/datos`, { headers: auth }).then((r) => r.json());
  const eventos = crudo.eventos_trazabilidad.filter((e) => e.id_lote === marca);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].codigo_qr, `KN:${marca}`);
  assert.equal(eventos[0].responsable, acceso.usuario.correo);
  const lectura = adaptarDatosDB(crudo), acta = validar(lectura), store = construirModelo(lectura, acta);
  const cadena = construirCadena(store, marca);
  assert.equal(cadena.puntos.find((p) => p.id === 'despacho').evidencia, 'evidenciado');
  assert.equal(cadena.puntos.find((p) => p.id === 'entrega').evidencia, 'ausente');
  const movimiento = await fetch(`${API}/api/entregas`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({
    entrega: { id_entrega: marca, id_organizacion: crudo.organizaciones[0].id_organizacion, fecha_entrega: crudo.lotes.find((l) => l.id_lote === marca).fecha_recepcion, estado_entrega: 'Entregada' },
    lineas: [{ id_detalle: marca, id_lote: marca, kg_entregados: 0.5, destino_uso: 'Consumo directo' }],
  }) });
  assert.equal(movimiento.status, 201, await movimiento.text());
  const actualizado = await fetch(`${API}/api/datos`, { headers: auth }).then((r) => r.json());
  assert.equal(actualizado.lotes.find((l) => l.id_lote === marca).kg_saldo, 0.5, 'La entrega actualiza automáticamente el saldo');
  assert.equal(validar(adaptarDatosDB(actualizado)).ok, true, 'El nuevo movimiento mantiene los datos válidos para reportar');
  const reporte = await generarReporte(store, { plantilla: 'benefactor', id: marca });
  assert.equal(reporte.secciones.find((s) => s.id === 'checkpoints').bloques[0].filas.length, 1);
  const bytes = await construirInformeXlsx(reporte);
  fs.writeFileSync(path.join(salida, 'informe-checkpoint.xlsx'), Buffer.from(bytes));
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(bytes);
  assert.ok(wb.worksheets.some((s) => s.name === 'Puntos de control'));
  assert.equal((await fetch(`${API}/api/datos`)).status, 401);
  assert.equal((await fetch(`${API}/api/catalogos`)).status, 401);
  assert.equal((await fetch(`${API}/api/checkpoints`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  assert.deepEqual(errores, []);
  fs.writeFileSync(path.join(salida, 'checkpoints.json'), JSON.stringify({ fecha: new Date(), camara: 'vídeo QR sintético; dispositivo físico pendiente', persistencia: true, informe: true, permisos: true, lotePrueba: marca, eventos: eventos.length }, null, 2));
  console.log('OK: vídeo QR → lote → checkpoint → Postgres → recarga → evidencia → informe → Excel. Sin acceso anónimo.');
} finally {
  if (browser) await browser.close();
  fixture('limpiar');
}
