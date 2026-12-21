/**
 * Ingesta: libro de Excel → filas crudas con procedencia.
 *
 * Esta etapa no interpreta ni corrige nada. Su único trabajo es leer las hojas,
 * reconocer las columnas aunque vengan con otro orden, otra caja o con tildes, y
 * dejar cada fila etiquetada con la hoja y el número de fila real del archivo.
 * Esa etiqueta es la que después permite que un número del reporte abra la
 * celda exacta de la que salió.
 */

import * as XLSX from 'xlsx';
import { TABLAS, HOJAS_IGNORADAS } from './schema.js';

/** Clave de comparación: sin tildes, minúsculas, separadores unificados. */
function clave(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[\s.\-/]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/^_+|_+$/g, '');
}

/** Índice clave normalizada → nombre de tabla del esquema. */
const INDICE_HOJAS = (() => {
  const m = new Map();
  for (const nombre of Object.keys(TABLAS)) {
    m.set(clave(nombre), nombre);
    // Variantes habituales al exportar o renombrar hojas a mano
    m.set(clave(TABLAS[nombre].etiqueta), nombre);
  }
  // Sinónimos que aparecen cuando la hoja se rehace desde otro sistema
  m.set('detalle_entrega', 'Detalle_entregas');
  m.set('detalles_entregas', 'Detalle_entregas');
  m.set('detalle_de_entregas', 'Detalle_entregas');
  m.set('benefactores', 'Donantes');
  m.set('donante', 'Donantes');
  m.set('aliados', 'Donantes');
  m.set('organizaciones_receptoras', 'Organizaciones');
  m.set('receptores', 'Organizaciones');
  m.set('incidencia', 'Incidencias');
  m.set('catalogo', 'Catalogos');
  return m;
})();

/** Resuelve el nombre de hoja del archivo contra una tabla del esquema. */
export function reconocerHoja(nombreHoja) {
  return INDICE_HOJAS.get(clave(nombreHoja)) ?? null;
}

/**
 * Localiza la fila de cabecera. No asume que sea la primera: algunas hojas
 * llegan con un título o una fila en blanco encima. Se queda con la primera
 * fila de las diez iniciales que reconozca al menos dos campos del esquema.
 */
function localizarCabecera(matriz, camposEsperados) {
  const esperados = new Set(camposEsperados.map((c) => clave(c.campo)));
  let mejor = { indice: -1, aciertos: 0 };
  const limite = Math.min(matriz.length, 10);

  for (let i = 0; i < limite; i++) {
    const fila = matriz[i] ?? [];
    let aciertos = 0;
    for (const celda of fila) if (esperados.has(clave(celda))) aciertos++;
    if (aciertos > mejor.aciertos) mejor = { indice: i, aciertos };
  }
  return mejor.aciertos >= 2 ? mejor.indice : -1;
}

/** Convierte un valor de celda al tipo que el esquema declara para ese campo. */
function convertir(valor, tipo) {
  if (valor === null || valor === undefined || valor === '') return null;

  if (tipo === 'numero') {
    if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
    // Acepta "1.234,56" (es-EC) y "1,234.56" (en-US) sin confundir los separadores
    const texto = String(valor).replace(/\s|\$|USD/gi, '');
    const normalizado = texto.includes(',') && texto.lastIndexOf(',') > texto.lastIndexOf('.')
      ? texto.replace(/\./g, '').replace(',', '.')
      : texto.replace(/,/g, '');
    const n = Number(normalizado);
    return Number.isFinite(n) ? n : null;
  }

  if (tipo === 'fecha') {
    if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor;
    if (typeof valor === 'number') {
      // Serial de Excel: días desde 1899-12-30
      const d = new Date(Math.round((valor - 25569) * 86400 * 1000));
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const texto = String(valor).trim();
    if (!texto) return null;
    // dd/mm/aaaa antes que el parser nativo, que lo leería como mm/dd/aaaa
    const m = texto.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (m) {
      const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(texto);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const texto = String(valor).trim();
  return texto === '' ? null : texto;
}

/**
 * Lee un ArrayBuffer de .xlsm/.xlsx/.csv y devuelve las filas por tabla.
 *
 * @param {ArrayBuffer} buffer      contenido del archivo
 * @param {string}      nombreArchivo  para el sello de procedencia
 * @returns {{
 *   archivo: {nombre: string, bytes: number, hojas: string[], leidoEn: Date},
 *   tablas: Record<string, object[]>,
 *   hojasReconocidas: Array<{hoja: string, tabla: string, filas: number, columnasIgnoradas: string[], columnasFaltantes: string[]}>,
 *   hojasDesconocidas: string[]
 * }}
 */
export function leerLibro(buffer, nombreArchivo = 'archivo.xlsx') {
  const libro = XLSX.read(buffer, { type: 'array', cellDates: true, cellNF: false, cellText: false });

  const tablas = {};
  const hojasReconocidas = [];
  const hojasDesconocidas = [];

  for (const nombreHoja of libro.SheetNames) {
    if (HOJAS_IGNORADAS.some((h) => clave(h) === clave(nombreHoja))) continue;

    const tabla = reconocerHoja(nombreHoja);
    if (!tabla) {
      hojasDesconocidas.push(nombreHoja);
      continue;
    }

    const meta = TABLAS[tabla];
    const hoja = libro.Sheets[nombreHoja];
    const matriz = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: null, blankrows: false });

    const iCabecera = localizarCabecera(matriz, meta.campos);
    if (iCabecera === -1) {
      hojasDesconocidas.push(nombreHoja);
      continue;
    }

    // Mapea posición de columna → campo del esquema
    const cabecera = matriz[iCabecera] ?? [];
    const porCampo = new Map(meta.campos.map((c) => [clave(c.campo), c]));
    const columnas = [];
    const columnasIgnoradas = [];

    cabecera.forEach((celda, idx) => {
      const c = porCampo.get(clave(celda));
      if (c) columnas.push({ idx, campo: c.campo, tipo: c.tipo });
      else if (celda !== null && String(celda).trim() !== '') columnasIgnoradas.push(String(celda));
    });

    const encontrados = new Set(columnas.map((c) => c.campo));
    const columnasFaltantes = meta.campos.filter((c) => !encontrados.has(c.campo)).map((c) => c.campo);

    const filas = [];
    for (let i = iCabecera + 1; i < matriz.length; i++) {
      const cruda = matriz[i];
      if (!cruda || cruda.every((v) => v === null || v === '')) continue;

      const registro = {};
      for (const col of columnas) registro[col.campo] = convertir(cruda[col.idx], col.tipo);

      // Procedencia: hoja y fila real del archivo, contando desde 1 como Excel
      Object.defineProperty(registro, '_origen', {
        value: { hoja: nombreHoja, fila: i + 1, tabla },
        enumerable: false,
      });
      filas.push(registro);
    }

    tablas[tabla] = filas;
    hojasReconocidas.push({
      hoja: nombreHoja,
      tabla,
      filas: filas.length,
      columnasIgnoradas,
      columnasFaltantes,
    });
  }

  return {
    archivo: {
      nombre: nombreArchivo,
      bytes: buffer.byteLength,
      hojas: libro.SheetNames,
      leidoEn: new Date(),
    },
    tablas,
    hojasReconocidas,
    hojasDesconocidas,
  };
}

/** Envoltorio para un File del navegador (input o arrastrar y soltar). */
export async function leerArchivo(file) {
  const buffer = await file.arrayBuffer();
  return leerLibro(buffer, file.name);
}
