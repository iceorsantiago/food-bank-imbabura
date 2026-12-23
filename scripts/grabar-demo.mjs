/**
 * Records the README demo GIF from a running release (simulated data only).
 *
 * Flow, about 25 s at 1280×720: sign in as food bank staff → upload the simulated
 * workbook (19 checks pass, one report per donor is prepared) → trace a lot and
 * confirm a QR checkpoint → open a generated donor report.
 *
 * It writes to the database it talks to (a workbook re-import and one checkpoint),
 * so run it against a throwaway stack, e.g. the release bundle:
 *
 *   docker compose up -d                         # inside the extracted bundle
 *   node scripts/grabar-demo.mjs [base-url]      # default http://localhost:8080
 *   docker compose down -v
 *
 * Needs Chrome/Chromium/Edge (CHROME_PATH) and ffmpeg on PATH. Frames go to
 * salida/demo-frames (ignored by git); the result is docs/demo.gif.
 *
 * Frames are full screenshots taken in a loop rather than page.screencast(): the
 * screencast only repaints damaged regions in headless mode and left blank panels.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { CHROME_PATH } from './navegador.mjs';

const BASE = (process.argv[2] ?? process.env.KN_BASE_URL ?? 'http://localhost:8080').replace(/\/$/, '');
const CORREO = process.env.KN_CORREO_DEMO ?? 'operaciones@bancoalimentos.org';
const CLAVE = process.env.KN_CLAVE_DEMO ?? 'kernel-demo-2026';
const LOTE = 'LOT-00001';
const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const LIBRO = path.join(RAIZ, 'data', 'base_banco_alimentos_imbabura.xlsm');
const FRAMES = path.join(RAIZ, 'salida', 'demo-frames');
const GIF = path.join(RAIZ, 'docs', 'demo.gif');

if (!CHROME_PATH) { console.error('No Chrome/Chromium/Edge found; set CHROME_PATH.'); process.exit(1); }
if (!(await fetch(`${BASE}/api/salud`).catch(() => null))?.ok) {
  console.error(`No API behind ${BASE}/api. Start the release bundle first.`); process.exit(1);
}

// The very first account can be created without a session; 403 means it already exists.
await fetch(`${BASE}/api/usuarios`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ correo: CORREO, clave: CLAVE, rol: 'fundacion', nombre: 'Operaciones' }),
});

fs.rmSync(FRAMES, { recursive: true, force: true });
fs.mkdirSync(FRAMES, { recursive: true });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const navegador = await puppeteer.launch({
  executablePath: CHROME_PATH, headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1280,720'],
});

try {
  const page = await navegador.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await page.goto(`${BASE}/acceso`, { waitUntil: 'networkidle0' });

  // Screenshot loop running alongside the scripted actions; each frame keeps its timestamp.
  const cuadros = [];
  let grabando = true;
  const bucle = (async () => {
    while (grabando) {
      const t = Date.now();
      const archivo = path.join(FRAMES, `${String(cuadros.length).padStart(4, '0')}.jpg`);
      await page.screenshot({ path: archivo, type: 'jpeg', quality: 92 }).catch(() => null);
      if (fs.existsSync(archivo)) cuadros.push({ archivo, t });
      await pausa(Math.max(0, 100 - (Date.now() - t)));
    }
  })();

  // 1. Sign in and pick the administration module.
  await pausa(600);
  await page.type('input[type=email]', CORREO, { delay: 25 });
  await page.type('input[type=password]', CLAVE, { delay: 25 });
  await pausa(300);
  await page.click('form button[type=submit]');
  await page.waitForSelector('.modulo-card-btn', { timeout: 20_000 });
  await pausa(1200);
  await page.click('.modulo-card-btn');
  await page.waitForSelector('.sidebar-link[href="/ingesta"]', { timeout: 20_000 });
  await pausa(1500);

  // 2. Upload the workbook: validated, saved to Postgres, reports prepared.
  await page.click('.sidebar-link[href="/ingesta"]');
  await page.waitForSelector('input[type=file]');
  await pausa(800);
  const archivo = await page.$('input[type=file]');
  await archivo.uploadFile(LIBRO);
  await page.waitForFunction(() => /validado, guardado en la DB y recargado/.test(document.body.innerText),
    { timeout: 120_000 });
  await pausa(1800);
  await page.click('.load-success a');
  await page.waitForSelector('.report-ready-row');
  await pausa(2000);

  // 3. Trace a lot and confirm a QR checkpoint (code typed, as with a scanner).
  await page.click('.sidebar-link[href="/trazabilidad"]');
  await page.waitForSelector('input[aria-label="Identificador a rastrear"]');
  await page.type('input[aria-label="Identificador a rastrear"]', LOTE.toLowerCase(), { delay: 40 });
  await page.click('button[type=submit]');
  await page.waitForFunction((l) => location.pathname === `/trazabilidad/${l}`, {}, LOTE);
  await pausa(1800);
  await page.evaluate(() => window.scrollBy({ top: 420, behavior: 'smooth' }));
  await pausa(1200);
  await page.evaluate(() => {
    const d = document.querySelector('.checkpoint-register');
    d?.setAttribute('open', '');
    document.querySelector('#checkpoint')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  await pausa(1000);
  await page.type('#checkpoint input[placeholder^="KN:"]', `KN:${LOTE}`, { delay: 30 });
  await page.type('#checkpoint input[placeholder^="Ej. Bodega"]', 'Bodega A · andén de carga', { delay: 15 });
  await pausa(500);
  await page.click('#checkpoint button.btn-primario');
  await page.waitForFunction(() => /actualizaron autom|no se pudo actualizar/i.test(document.body.innerText),
    { timeout: 40_000 }).catch(() => null);
  await pausa(2200);

  // 4. Open a generated donor report.
  await page.click('.sidebar-link[href="/reportes"]');
  await page.waitForSelector('.report-ready-row a');
  await pausa(1000);
  await page.click('.report-ready-row a');
  await page.waitForFunction(() => location.pathname.startsWith('/reportes/'));
  await pausa(1800);
  await page.evaluate(() => window.scrollBy({ top: 500, behavior: 'smooth' }));
  await pausa(2000);

  grabando = false;
  await bucle;

  // ffmpeg concat list with each frame's real on-screen time.
  const lista = cuadros.map((c, i) => {
    const dur = ((cuadros[i + 1]?.t ?? c.t + 100) - c.t) / 1000;
    return `file '${c.archivo}'\nduration ${dur.toFixed(3)}`;
  });
  lista.push(`file '${cuadros.at(-1).archivo}'`);
  fs.writeFileSync(path.join(FRAMES, 'lista.txt'), `${lista.join('\n')}\n`);
  console.log(`${cuadros.length} frames over ${((cuadros.at(-1).t - cuadros[0].t) / 1000).toFixed(1)} s`);
} finally {
  await navegador.close();
}

// Two-pass palette GIF: 10 fps, full 1280 px width, looping.
const filtro = 'fps=10,scale=1280:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];'
  + '[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle';
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(FRAMES, 'lista.txt'),
  '-filter_complex', filtro, '-loop', '0', GIF],
  { stdio: 'inherit' });
const mb = fs.statSync(GIF).size / 1024 / 1024;
console.log(`${path.relative(RAIZ, GIF)}: ${mb.toFixed(1)} MB`);
if (mb >= 10) { console.error('GIF is 10 MB or more; lower fps or width.'); process.exit(1); }
