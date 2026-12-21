/**
 * Iconografía. Un solo trazo de 1.7px sobre rejilla de 24, sin relleno: a
 * tamaños de 14–17px el trazo fino se lee mejor que la silueta sólida y no
 * compite con el texto. Todos heredan currentColor.
 */

const TRAZOS = {
  panel: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  ingesta: 'M12 15V3m0 0L8 7m4-4 4 4M20 16v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3',
  traza: 'M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 6a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 0v5a4 4 0 0 1-4 4H6',
  reporte: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 13h6M9 17h4',
  auditoria: 'M3 3v5h5M3.05 13A9 9 0 1 0 6 5.3L3 8M12 7v5l4 2',
  lote: 'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16zM3.3 7 12 12l8.7-5M12 22V12',
  donacion: 'M20.4 4.6a5.4 5.4 0 0 0-7.6 0L12 5.4l-.8-.8a5.4 5.4 0 1 0-7.6 7.6l.8.8L12 21l7.6-8 .8-.8a5.4 5.4 0 0 0 0-7.6z',
  entrega: 'M10 17h4V5H2v12h3m5 0H5m5 0a2 2 0 1 0 4 0m5 0h2v-5l-3-4h-4v9h1m4 0a2 2 0 1 1-4 0',
  organizacion: 'M3 21h18M5 21V7l7-4 7 4v14M9 9h.01M15 9h.01M9 13h.01M15 13h.01M10 21v-4h4v4',
  incidencia: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
  producto: 'M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10zM12 8.4V4M12 4c0-1.1.9-2 2-2',
  diccionario: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2zM9 7h7M9 11h5',
  alcance: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  buscar: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  sol: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  luna: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  menu: 'M3 6h18M3 12h18M3 18h18',
  cerrar: 'M18 6 6 18M6 6l12 12',
  derecha: 'm9 18 6-6-6-6',
  abajo: 'm6 9 6 6 6-6',
  arriba: 'm18 15-6-6-6 6',
  flecha: 'M5 12h14M13 5l7 7-7 7',
  externo: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3',
  descargar: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  check: 'm20 6-11 11-5-5',
  checkCirculo: 'M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3',
  alerta: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 8v4M12 16h.01',
  tabla: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18',
  base: 'M12 8c5 0 9-1.3 9-3s-4-3-9-3-9 1.3-9 3 4 3 9 3zM3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3',
  imprimir: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
  copiar: 'M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  filtro: 'M22 3H2l8 9.5V19l4 2v-8.5z',
  ajustes: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  calendario: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  personas: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  balanza: 'M12 3v18M5 7h14M7 7l-4 7h8zM17 7l-4 7h8zM8 21h8',
  dolar: 'M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  racion: 'M3 2v7a3 3 0 0 0 6 0V2M6 9v13M18 2c-1.7 1.3-3 4-3 7 0 2 1 3 3 3v10',
  hoja: 'M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10zM2 21c0-3 1.9-5.7 4.5-7.5',
  enlace: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  ojo: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  capas: 'm12 2 9 5-9 5-9-5zM3 17l9 5 9-5M3 12l9 5 9-5',
  chispa: 'm12 3 1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4zM19 3v4M21 5h-4',
  reloj: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  archivo: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
  excel: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 13l6 6M15 13l-6 6',
  grafico: 'M3 3v18h18M7 15l3-4 3 3 5-7',
  refrescar: 'M21 2v6h-6M3 22v-6h6M3.5 9a9 9 0 0 1 14.9-3.4L21 8M21 15a9 9 0 0 1-14.9 3.4L3 16',
  temperatura: 'M14 14.8V4a2 2 0 1 0-4 0v10.8a4 4 0 1 0 4 0zM12 9v6',
  mas: 'M12 5v14M5 12h14',
  menos: 'M5 12h14',
  huella: 'M12 2a10 10 0 0 0-10 10c0 2 .5 3 1 4M5 20a20 20 0 0 1 2-8 5 5 0 0 1 10 0c0 2-.5 4-1 5M12 10v2a15 15 0 0 1-2 7M9 21a25 25 0 0 0 2-9M20 17a30 30 0 0 0 1-5 9 9 0 0 0-14-7.5',
};

export function Icono({ nombre, tam, className, style, ...resto }) {
  const d = TRAZOS[nombre];
  if (!d) return null;
  // El tamaño y el estilo recibido se fusionan: si se pasaran por separado, un
  // `style` con una transformación borraría el ancho y el icono saldría gigante.
  const estilo = tam ? { width: tam, height: tam, ...style } : style;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={estilo}
      {...resto}
    >
      <path d={d} />
    </svg>
  );
}
