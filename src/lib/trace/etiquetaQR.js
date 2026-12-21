/**
 * Etiqueta QR de un lote, con la espiga en el centro.
 *
 * Un QR sin marca es un cuadrado anónimo: pegado en una caja no dice de quién
 * es ni qué se supone que hay que hacer con él. Con la espiga dentro, quien
 * trabaja en bodega reconoce la etiqueta antes de leerla.
 *
 * El centro se tapa a cambio de algo: el código pierde módulos. Por eso se
 * genera con corrección de errores «H», que tolera hasta un 30 % de daño, y el
 * hueco se queda en el 22 % del lado —unas cinco veces menos superficie que el
 * margen que da «H»—. No es una estimación: `verificar-etiqueta-qr.mjs`
 * decodifica la etiqueta generada y falla si deja de leerse.
 *
 * Se dibuja en un lienzo y no en SVG porque el resultado tiene que poder
 * descargarse como imagen para imprimir en papel adhesivo, y un PNG lo abre
 * cualquiera.
 */

import { espigaSVG } from '../../components/Logo.jsx';
import { codigoLote } from './qr.js';

/** Proporción del lado que ocupa el hueco central. Ver la nota de arriba. */
const HUECO = 0.22;

/** Dibuja un rectángulo redondeado. `roundRect` no existe en todos los motores. */
function redondeado(ctx, x, y, ancho, alto, radio) {
  ctx.beginPath();
  ctx.moveTo(x + radio, y);
  ctx.arcTo(x + ancho, y, x + ancho, y + alto, radio);
  ctx.arcTo(x + ancho, y + alto, x, y + alto, radio);
  ctx.arcTo(x, y + alto, x, y, radio);
  ctx.arcTo(x, y, x + ancho, y, radio);
  ctx.closePath();
}

/**
 * Genera la etiqueta y devuelve su PNG como data URL.
 *
 * @param {string} idLote          el lote que identifica
 * @param {object} opciones
 * @param {number} opciones.tam    lado en píxeles
 * @param {string} opciones.tinta  color de los módulos y de la espiga
 * @param {string} opciones.fondo  color del papel
 */
export async function etiquetaQR(idLote, { tam = 320, tinta = '#10392a', fondo = '#ffffff' } = {}) {
  const { default: QRCode } = await import('qrcode');

  const lienzo = document.createElement('canvas');
  await QRCode.toCanvas(lienzo, codigoLote(idLote), {
    width: tam,
    margin: 2,
    // «H» es lo que permite tapar el centro sin romper la lectura.
    errorCorrectionLevel: 'H',
    color: { dark: tinta, light: fondo },
  });

  const ctx = lienzo.getContext('2d');
  const lado = Math.round(tam * HUECO);
  const desde = Math.round((tam - lado) / 2);

  // Fondo del hueco, con un respiro alrededor de la espiga para que no se
  // confunda con los módulos vecinos.
  ctx.fillStyle = fondo;
  redondeado(ctx, desde, desde, lado, lado, Math.round(lado * 0.24));
  ctx.fill();

  const espiga = new Image();
  espiga.src = `data:image/svg+xml;utf8,${encodeURIComponent(espigaSVG(tinta, 2.1))}`;
  await espiga.decode();
  const margen = Math.round(lado * 0.14);
  ctx.drawImage(espiga, desde + margen, desde + margen, lado - margen * 2, lado - margen * 2);

  return lienzo.toDataURL('image/png');
}
