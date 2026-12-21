/**
 * Marca de Kernel Nutritivo.
 *
 * La espiga reconstruida en SVG a partir del logotipo del equipo: un tallo con
 * tres pares de hojas y una hoja apical. Se dibuja en vez de incrustar el PNG
 * porque así escala sin pixelarse, cambia de color con el tema y no añade una
 * descarga a la primera pantalla.
 *
 * Las hojas usan `currentColor`; el tallo hereda del contenedor. Sobre fondo
 * verde oscuro conviene pintarlas en verde claro (`--seq-1` del tema oscuro o
 * el verde tierno de la marca), y sobre fondo claro en el verde de acento.
 */

/** Hoja base: nace en (0,0) y apunta hacia arriba. Se coloca con transform. */
const HOJA = 'M0 0C-2.5-2.1-2.5-4.9 0-7.1 2.5-4.9 2.5-2.1 0 0Z';

/**
 * Los trazos de la espiga, en un solo sitio.
 *
 * Los comparten el componente de React y `etiquetaQR.js`, que necesita la
 * espiga como cadena SVG para dibujarla en un lienzo. Si cada uno llevara su
 * copia, el logotipo de las etiquetas impresas se quedaría atrás en cuanto
 * alguien retocara el de la pantalla.
 */
export const TRAZOS_ESPIGA = [
  { d: 'M12 22V10.6' },
  { d: HOJA, transform: 'translate(12 10.4)' },
  { d: HOJA, transform: 'translate(12 14.2) rotate(-46) scale(.92)' },
  { d: HOJA, transform: 'translate(12 14.2) rotate(46) scale(.92)' },
  { d: HOJA, transform: 'translate(12 18.6) rotate(-58) scale(.88)' },
  { d: HOJA, transform: 'translate(12 18.6) rotate(58) scale(.88)' },
];

/** La espiga como SVG suelto, para lienzos e imágenes. */
export function espigaSVG(color = '#0e3b2a', grosor = 1.9) {
  const trazos = TRAZOS_ESPIGA
    .map((t) => `<path d="${t.d}"${t.transform ? ` transform="${t.transform}"` : ''}/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"`
    + ` stroke="${color}" stroke-width="${grosor}" stroke-linejoin="round"`
    + ` stroke-linecap="round">${trazos}</svg>`;
}

/** Solo el símbolo de la espiga, sin texto. */
export function Espiga({ tam = 24, className, ...resto }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={tam}
      height={tam}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...resto}
    >
      {/* Tallo, hoja apical y dos pares de hojas. Ver TRAZOS_ESPIGA. */}
      {TRAZOS_ESPIGA.map((t, i) => <path key={i} d={t.d} transform={t.transform} />)}
    </svg>
  );
}

/**
 * Bloque completo: espiga + nombre + bajada.
 *
 * `tono="claro"` es para fondos oscuros (el panel verde del acceso); por
 * defecto usa los tokens de texto, para la barra lateral y el documento.
 */
export function Logo({ tam = 38, tono = 'auto', conBajada = true }) {
  const sobreOscuro = tono === 'claro';
  return (
    <span className={`logo-lockup ${sobreOscuro ? 'sobre-oscuro' : ''}`}>
      <Espiga tam={tam} className="logo-espiga" />
      <span className="logo-texto">
        <span className="logo-nombre">Kernel Nutritivo</span>
        {conBajada ? <span className="logo-bajada">Banco de Alimentos de Imbabura</span> : null}
      </span>
    </span>
  );
}
