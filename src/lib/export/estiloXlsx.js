/**
 * Vocabulario visual del Excel generado.
 *
 * El libro que recibe un benefactor es, muchas veces, la única cara del
 * sistema que va a ver. Por eso no sale una rejilla cruda: sale con el mismo
 * verde, la misma jerarquía y los mismos formatos numéricos que la pantalla.
 *
 * Nota sobre gráficos: ExcelJS no puede crear gráficos nativos de Excel. En su
 * lugar se usan barras de datos de formato condicional —que sí son nativas y
 * se ven dentro de la propia celda— y se deja el rango preparado para que, con
 * Alt+F1, Excel inserte un gráfico al instante.
 */

export const VERDE = 'FF1F7A4D';
export const VERDE_CLARO = 'FFEAF3EE';
export const VERDE_BARRA = 'FF8FC7AB';
export const GRIS_BORDE = 'FFD8DDD4';
export const GRIS_SUAVE = 'FFF4F6F2';
export const TINTA = 'FF12160F';
export const TINTA_SUAVE = 'FF5F675C';
export const AMBAR = 'FF8F4207';
export const ROJO = 'FF981717';

export const FUENTE = 'Calibri';

/** Formato numérico por tipo semántico de columna. */
export const FORMATOS = {
  kg: '#,##0.00',
  usd: '"$"#,##0.00',
  entero: '#,##0',
  decimal: '#,##0.0',
  pct: '0.0%',
  fecha: 'dd/mm/yyyy',
  fechaHora: 'dd/mm/yyyy hh:mm',
  texto: '@',
  id: '@',
};

/** Ancho de columna sugerido según el tipo y la longitud del encabezado. */
export function anchoDe(columna) {
  const base = { id: 15, fecha: 12, kg: 13, usd: 14, entero: 11, pct: 10, decimal: 11 }[columna.tipo] ?? 24;
  return Math.max(base, Math.min(String(columna.label ?? '').length + 3, 42));
}

const borde = (color = GRIS_BORDE) => ({ style: 'thin', color: { argb: color } });

/** Título grande de hoja. Devuelve la fila siguiente libre. */
export function escribirTitulo(ws, fila, texto, subtitulo) {
  const c = ws.getCell(fila, 1);
  c.value = texto;
  c.font = { name: FUENTE, size: 15, bold: true, color: { argb: TINTA } };
  ws.getRow(fila).height = 22;

  if (subtitulo) {
    const s = ws.getCell(fila + 1, 1);
    s.value = subtitulo;
    s.font = { name: FUENTE, size: 10, color: { argb: TINTA_SUAVE } };
    return fila + 3;
  }
  return fila + 2;
}

/** Rótulo de sección: versalita verde sobre línea. */
export function escribirRotulo(ws, fila, texto) {
  const c = ws.getCell(fila, 1);
  c.value = texto.toUpperCase();
  c.font = { name: FUENTE, size: 9, bold: true, color: { argb: VERDE } };
  c.border = { bottom: borde(VERDE) };
  return fila + 2;
}

/** Párrafo de texto envuelto sobre varias columnas. */
export function escribirParrafo(ws, fila, texto, anchoCols = 8) {
  ws.mergeCells(fila, 1, fila, anchoCols);
  const c = ws.getCell(fila, 1);
  // La narrativa llega con **negritas** de Markdown; el Excel las recibe en
  // texto plano porque mezclar texto enriquecido con celdas combinadas da
  // problemas de alto de fila en Excel para escritorio.
  c.value = String(texto).replace(/\*\*/g, '');
  c.font = { name: FUENTE, size: 10.5, color: { argb: TINTA } };
  c.alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(fila).height = Math.max(16, Math.ceil(String(texto).length / (anchoCols * 11)) * 15);
  return fila + 2;
}

/** Par etiqueta / valor, para portadas y sellos. */
export function escribirCampo(ws, fila, etiqueta, valor, opciones = {}) {
  const e = ws.getCell(fila, 1);
  e.value = etiqueta;
  e.font = { name: FUENTE, size: 9, bold: true, color: { argb: TINTA_SUAVE } };

  const v = ws.getCell(fila, 2);
  v.value = valor;
  v.font = {
    name: opciones.mono ? 'Consolas' : FUENTE,
    size: 10.5,
    bold: opciones.destacar ?? false,
    color: { argb: opciones.color ?? TINTA },
  };
  if (opciones.formato) v.numFmt = opciones.formato;
  if (opciones.nota) {
    const nEl = ws.getCell(fila, 3);
    nEl.value = opciones.nota;
    nEl.font = { name: FUENTE, size: 9, italic: true, color: { argb: TINTA_SUAVE } };
  }
  return fila + 1;
}

/**
 * Escribe una tabla con encabezado verde, formatos por tipo, fila de totales y
 * barras de datos en la medida principal.
 *
 * @returns {{siguiente:number, rangoDatos:string}} fila libre siguiente y el
 *          rango A1 de los datos, útil para insertar un gráfico manualmente.
 */
export function escribirTabla(ws, filaInicio, { columnas, filas, totalizar = [], barrasEn = null, alto = 15 }) {
  const nCols = columnas.length;
  let f = filaInicio;

  // Encabezado
  const encabezado = ws.getRow(f);
  columnas.forEach((col, i) => {
    const c = encabezado.getCell(i + 1);
    c.value = col.label;
    c.font = { name: FUENTE, size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VERDE } };
    c.alignment = {
      vertical: 'middle',
      horizontal: ['kg', 'usd', 'entero', 'pct', 'decimal'].includes(col.tipo) ? 'right' : 'left',
      wrapText: true,
    };
    c.border = { bottom: borde(VERDE) };
  });
  encabezado.height = 20;
  const filaEncabezado = f;
  f++;

  // Cuerpo
  const filaPrimerDato = f;
  filas.forEach((fila, iFila) => {
    const r = ws.getRow(f);
    r.height = alto;
    columnas.forEach((col, i) => {
      const c = r.getCell(i + 1);
      const v = fila[col.clave];
      c.value = v === undefined ? null : v;
      c.numFmt = FORMATOS[col.tipo] ?? FORMATOS.texto;
      c.font = {
        name: ['id'].includes(col.tipo) ? 'Consolas' : FUENTE,
        size: 9.5,
        color: { argb: TINTA },
      };
      c.alignment = {
        vertical: 'middle',
        horizontal: ['kg', 'usd', 'entero', 'pct', 'decimal'].includes(col.tipo) ? 'right' : 'left',
      };
      c.border = { bottom: borde() };
      // Bandas alternas: leer 900 filas sin ellas es agotador
      if (iFila % 2 === 1) {
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRIS_SUAVE } };
      }
    });
    f++;
  });
  const filaUltimoDato = f - 1;

  // Totales
  if (totalizar.length && filas.length) {
    const r = ws.getRow(f);
    r.height = 18;
    columnas.forEach((col, i) => {
      const c = r.getCell(i + 1);
      if (i === 0) {
        c.value = 'TOTAL';
      } else if (totalizar.includes(col.clave)) {
        const letra = ws.getColumn(i + 1).letter;
        c.value = { formula: `SUM(${letra}${filaPrimerDato}:${letra}${filaUltimoDato})` };
        c.numFmt = FORMATOS[col.tipo] ?? FORMATOS.entero;
      }
      c.font = { name: FUENTE, size: 10, bold: true, color: { argb: TINTA } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VERDE_CLARO } };
      c.alignment = {
        vertical: 'middle',
        horizontal: ['kg', 'usd', 'entero', 'pct', 'decimal'].includes(col.tipo) ? 'right' : 'left',
      };
      c.border = { top: { style: 'medium', color: { argb: VERDE } } };
    });
    f++;
  }

  // Anchos, filtro y panel congelado
  columnas.forEach((col, i) => {
    const columna = ws.getColumn(i + 1);
    columna.width = Math.max(columna.width ?? 0, anchoDe(col));
  });
  if (filas.length) {
    ws.autoFilter = {
      from: { row: filaEncabezado, column: 1 },
      to: { row: filaUltimoDato, column: nCols },
    };
    ws.views = [{ state: 'frozen', ySplit: filaEncabezado, xSplit: 0 }];
  }

  // Barras de datos: el gráfico que sí cabe dentro de la celda
  if (barrasEn && filas.length) {
    const iCol = columnas.findIndex((c) => c.clave === barrasEn);
    if (iCol >= 0) {
      const letra = ws.getColumn(iCol + 1).letter;
      ws.addConditionalFormatting({
        ref: `${letra}${filaPrimerDato}:${letra}${filaUltimoDato}`,
        rules: [{
          type: 'dataBar',
          priority: 1,
          minLength: 0,
          maxLength: 100,
          // ExcelJS exige los dos puntos de referencia explícitos: sin cfvo la
          // escritura del libro falla al serializar la regla.
          cfvo: [{ type: 'min' }, { type: 'max' }],
          color: { argb: VERDE_BARRA },
          gradient: false,
          showValue: true,
        }],
      });
    }
  }

  const colFinal = ws.getColumn(nCols).letter;
  return {
    siguiente: f + 1,
    rangoDatos: `A${filaEncabezado}:${colFinal}${filaUltimoDato}`,
  };
}

/** Nota al pie en gris, para advertencias y pistas de uso. */
export function escribirNota(ws, fila, texto, anchoCols = 8) {
  ws.mergeCells(fila, 1, fila, anchoCols);
  const c = ws.getCell(fila, 1);
  c.value = texto;
  c.font = { name: FUENTE, size: 9, italic: true, color: { argb: TINTA_SUAVE } };
  c.alignment = { wrapText: true, vertical: 'top' };
  return fila + 2;
}

/** Aviso enmarcado, para el recordatorio de datos simulados. */
export function escribirAviso(ws, fila, texto, anchoCols = 8) {
  ws.mergeCells(fila, 1, fila, anchoCols);
  const c = ws.getCell(fila, 1);
  c.value = texto;
  c.font = { name: FUENTE, size: 9.5, bold: true, color: { argb: AMBAR } };
  c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF1E6' } };
  c.alignment = { wrapText: true, vertical: 'middle' };
  c.border = { top: borde(AMBAR), bottom: borde(AMBAR), left: borde(AMBAR), right: borde(AMBAR) };
  ws.getRow(fila).height = 26;
  return fila + 2;
}

/** Configura la hoja para imprimirse decentemente si alguien le da a imprimir. */
export function configurarImpresion(ws, { horizontal = false } = {}) {
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: horizontal ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
  };
  ws.headerFooter = {
    oddFooter: '&L&"Calibri"&8Kernel Nutritivo — Banco de Alimentos Imbabura&R&"Calibri"&8Página &P de &N',
  };
}
