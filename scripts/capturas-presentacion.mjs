/**
 * Capturas para la presentación.
 *
 * Recorre el sistema como lo haría quien lo enseña y guarda una imagen por
 * pantalla, numeradas en el orden del guion de cinco minutos. No es una
 * verificación: no afirma nada, solo produce el material gráfico.
 *
 * El tramo del QR necesita un punto de control confirmado para que se vea la
 * evidencia, así que registra uno sobre un lote real y lo borra al terminar.
 * Se usa un lote real y no una fixture porque «AUDQR-1758…» en una diapositiva
 * delata la prueba; «LOT-00001» es lo que verá la Fundación.
 *
 *   node scripts/capturas-presentacion.mjs [carpeta] [--oscuro]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { CHROME_PATH } from './navegador.mjs';

const BASE = 'http://localhost:5173';
const API = process.env.VITE_API_URL ?? 'http://localhost:8000';
const CLAVE = process.env.KN_CLAVE_DEMO ?? 'kernel-demo-2026';
const SALIDA = process.argv[2] ?? 'capturas/presentacion';
const TEMA = process.argv.includes('--oscuro') ? 'dark' : 'light';
const LOTE = process.env.KN_LOTE_DEMO ?? 'LOT-00001';

const CHROME = CHROME_PATH;
if (!CHROME) { console.error('No se encontró Chrome ni Edge.'); process.exit(1); }
if (!(await fetch(`${API}/api/salud`).catch(() => null))?.ok) {
  console.error(`Backend apagado en ${API}.`); process.exit(1);
}
fs.mkdirSync(SALIDA, { recursive: true });

const entrar = async (correo) => {
  const r = await fetch(`${API}/api/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ correo, clave: CLAVE }),
  });
  if (!r.ok) throw new Error(`No se pudo entrar como ${correo}`);
  return r.json();
};

const FUNDACION = 'operaciones@bancoalimentos.org';

/* Punto de control de muestra sobre un lote real; se borra en el `finally`. */
const sql = (texto) => execFileSync('docker',
  ['exec', 'kernel_nutritivo_db', 'psql', '-U', 'kernel', '-d', 'kernel_nutritivo', '-q', '-c', texto],
  { stdio: 'pipe' });

const navegador = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--force-device-scale-factor=2'],
  timeout: 30_000,
});

let n = 0;
const nombres = [];

/**
 * Abre una pestaña ya identificada.
 *
 * Pide un token nuevo en cada llamada a propósito: /api/login sobrescribe
 * token_sesion de la cuenta, así que reutilizar uno guardado al principio deja
 * la pestaña con un token muerto en cuanto alguien vuelve a entrar -incluido
 * este mismo guion al capturar la pantalla de acceso-.
 */
async function pagina(correo) {
  const sesion = correo ? await entrar(correo) : null;
  const p = await navegador.newPage();
  await p.setViewport({ width: 1500, height: 1000, deviceScaleFactor: 2 });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: TEMA }]);
  if (sesion) {
    await p.evaluateOnNewDocument(({ s, t, mod }) => {
      try {
        sessionStorage.setItem('kernel-nutritivo-token', t);
        sessionStorage.setItem('kernel-nutritivo-sesion', JSON.stringify(s));
      } catch { /* sin almacenamiento */ }
      document.documentElement.dataset.tema = mod;
    }, {
      t: sesion.token,
      s: {
        usuario: { nombre: sesion.usuario.nombre, correo: sesion.usuario.correo, rol: sesion.usuario.rol },
        moduloId: { fundacion: 'administracion', benefactor: 'benefactor', organizacion: 'organizacion' }[sesion.usuario.rol],
        sujetoId: sesion.usuario.sujeto_id ?? null,
        desde: new Date().toISOString(),
      },
      mod: TEMA,
    });
  }
  return p;
}

/**
 * Espera a que la pantalla esté pintada y guarda la imagen numerada.
 *
 * Se fotografía la ventana, no el documento entero. Capturar el documento
 * entero con una barra lateral fija da imágenes de once mil píxeles de alto
 * que no entran en ninguna diapositiva, y Chrome coloca los elementos fijos
 * donde estaban en la ventana, así que la barra sale flotando a media altura.
 * `alto` sube la ventana cuando la pantalla merece verse de una sola vez.
 */
async function capturar(p, etiqueta, { alto = 1050, espera = 1400 } = {}) {
  await p.waitForFunction(
    () => !document.querySelector('.pantalla-carga') && document.querySelector('h1, .acceso-titulo, .selector-titulo'),
    { timeout: 30_000 });
  if (alto !== 1050) {
    await p.setViewport({ width: 1500, height: alto, deviceScaleFactor: 2 });
    await new Promise((r) => setTimeout(r, 500));
  }
  await new Promise((r) => setTimeout(r, espera));
  const archivo = `${String(++n).padStart(2, '0')}-${etiqueta}.png`;
  await p.screenshot({ path: path.join(SALIDA, archivo) });
  if (alto !== 1050) await p.setViewport({ width: 1500, height: 1050, deviceScaleFactor: 2 });
  nombres.push(archivo);
  console.log(`  ${archivo}`);
}

const ir = async (p, ruta) => {
  await p.goto(`${BASE}${ruta}`, { waitUntil: 'domcontentloaded' });
};

try {
  console.log(`Capturando en tema ${TEMA} → ${path.resolve(SALIDA)}\n`);

  /* ── 1-2. Entrada ─────────────────────────────────────────────────────── */
  {
    const p = await pagina(null);
    await ir(p, '/acceso');
    await capturar(p, 'acceso');

    // El selector de módulo: se llega escribiendo las credenciales de verdad.
    await p.evaluate(({ c, k }) => {
      const poner = (el, v) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      poner(document.querySelector('input[type=email]'), c);
      poner(document.querySelector('input[type=password]'), k);
    }, { c: 'operaciones@bancoalimentos.org', k: CLAVE });
    await p.evaluate(() => document.querySelector('form button[type=submit]')?.click());
    await p.waitForFunction(() => document.querySelector('.selector-titulo'), { timeout: 25_000 });
    await capturar(p, 'selector-modulo');
    await p.close();
  }

  /* ── 3-5. La operación vista por la Fundación ─────────────────────────── */
  {
    const p = await pagina(FUNDACION);
    await ir(p, '/');
    await capturar(p, 'panel-fundacion', { alto: 1400 });

    await ir(p, '/ingesta');
    await p.waitForSelector('#validacion', { timeout: 25_000 });
    await p.evaluate(() => document.querySelector('#validacion')?.setAttribute('open', ''));
    await capturar(p, 'ingesta-acta-validacion', { alto: 1400 });

    await ir(p, '/trazabilidad');
    await capturar(p, 'trazabilidad-buscador-qr', { alto: 1250 });
    await p.close();
  }

  /* ── 6-8. El modelo del QR, que es lo nuevo ───────────────────────────── */
  {
    const p = await pagina(FUNDACION);
    await ir(p, `/trazabilidad/${LOTE}`);
    await capturar(p, 'cadena-diez-puntos', { alto: 1900 });

    // Formulario de registro desplegado, con la etiqueta QR del lote a la vista.
    await p.evaluate(() => document.querySelector('.checkpoint-register')?.setAttribute('open', ''));
    await new Promise((r) => setTimeout(r, 900));
    const hayQR = await p.$('.qr-label img');
    if (hayQR) {
      await p.evaluate(() => document.querySelector('#checkpoint')?.scrollIntoView({ block: 'start' }));
      await capturar(p, 'qr-etiqueta-y-registro', { alto: 1150 });

      // Rellenar el formulario como lo haría el operador de bodega.
      await p.evaluate((lote) => {
        const poner = (sel, v) => {
          const el = document.querySelector(sel);
          if (!el) return;
          const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        poner('#checkpoint input[placeholder^="KN:"]', `KN:${lote}`);
        poner('#checkpoint .checkpoint-layout select', 'Salida_bodega');
        poner('#checkpoint input[placeholder^="Ej. Bodega"]', 'Bodega A · andén de carga');
      }, LOTE);
      await new Promise((r) => setTimeout(r, 700));
      await capturar(p, 'qr-formulario-relleno', { alto: 1150 });

      await p.evaluate(() => document.querySelector('#checkpoint button.btn-primario')?.click());
      await p.waitForFunction(
        () => /actualizaron autom|no se pudo actualizar/i.test(document.body.innerText),
        { timeout: 40_000 }).catch(() => null);
      await new Promise((r) => setTimeout(r, 1600));
      await capturar(p, 'qr-confirmado-evidencia', { alto: 1900 });
    } else {
      console.log('  (sin etiqueta QR: se omiten las capturas del registro)');
    }
    await p.close();
  }

  /* ── 9-10. El informe automático ──────────────────────────────────────── */
  {
    const p = await pagina(FUNDACION);
    await ir(p, '/reportes');
    await capturar(p, 'reportes-preparados', { alto: 1180 });

    const enlace = await p.evaluate(() =>
      document.querySelector('.report-ready-row a')?.getAttribute('href') ?? null);
    if (enlace) {
      await ir(p, enlace);
      await capturar(p, 'informe-documento', { alto: 1700 });
    }

    await ir(p, '/alcance');
    await capturar(p, 'matriz-de-alcance', { alto: 1400 });
    await p.close();
  }

  /* ── 11-13. Lo que ven el benefactor y la organización ────────────────── */
  for (const [correo, etiqueta] of [
    ['don-021@example.org', 'benefactor'],
    ['org-006@example.org', 'organizacion'],
  ]) {
    const p = await pagina(correo);
    await ir(p, '/');
    await capturar(p, `mi-impacto-${etiqueta}`, { alto: 1400 });
    await p.close();
  }
  {
    const p = await pagina(FUNDACION);
    await ir(p, '/portal/DON-021');
    await capturar(p, 'portal-del-benefactor', { alto: 1500 });
    await p.close();
  }
} finally {
  await navegador.close();
  // El punto de control de muestra no se queda en la base.
  try {
    sql(`DELETE FROM eventos_trazabilidad WHERE id_lote = '${LOTE}' AND ubicacion = 'Bodega A · andén de carga';`);
  } catch (e) {
    console.log(`\nAVISO: no se pudo borrar el checkpoint de muestra (${String(e.message).slice(0, 60)}).`);
  }
}

console.log(`\n${nombres.length} capturas en ${path.resolve(SALIDA)}`);
