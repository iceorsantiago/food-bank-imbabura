/**
 * La etiqueta con logotipo tiene que seguir escaneándose.
 *
 * Tapar el centro de un QR le quita módulos. La corrección de errores «H»
 * aguanta hasta un 30 % de daño, pero «aguanta» no es «se lee»: lo único que
 * lo demuestra es decodificar la imagen generada. Este guion la genera en un
 * navegador real, la decodifica con el mismo jsQR que usa la cámara, y falla
 * si el texto no vuelve exacto.
 *
 * Prueba además en tamaños pequeños, que es donde se rompería primero: una
 * etiqueta impresa en una caja no se lee a 320 px sino a lo que dé la cámara.
 *
 *   node scripts/verificar-etiqueta-qr.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { CHROME_PATH } from './navegador.mjs';

const BASE = 'http://localhost:5173';
const SALIDA = process.argv[2] ?? 'salida/etiquetas';
fs.mkdirSync(SALIDA, { recursive: true });

const CHROME = CHROME_PATH;
if (!CHROME) { console.error('No se encontró Chrome ni Edge.'); process.exit(1); }

const LOTES = ['LOT-00001', 'LOT-00715', 'AUDQR-0000000000001'];
const TAMANOS = [320, 220, 160, 120];

const navegador = await puppeteer.launch({ executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--disable-gpu'] });
const p = await navegador.newPage();
p.on('pageerror', (e) => { console.log('   excepción:', e.message.slice(0, 120)); });

// Se carga una página de la aplicación para poder importar sus módulos con las
// mismas rutas que en producción, en vez de reimplementar la etiqueta aquí.
await p.goto(`${BASE}/acceso`, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.querySelector('.acceso-titulo'), { timeout: 25_000 });

let fallos = 0;
const ok = (c, t, d = '') => { if (!c) fallos++; console.log(`[${c ? 'ok   ' : 'FALLA'}] ${t}${d ? ` — ${d}` : ''}`); };

for (const lote of LOTES) {
  for (const tam of TAMANOS) {
    const r = await p.evaluate(async ({ lote, tam }) => {
      const [{ etiquetaQR }, { codigoLote }, { default: jsQR }] = await Promise.all([
        import('/src/lib/trace/etiquetaQR.js'),
        import('/src/lib/trace/qr.js'),
        import('/node_modules/.vite/deps/jsqr.js').catch(() => import('jsqr')),
      ]);
      const url = await etiquetaQR(lote, { tam });

      // Se decodifica exactamente como lo haría la cámara: píxeles crudos.
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const datos = ctx.getImageData(0, 0, c.width, c.height);
      const leido = jsQR(datos.data, datos.width, datos.height);
      return { url, esperado: codigoLote(lote), leido: leido?.data ?? null, lado: c.width };
    }, { lote, tam });

    ok(r.leido === r.esperado, `${lote} a ${tam} px se decodifica`,
      r.leido ? `leído: ${r.leido}` : 'ILEGIBLE');

    if (tam === 320) {
      const base64 = r.url.split(',')[1];
      fs.writeFileSync(path.join(SALIDA, `etiqueta-${lote}.png`), Buffer.from(base64, 'base64'));
    }
  }
}

await navegador.close();
console.log(`\n${fallos ? `${fallos} fallaron.` : 'La etiqueta con logotipo se lee en todos los tamaños probados.'}`);
console.log(`Muestras en ${path.resolve(SALIDA)}`);
process.exit(fallos ? 1 : 0);
