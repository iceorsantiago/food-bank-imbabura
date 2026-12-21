/**
 * Salida a Excel.
 *
 * Dos libros con dos propósitos distintos, porque son dos lectores distintos:
 *
 *   1. INFORME  — lo abre el benefactor. Portada con sello, resumen, evolución,
 *      composición, destino y el respaldo de trazabilidad línea a línea. Se
 *      entiende sin que nadie lo explique.
 *
 *   2. MODELO   — lo abre el analista. Esquema en estrella con tablas de Excel
 *      con nombre, listo para "Obtener datos" en Power BI sin una sola
 *      transformación previa, más las medidas DAX sugeridas.
 *
 * Los dos se construyen a partir del mismo objeto de reporte y de la misma
 * vista con alcance aplicado, así que no pueden contradecirse entre sí ni
 * contradecir la pantalla.
 */

import {
  VERDE, VERDE_CLARO, TINTA, TINTA_SUAVE, FUENTE, FORMATOS,
  escribirTitulo, escribirRotulo, escribirParrafo, escribirCampo, escribirTabla,
  escribirNota, escribirAviso, configurarImpresion, anchoDe,
} from './estiloXlsx.js';
import { descargarXlsx } from './descargar.js';
import { fechaHora, iso, nombreArchivo } from '../format.js';
import { KG_CO2E_POR_KG } from '../ingest/schema.js';

const AVISO_SIMULADO =
  'Conjunto de datos simulado y anonimizado. Nombres, correos, comprobantes, pesos, fechas y valores son ficticios y no corresponden a personas u organizaciones reales.';

/**
 * ExcelJS pesa más de un megabyte y solo hace falta cuando alguien descarga.
 * Se carga bajo demanda para que arrancar la aplicación no pague ese coste, y
 * se recuerda la promesa: la segunda exportación ya no espera nada.
 */
let promesaExcelJS = null;
function cargarExcelJS() {
  promesaExcelJS ??= import('exceljs').then((m) => m.default ?? m);
  return promesaExcelJS;
}

async function nuevoLibro(titulo, asunto) {
  const ExcelJS = await cargarExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Kernel Nutritivo — Red Bytes';
  wb.company = 'Fundación Banco de Alimentos Imbabura';
  wb.created = new Date();
  wb.title = titulo;
  wb.subject = asunto;
  wb.keywords = 'trazabilidad, alimentos recuperados, banco de alimentos, Imbabura';
  return wb;
}

/* ══════════════════════════════════════════════════════════════════════════
   1. LIBRO DE INFORME
   ══════════════════════════════════════════════════════════════════════════ */

function hojaPortada(wb, reporte) {
  const ws = wb.addWorksheet('Portada', { properties: { tabColor: { argb: VERDE } } });
  ws.getColumn(1).width = 26;
  ws.getColumn(2).width = 46;
  ws.getColumn(3).width = 42;
  for (let i = 4; i <= 8; i++) ws.getColumn(i).width = 12;
  configurarImpresion(ws);

  let f = 2;

  // Membrete
  const marca = ws.getCell(f, 1);
  marca.value = 'KERNEL NUTRITIVO';
  marca.font = { name: FUENTE, size: 11, bold: true, color: { argb: VERDE } };
  f++;
  const sub = ws.getCell(f, 1);
  sub.value = 'Fundación Banco de Alimentos Imbabura · Trazabilidad de alimentos recuperados';
  sub.font = { name: FUENTE, size: 9, color: { argb: TINTA_SUAVE } };
  f += 2;

  f = escribirTitulo(ws, f, reporte.plantilla.label, reporte.titular);

  f = escribirRotulo(ws, f, 'Destinatario');
  f = escribirCampo(ws, f, 'Organización', reporte.destinatario.nombre, { destacar: true });
  f = escribirCampo(ws, f, 'Identificador', reporte.destinatario.id ?? 'Uso interno', { mono: true });
  f = escribirCampo(ws, f, 'Tipo', reporte.destinatario.tipo);
  if (reporte.destinatario.area) f = escribirCampo(ws, f, 'Área de contacto', reporte.destinatario.area);
  if (reporte.destinatario.contacto) f = escribirCampo(ws, f, 'Correo', reporte.destinatario.contacto);
  if (reporte.destinatario.periodicidad) {
    f = escribirCampo(ws, f, 'Periodicidad acordada', reporte.destinatario.periodicidad, {
      nota: `Formato preferido declarado: ${reporte.destinatario.formatoPreferido}`,
    });
  }
  f = escribirCampo(ws, f, 'Período del informe', reporte.periodo.etiqueta);
  f++;

  f = escribirRotulo(ws, f, 'Síntesis');
  for (const p of reporte.narrativa) f = escribirParrafo(ws, f, p, 3);

  f = escribirRotulo(ws, f, 'Sello de procedencia');
  f = escribirCampo(ws, f, 'Folio', reporte.folio, { mono: true, destacar: true });
  f = escribirCampo(ws, f, 'Huella SHA-256', reporte.huella, {
    mono: true, destacar: true,
    nota: 'Reproducible: los mismos datos generan la misma huella.',
  });
  f = escribirCampo(ws, f, 'Huella completa', reporte.hash, { mono: true });
  f = escribirCampo(ws, f, 'Emitido', fechaHora(reporte.emitidoEn));
  f = escribirCampo(ws, f, 'Archivo de origen', reporte.sello.archivo, { mono: true });
  f = escribirCampo(ws, f, 'Filas procesadas', reporte.sello.filas, { formato: FORMATOS.entero });
  f = escribirCampo(ws, f, 'Validación', `${reporte.sello.comprobaciones} comprobaciones · ${reporte.sello.errores} errores · ${reporte.sello.avisos} avisos`, {
    color: reporte.sello.validado ? VERDE : 'FF981717',
    destacar: true,
  });
  f = escribirCampo(ws, f, 'Versión de reglas', reporte.sello.versionReglas, { mono: true });
  f = escribirCampo(ws, f, 'Generado en', `${reporte.duracionMs ?? 0} ms`, {
    nota: 'Sin intervención humana posterior a la carga de los datos.',
  });
  f++;

  if (reporte.vista.excluido.length) {
    f = escribirRotulo(ws, f, 'Alcance de este documento');
    for (const x of reporte.vista.excluido) {
      const c = ws.getCell(f, 1);
      c.value = `— No se incluye: ${x.toLowerCase()}.`;
      c.font = { name: FUENTE, size: 9.5, color: { argb: TINTA_SUAVE } };
      ws.mergeCells(f, 1, f, 3);
      f++;
    }
    f++;
  }

  escribirAviso(ws, f, AVISO_SIMULADO, 3);
  return ws;
}

function hojaResumen(wb, seccion) {
  const ws = wb.addWorksheet('Resumen');
  configurarImpresion(ws);
  let f = escribirTitulo(ws, 2, 'Resumen del período', 'Cada indicador se presenta junto a la fórmula con la que se calculó.');

  const items = seccion.bloques[0].items;
  const filas = items.map((k) => ({
    indicador: k.label,
    valor: k.valor,
    unidad: k.unidad ?? '',
    formula: k.formula ?? '',
    nota: k.ayuda ?? '',
  }));

  // El formato numérico depende de la unidad de cada fila, no de la columna,
  // así que se escribe la tabla y luego se ajusta celda a celda.
  const { siguiente } = escribirTabla(ws, f, {
    columnas: [
      { clave: 'indicador', label: 'Indicador', tipo: 'texto' },
      { clave: 'valor', label: 'Valor', tipo: 'kg' },
      { clave: 'unidad', label: 'Unidad', tipo: 'texto' },
      { clave: 'formula', label: 'Fórmula', tipo: 'texto' },
      { clave: 'nota', label: 'Cómo se lee', tipo: 'texto' },
    ],
    filas,
    alto: 17,
  });

  items.forEach((k, i) => {
    const c = ws.getCell(f + 1 + i, 2);
    c.numFmt = k.unidad === 'USD' ? FORMATOS.usd
      : k.unidad === '%' ? FORMATOS.pct
      : k.unidad === 'kg' ? FORMATOS.kg
      : FORMATOS.entero;
    c.font = { name: FUENTE, size: 11, bold: true, color: { argb: TINTA } };
  });
  ws.getColumn(4).width = 42;
  ws.getColumn(5).width = 62;

  return siguiente;
}

function hojaSerie(wb, seccion) {
  const bloque = seccion.bloques[0];
  const ws = wb.addWorksheet('Evolución');
  configurarImpresion(ws, { horizontal: true });

  let f = escribirTitulo(ws, 2, seccion.titulo, seccion.nota);

  const columnas = [
    { clave: 'etiqueta', label: 'Mes', tipo: 'texto' },
    ...bloque.medidas.map((m) => ({ clave: m.clave, label: m.label, tipo: m.tipo })),
  ];

  const { siguiente, rangoDatos } = escribirTabla(ws, f, {
    columnas,
    filas: bloque.puntos,
    totalizar: bloque.medidas.map((m) => m.clave),
    barrasEn: bloque.medidas[0]?.clave,
    alto: 17,
  });

  escribirNota(
    ws,
    siguiente,
    `Para insertar un gráfico nativo: seleccione el rango ${rangoDatos} y pulse Alt+F1. ` +
    'Las barras dentro de la columna de kilos son formato condicional nativo de Excel y se recalculan solas al filtrar.',
    columnas.length,
  );
  return ws;
}

function hojaTabla(wb, seccion, bloque, nombreHoja) {
  const ws = wb.addWorksheet(nombreHoja.slice(0, 31));
  configurarImpresion(ws, { horizontal: bloque.columnas.length > 6 });

  let f = escribirTitulo(ws, 2, bloque.subtitulo ?? seccion.titulo, seccion.nota);

  const medidaPrincipal = bloque.columnas.find((c) => c.tipo === 'kg')?.clave ?? null;
  const { siguiente } = escribirTabla(ws, f, {
    columnas: bloque.columnas,
    filas: bloque.filas,
    totalizar: bloque.totalizar ?? [],
    barrasEn: bloque.densa ? null : medidaPrincipal,
    alto: bloque.densa ? 14 : 16,
  });

  if (bloque.densa) {
    escribirNota(
      ws,
      siguiente,
      'Cada fila es una línea de trazabilidad verificable: enlaza el acta de recepción del benefactor ' +
      'con el comprobante firmado por la organización receptora. Los filtros de la cabecera permiten ' +
      'aislar un lote, una organización o un mes concreto.',
      Math.min(bloque.columnas.length, 10),
    );
  }
  return ws;
}

function hojaMetodologia(wb, seccion, reporte) {
  const ws = wb.addWorksheet('Metodología');
  configurarImpresion(ws);
  ws.getColumn(1).width = 26;
  ws.getColumn(2).width = 40;
  ws.getColumn(3).width = 76;

  let f = escribirTitulo(ws, 2, 'Metodología, supuestos y alcance');

  for (const bloque of seccion.bloques) {
    if (bloque.tipo === 'definiciones') {
      f = escribirRotulo(ws, f, 'Definiciones y supuestos');
      for (const d of bloque.items) {
        f = escribirCampo(ws, f, d.label, d.valor, { nota: d.nota });
      }
      f++;
    } else if (bloque.tipo === 'lista') {
      f = escribirRotulo(ws, f, bloque.subtitulo ?? 'Notas');
      for (const item of bloque.items) {
        ws.mergeCells(f, 1, f, 3);
        const c = ws.getCell(f, 1);
        c.value = `— ${item}`;
        c.font = { name: FUENTE, size: 9.5, color: { argb: TINTA } };
        c.alignment = { wrapText: true, vertical: 'top' };
        f++;
      }
      f++;
    }
  }

  f = escribirRotulo(ws, f, 'Trazabilidad de este documento');
  f = escribirCampo(ws, f, 'Folio', reporte.folio, { mono: true });
  f = escribirCampo(ws, f, 'Huella SHA-256', reporte.hash, { mono: true });
  f = escribirCampo(ws, f, 'Archivo de origen', reporte.sello.archivo, { mono: true });
  f = escribirCampo(ws, f, 'Emitido', fechaHora(reporte.emitidoEn));
  f++;
  escribirAviso(ws, f, AVISO_SIMULADO, 3);
  return ws;
}

const NOMBRE_HOJA = {
  aporte: 'Recuperaciones',
  productos: 'Productos',
  destino: 'Destino',
  territorio: 'Territorio',
  benefactores: 'Benefactores',
  entregas: 'Entregas',
  trazabilidad: 'Trazabilidad',
  calidad: 'Calidad',
};

/** Construye el libro de informe y devuelve su buffer. */
export async function construirInformeXlsx(reporte) {
  const wb = await nuevoLibro(
    `${reporte.plantilla.label} — ${reporte.destinatario.nombre}`,
    `Folio ${reporte.folio}`,
  );

  hojaPortada(wb, reporte);

  for (const seccion of reporte.secciones) {
    if (seccion.id === 'resumen') {
      hojaResumen(wb, seccion);
    } else if (seccion.id === 'evolucion') {
      hojaSerie(wb, seccion);
    } else if (seccion.id === 'metodologia') {
      hojaMetodologia(wb, seccion, reporte);
    } else {
      const tablas = seccion.bloques.filter((b) => b.tipo === 'tabla' && b.filas.length);
      tablas.forEach((bloque, i) => {
        const base = NOMBRE_HOJA[seccion.id] ?? seccion.titulo;
        hojaTabla(wb, seccion, bloque, tablas.length > 1 ? `${base} ${i + 1}` : base);
      });
    }
  }

  return wb.xlsx.writeBuffer();
}

/** Genera y descarga el informe. */
export async function descargarInformeXlsx(reporte) {
  const buffer = await construirInformeXlsx(reporte);
  const nombre = `informe-${nombreArchivo(reporte.destinatario.nombre)}-${reporte.folio}.xlsx`;
  descargarXlsx(buffer, nombre);
  return nombre;
}

/* ══════════════════════════════════════════════════════════════════════════
   2. MODELO PARA POWER BI
   ══════════════════════════════════════════════════════════════════════════ */

/** Escribe una tabla de Excel con nombre: Power BI la detecta como entidad. */
function hojaModelo(wb, nombre, columnas, filas, descripcion) {
  const ws = wb.addWorksheet(nombre.slice(0, 31));

  ws.addTable({
    name: nombre,
    ref: 'A1',
    headerRow: true,
    style: { theme: 'TableStyleLight8', showRowStripes: true },
    columns: columnas.map((c) => ({ name: c.label ?? c.clave, filterButton: true })),
    rows: filas.map((fila) => columnas.map((c) => {
      const v = fila[c.clave];
      return v === undefined ? null : v;
    })),
  });

  columnas.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = anchoDe(c);
    if (c.tipo && FORMATOS[c.tipo] && c.tipo !== 'texto' && c.tipo !== 'id') {
      col.numFmt = FORMATOS[c.tipo];
    }
  });
  ws.getRow(1).font = { name: FUENTE, size: 9.5, bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  if (descripcion) {
    ws.getCell(1, columnas.length + 2).value = descripcion;
    ws.getCell(1, columnas.length + 2).font = { name: FUENTE, size: 9, italic: true, color: { argb: TINTA_SUAVE } };
  }
  return ws;
}

/** Tabla de fechas continua: Power BI la necesita para la inteligencia de tiempo. */
function construirDimTiempo(desde, hasta) {
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const filas = [];
  const cursor = new Date(desde.getFullYear(), desde.getMonth(), 1);
  const fin = new Date(hasta.getFullYear(), hasta.getMonth() + 1, 0);

  while (cursor <= fin) {
    const mes = cursor.getMonth();
    filas.push({
      fecha: new Date(cursor),
      clave_fecha: iso(cursor),
      anio: cursor.getFullYear(),
      trimestre: `T${Math.floor(mes / 3) + 1}`,
      anio_trimestre: `${cursor.getFullYear()}-T${Math.floor(mes / 3) + 1}`,
      numero_mes: mes + 1,
      mes: MESES[mes],
      anio_mes: `${cursor.getFullYear()}-${String(mes + 1).padStart(2, '0')}`,
      mes_corto: `${MESES[mes].slice(0, 3)} ${cursor.getFullYear()}`,
      dia: cursor.getDate(),
      dia_semana: DIAS[cursor.getDay()],
      es_fin_semana: cursor.getDay() === 0 || cursor.getDay() === 6 ? 'Sí' : 'No',
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return filas;
}

const MEDIDAS_DAX = `// ───────────────────────────────────────────────────────────────────────────
// MEDIDAS DAX SUGERIDAS — Kernel Nutritivo
// Pegar en Power BI: Modelado → Nueva medida (una por una).
// Requiere haber marcado Dim_Tiempo como tabla de fechas.
// ───────────────────────────────────────────────────────────────────────────

Kg recibidos = SUM ( Hecho_Lotes[kg_recibidos] )

Kg aceptados = SUM ( Hecho_Lotes[kg_aceptados] )

Kg descartados = SUM ( Hecho_Lotes[kg_descartados] )

Kg entregados = SUM ( Hecho_Entregas[kg_entregados] )

Saldo en bodega = SUM ( Hecho_Lotes[kg_saldo] )

Valor recuperado USD = SUM ( Hecho_Lotes[valor_recuperado_usd] )

Valor entregado USD = SUM ( Hecho_Entregas[valor_entregado_usd] )

Raciones estimadas = SUM ( Hecho_Entregas[raciones_estimadas] )

Merma % =
DIVIDE ( [Kg descartados], [Kg recibidos] )

Aprovechamiento % =
DIVIDE ( [Kg entregados], [Kg aceptados] )

Organizaciones alcanzadas =
DISTINCTCOUNT ( Hecho_Entregas[id_organizacion] )

Benefactores activos =
DISTINCTCOUNT ( Hecho_Entregas[id_donante] )

Lotes trazados =
DISTINCTCOUNT ( Hecho_Entregas[id_lote] )

CO2e evitado kg =
[Kg entregados] * ${KG_CO2E_POR_KG}

Kg entregados mes anterior =
CALCULATE ( [Kg entregados], DATEADD ( Dim_Tiempo[fecha], -1, MONTH ) )

Variación mensual % =
VAR Anterior = [Kg entregados mes anterior]
RETURN DIVIDE ( [Kg entregados] - Anterior, Anterior )

Kg entregados acumulado año =
CALCULATE ( [Kg entregados], DATESYTD ( Dim_Tiempo[fecha] ) )

Días promedio en bodega =
AVERAGEX (
    Hecho_Entregas,
    DATEDIFF ( RELATED ( Hecho_Lotes[fecha_recepcion] ), Hecho_Entregas[fecha_entrega], DAY )
)
`;

const LEEME = [
  ['Modelo de datos para Power BI — Kernel Nutritivo', ''],
  ['', ''],
  ['Cómo cargarlo', ''],
  ['1', 'En Power BI Desktop: Inicio → Obtener datos → Libro de Excel, y seleccione este archivo.'],
  ['2', 'En el Navegador marque las tablas que aparecen con icono de tabla (no las hojas). Están todas listas.'],
  ['3', 'Cargue. No hace falta ninguna transformación en Power Query: los tipos ya vienen correctos.'],
  ['4', 'Vaya a Modelo y cree las relaciones de la lista de abajo (Power BI detecta la mayoría solo).'],
  ['5', 'Seleccione Dim_Tiempo → Herramientas de tabla → Marcar como tabla de fechas → columna "fecha".'],
  ['6', 'Abra la hoja Medidas_DAX y pegue las medidas una a una en Modelado → Nueva medida.'],
  ['', ''],
  ['Relaciones a crear', 'Cardinalidad: uno a varios, dirección simple'],
  ['Dim_Benefactor[id_donante]', '→ Hecho_Entregas[id_donante]'],
  ['Dim_Benefactor[id_donante]', '→ Hecho_Lotes[id_donante]'],
  ['Dim_Organizacion[id_organizacion]', '→ Hecho_Entregas[id_organizacion]'],
  ['Dim_Producto[id_producto]', '→ Hecho_Entregas[id_producto]'],
  ['Dim_Producto[id_producto]', '→ Hecho_Lotes[id_producto]'],
  ['Hecho_Lotes[id_lote]', '→ Hecho_Entregas[id_lote]'],
  ['Dim_Donacion[id_donacion]', '→ Hecho_Lotes[id_donacion]'],
  ['Dim_Entrega[id_entrega]', '→ Hecho_Entregas[id_entrega]'],
  ['Dim_Tiempo[fecha]', '→ Hecho_Entregas[fecha_entrega]  (relación activa)'],
  ['Dim_Tiempo[fecha]', '→ Hecho_Lotes[fecha_recepcion]  (relación inactiva; usar con USERELATIONSHIP)'],
  ['', ''],
  ['Granularidad', ''],
  ['Hecho_Entregas', 'Una fila por línea de entrega: un lote que sale hacia una organización en una fecha.'],
  ['Hecho_Lotes', 'Una fila por lote recibido y controlado en el centro de acopio.'],
  ['', ''],
  ['Nota sobre las dos fechas', ''],
  ['', 'La recepción y la entrega son hechos distintos: un lote puede entrar en julio y salir en agosto.'],
  ['', 'Por eso la relación con Dim_Tiempo activa es la de entrega, y la de recepción queda inactiva.'],
  ['', 'Para analizar por fecha de recepción use CALCULATE con USERELATIONSHIP sobre Hecho_Lotes[fecha_recepcion].'],
];

/**
 * Construye el libro con el modelo en estrella.
 *
 * @param {object} store
 * @param {object} [vista]  si se pasa, el modelo se acota al alcance de ese
 *                          destinatario; si no, se exporta la operación completa.
 */
export async function construirModeloPowerBI(store, vista = null) {
  const wb = await nuevoLibro('Modelo de trazabilidad para Power BI', 'Esquema en estrella — Banco de Alimentos Imbabura');

  const detalles = vista ? vista.detalles : store.tablas.Detalle_entregas;
  const lotes = vista
    ? [...new Map([...vista.lotes, ...vista.lotesRecibidos].map((l) => [l.id_lote, l])).values()]
    : store.tablas.Lotes;
  const idsDonante = new Set([...detalles.map((d) => d.id_donante), ...lotes.map((l) => l.id_donante)]);
  const idsOrg = new Set(detalles.map((d) => d.id_organizacion));
  const idsProd = new Set([...detalles.map((d) => d.id_producto), ...lotes.map((l) => l.id_producto)]);
  const idsDonacion = new Set(lotes.map((l) => l.id_donacion));
  const idsEntrega = new Set(detalles.map((d) => d.id_entrega));

  /* ── Hoja de instrucciones ─────────────────────────────────────────────── */
  const wsLeeme = wb.addWorksheet('_Lea_me', { properties: { tabColor: { argb: VERDE } } });
  wsLeeme.getColumn(1).width = 38;
  wsLeeme.getColumn(2).width = 96;
  LEEME.forEach((par, i) => {
    const r = wsLeeme.getRow(i + 2);
    r.getCell(1).value = par[0];
    r.getCell(2).value = par[1];
    const esTitulo = par[0] && !par[1] && !/^\d$/.test(par[0]);
    r.getCell(1).font = {
      name: FUENTE, size: esTitulo ? 11 : 9.5, bold: esTitulo || !par[1],
      color: { argb: esTitulo ? VERDE : TINTA },
    };
    r.getCell(2).font = { name: FUENTE, size: 9.5, color: { argb: TINTA } };
    r.getCell(2).alignment = { wrapText: true, vertical: 'top' };
  });
  if (vista) {
    escribirAviso(
      wsLeeme,
      LEEME.length + 4,
      `Modelo acotado al alcance de ${vista.sujeto?.nombre_organizacion ?? 'la Fundación'} ` +
      `(${vista.politica.label}). Contiene únicamente los registros que este destinatario puede ver.`,
      2,
    );
  }

  /* ── Dimensiones ───────────────────────────────────────────────────────── */
  hojaModelo(wb, 'Dim_Benefactor', [
    { clave: 'id_donante', label: 'id_donante', tipo: 'id' },
    { clave: 'nombre_organizacion', label: 'benefactor', tipo: 'texto' },
    { clave: 'tipo_actor', label: 'tipo_actor', tipo: 'texto' },
    { clave: 'sector', label: 'sector', tipo: 'texto' },
    { clave: 'provincia', label: 'provincia', tipo: 'texto' },
    { clave: 'canton', label: 'canton', tipo: 'texto' },
    { clave: 'periodicidad_informe', label: 'periodicidad_informe', tipo: 'texto' },
    { clave: 'formato_preferido', label: 'formato_preferido', tipo: 'texto' },
    { clave: 'estado_relacion', label: 'estado_relacion', tipo: 'texto' },
    { clave: 'fecha_alta', label: 'fecha_alta', tipo: 'fecha' },
  ], store.tablas.Donantes.filter((d) => idsDonante.has(d.id_donante)),
  'Dimensión de benefactores y aliados.');

  hojaModelo(wb, 'Dim_Organizacion', [
    { clave: 'id_organizacion', label: 'id_organizacion', tipo: 'id' },
    { clave: 'nombre_organizacion', label: 'organizacion', tipo: 'texto' },
    { clave: 'tipo_organizacion', label: 'tipo_organizacion', tipo: 'texto' },
    { clave: 'provincia', label: 'provincia', tipo: 'texto' },
    { clave: 'canton', label: 'canton', tipo: 'texto' },
    { clave: 'poblacion_prioritaria', label: 'poblacion_prioritaria', tipo: 'texto' },
    { clave: 'beneficiarios_estimados', label: 'beneficiarios_estimados', tipo: 'entero' },
    { clave: 'prioridad', label: 'prioridad', tipo: 'texto' },
    { clave: 'estado', label: 'estado', tipo: 'texto' },
  ], store.tablas.Organizaciones.filter((o) => idsOrg.has(o.id_organizacion)),
  'Dimensión de organizaciones receptoras.');

  hojaModelo(wb, 'Dim_Producto', [
    { clave: 'id_producto', label: 'id_producto', tipo: 'id' },
    { clave: 'producto', label: 'producto', tipo: 'texto' },
    { clave: 'categoria', label: 'categoria', tipo: 'texto' },
    { clave: 'tipo_almacenamiento', label: 'tipo_almacenamiento', tipo: 'texto' },
    { clave: 'unidad_base', label: 'unidad_base', tipo: 'texto' },
    { clave: 'vida_util_referencial_dias', label: 'vida_util_dias', tipo: 'entero' },
    { clave: 'valor_referencial_usd_kg', label: 'valor_referencial_usd_kg', tipo: 'usd' },
    { clave: 'condicion_almacenamiento', label: 'condicion_almacenamiento', tipo: 'texto' },
  ], store.tablas.Productos.filter((p) => idsProd.has(p.id_producto)),
  'Dimensión del catálogo de alimentos.');

  hojaModelo(wb, 'Dim_Donacion', [
    { clave: 'id_donacion', label: 'id_donacion', tipo: 'id' },
    { clave: 'id_donante', label: 'id_donante', tipo: 'id' },
    { clave: 'numero_acta', label: 'numero_acta', tipo: 'id' },
    { clave: 'fecha_recepcion', label: 'fecha_recepcion', tipo: 'fecha' },
    { clave: 'canal', label: 'canal', tipo: 'texto' },
    { clave: 'motivo_recuperacion', label: 'motivo_recuperacion', tipo: 'texto' },
    { clave: 'centro_recepcion', label: 'centro_recepcion', tipo: 'texto' },
    { clave: 'kg_declarados', label: 'kg_declarados', tipo: 'kg' },
    { clave: 'estado_donacion', label: 'estado_donacion', tipo: 'texto' },
  ], store.tablas.Donaciones.filter((d) => idsDonacion.has(d.id_donacion)),
  'Cabecera de cada acto de recuperación, con su acta.');

  hojaModelo(wb, 'Dim_Entrega', [
    { clave: 'id_entrega', label: 'id_entrega', tipo: 'id' },
    { clave: 'numero_comprobante', label: 'numero_comprobante', tipo: 'id' },
    { clave: 'fecha_entrega', label: 'fecha_entrega', tipo: 'fecha' },
    { clave: 'id_organizacion', label: 'id_organizacion', tipo: 'id' },
    { clave: 'canton', label: 'canton_destino', tipo: 'texto' },
    { clave: 'ruta', label: 'ruta', tipo: 'texto' },
    { clave: 'estado_entrega', label: 'estado_entrega', tipo: 'texto' },
    { clave: 'personas_alcanzadas_estimadas', label: 'personas_alcanzadas_estimadas', tipo: 'entero' },
  ], store.tablas.Entregas.filter((e) => idsEntrega.has(e.id_entrega)),
  'Cabecera de cada entrega, con su comprobante.');

  /* ── Tabla de tiempo ───────────────────────────────────────────────────── */
  const fechas = [
    ...lotes.map((l) => l.fecha_recepcion),
    ...detalles.map((d) => d.fecha_entrega),
  ].filter((d) => d instanceof Date && !Number.isNaN(d.getTime()));
  const minimo = fechas.length ? new Date(Math.min(...fechas)) : new Date();
  const maximo = fechas.length ? new Date(Math.max(...fechas)) : new Date();

  hojaModelo(wb, 'Dim_Tiempo', [
    { clave: 'fecha', label: 'fecha', tipo: 'fecha' },
    { clave: 'anio', label: 'anio', tipo: 'entero' },
    { clave: 'trimestre', label: 'trimestre', tipo: 'texto' },
    { clave: 'anio_trimestre', label: 'anio_trimestre', tipo: 'texto' },
    { clave: 'numero_mes', label: 'numero_mes', tipo: 'entero' },
    { clave: 'mes', label: 'mes', tipo: 'texto' },
    { clave: 'anio_mes', label: 'anio_mes', tipo: 'texto' },
    { clave: 'mes_corto', label: 'mes_corto', tipo: 'texto' },
    { clave: 'dia', label: 'dia', tipo: 'entero' },
    { clave: 'dia_semana', label: 'dia_semana', tipo: 'texto' },
    { clave: 'es_fin_semana', label: 'es_fin_semana', tipo: 'texto' },
  ], construirDimTiempo(minimo, maximo),
  'Tabla de fechas continua. Marcar como tabla de fechas sobre la columna "fecha".');

  /* ── Hechos ────────────────────────────────────────────────────────────── */
  hojaModelo(wb, 'Hecho_Lotes', [
    { clave: 'id_lote', label: 'id_lote', tipo: 'id' },
    { clave: 'id_donacion', label: 'id_donacion', tipo: 'id' },
    { clave: 'id_donante', label: 'id_donante', tipo: 'id' },
    { clave: 'id_producto', label: 'id_producto', tipo: 'id' },
    { clave: 'fecha_recepcion', label: 'fecha_recepcion', tipo: 'fecha' },
    { clave: 'fecha_caducidad_preferente', label: 'fecha_caducidad', tipo: 'fecha' },
    { clave: 'kg_recibidos', label: 'kg_recibidos', tipo: 'kg' },
    { clave: 'kg_aceptados', label: 'kg_aceptados', tipo: 'kg' },
    { clave: 'kg_descartados', label: 'kg_descartados', tipo: 'kg' },
    { clave: 'motivo_descarte', label: 'motivo_descarte', tipo: 'texto' },
    { clave: 'kg_distribuidos', label: 'kg_distribuidos', tipo: 'kg' },
    { clave: 'kg_saldo', label: 'kg_saldo', tipo: 'kg' },
    { clave: 'valor_referencial_usd_kg', label: 'valor_referencial_usd_kg', tipo: 'usd' },
    { clave: 'valor_recuperado_usd', label: 'valor_recuperado_usd', tipo: 'usd' },
    { clave: 'temperatura_recepcion_c', label: 'temperatura_recepcion_c', tipo: 'decimal' },
    { clave: 'resultado_control_calidad', label: 'resultado_control_calidad', tipo: 'texto' },
    { clave: 'ubicacion_almacenamiento', label: 'ubicacion_almacenamiento', tipo: 'texto' },
    { clave: 'estado_lote', label: 'estado_lote', tipo: 'texto' },
    { clave: '_diasBodega', label: 'dias_en_bodega', tipo: 'entero' },
    { clave: '_merma', label: 'merma_pct', tipo: 'pct' },
  ], lotes.map((l) => ({ ...l, _diasBodega: l._d?.diasBodega ?? null, _merma: l._d?.merma ?? null })),
  'Grano: un lote recibido y controlado.');

  hojaModelo(wb, 'Hecho_Entregas', [
    { clave: 'id_detalle', label: 'id_detalle', tipo: 'id' },
    { clave: 'id_entrega', label: 'id_entrega', tipo: 'id' },
    { clave: 'id_lote', label: 'id_lote', tipo: 'id' },
    { clave: 'id_donante', label: 'id_donante', tipo: 'id' },
    { clave: 'id_producto', label: 'id_producto', tipo: 'id' },
    { clave: 'id_organizacion', label: 'id_organizacion', tipo: 'id' },
    { clave: 'fecha_entrega', label: 'fecha_entrega', tipo: 'fecha' },
    { clave: 'categoria', label: 'categoria', tipo: 'texto' },
    { clave: 'kg_entregados', label: 'kg_entregados', tipo: 'kg' },
    { clave: 'unidades_equivalentes', label: 'unidades_equivalentes', tipo: 'entero' },
    { clave: 'raciones_estimadas', label: 'raciones_estimadas', tipo: 'entero' },
    { clave: 'valor_entregado_usd', label: 'valor_entregado_usd', tipo: 'usd' },
    { clave: 'destino_uso', label: 'destino_uso', tipo: 'texto' },
  ], detalles,
  'Grano: una línea de entrega. Es la tabla de hechos principal.');

  if (!vista) {
    hojaModelo(wb, 'Hecho_Incidencias', [
      { clave: 'id_incidencia', label: 'id_incidencia', tipo: 'id' },
      { clave: 'tipo_entidad', label: 'tipo_entidad', tipo: 'texto' },
      { clave: 'id_entidad', label: 'id_entidad', tipo: 'id' },
      { clave: 'fecha_incidencia', label: 'fecha_incidencia', tipo: 'fecha' },
      { clave: 'tipo_incidencia', label: 'tipo_incidencia', tipo: 'texto' },
      { clave: 'severidad', label: 'severidad', tipo: 'texto' },
      { clave: 'accion_aplicada', label: 'accion_aplicada', tipo: 'texto' },
      { clave: 'estado_incidencia', label: 'estado_incidencia', tipo: 'texto' },
      { clave: 'fecha_cierre', label: 'fecha_cierre', tipo: 'fecha' },
    ], store.tablas.Incidencias,
    'Grano: una incidencia sobre un lote, donación o entrega.');
  }

  /* ── Medidas DAX ───────────────────────────────────────────────────────── */
  const wsDax = wb.addWorksheet('Medidas_DAX');
  wsDax.getColumn(1).width = 120;
  MEDIDAS_DAX.split('\n').forEach((linea, i) => {
    const c = wsDax.getCell(i + 1, 1);
    c.value = linea;
    c.font = {
      name: 'Consolas', size: 9.5,
      color: { argb: linea.trim().startsWith('//') ? TINTA_SUAVE : TINTA },
    };
  });

  return wb.xlsx.writeBuffer();
}

/** Genera y descarga el modelo para Power BI. */
export async function descargarModeloPowerBI(store, vista = null) {
  const buffer = await construirModeloPowerBI(store, vista);
  const sufijo = vista?.sujeto ? `-${nombreArchivo(vista.sujeto.nombre_organizacion)}` : '-completo';
  const nombre = `modelo-powerbi${sufijo}-${iso(new Date())}.xlsx`;
  descargarXlsx(buffer, nombre);
  return nombre;
}

export { VERDE_CLARO };
