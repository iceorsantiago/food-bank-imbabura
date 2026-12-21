/**
 * Adaptador: filas de GET /api/datos → lectura como la de leerLibro().
 *
 * El backend ya serializa números (NUMERIC→float) y nulos; aquí solo falta
 * devolver las fechas a Date —construirModelo y validar exigen instanceof Date—
 * parseadas en hora local (new Date('AAAA-MM-DD') sería UTC y desplaza el día).
 *
 * Cada fila lleva su `_origen`. Cuando la fuente era el libro apuntaba a la
 * hoja y la celda; ahora el sistema de registro es Postgres, así que apunta a
 * la tabla y a la clave primaria. Es lo honesto: la fila del Excel dejó de ser
 * el original en cuanto la base pasó a ser la fuente. Sin esto, el cajón de
 * procedencia seguía abriéndose y mostraba un guion, prometiendo una
 * trazabilidad que ya no entregaba.
 */

/**
 * Clave que identifica cada fila en la base. Catálogos y diccionario no tienen
 * una columna única, así que se identifican por su par de columnas, tal como
 * los identifica Postgres.
 */
const PK_DE = {
  Donantes: ['id_donante'],
  Productos: ['id_producto'],
  Donaciones: ['id_donacion'],
  Lotes: ['id_lote'],
  Organizaciones: ['id_organizacion'],
  Entregas: ['id_entrega'],
  Detalle_entregas: ['id_detalle'],
  Incidencias: ['id_incidencia'],
  Catalogos: ['catalogo', 'codigo_o_valor'],
  Diccionario: ['tabla', 'campo'],
};

/** Valor legible de la clave: «LOT-00715», «unidad_racion·0,45 kg». */
function claveDeFila(tabla, fila) {
  const cols = PK_DE[tabla];
  if (!cols) return null;
  const partes = cols.map((c) => fila[c]).filter((v) => v != null && v !== '');
  return partes.length === cols.length ? partes.join('·') : null;
}

const TABLA_DE = {
  donantes: 'Donantes',
  productos: 'Productos',
  donaciones: 'Donaciones',
  lotes: 'Lotes',
  organizaciones: 'Organizaciones',
  entregas: 'Entregas',
  detalle_entregas: 'Detalle_entregas',
  incidencias: 'Incidencias',
  catalogos: 'Catalogos',
  diccionario: 'Diccionario',
};

/** Campos fecha por tabla, espejo de schema.js en src/lib/ingest/schema.js. */
const FECHAS = {
  Donantes: new Set(['fecha_alta']),
  Donaciones: new Set(['fecha_registro', 'fecha_retiro', 'fecha_recepcion']),
  Lotes: new Set(['fecha_recepcion', 'fecha_caducidad_preferente']),
  Entregas: new Set(['fecha_entrega']),
  Detalle_entregas: new Set(['fecha_entrega']),
  Incidencias: new Set(['fecha_incidencia', 'fecha_cierre']),
};

function aFecha(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * @param {object} datos  respuesta de GET /api/datos
 * @returns {object} lectura lista para validar() y construirModelo()
 */
export function adaptarDatosDB(datos) {
  const tablas = {};
  const hojasReconocidas = [];
  for (const [claveDB, tabla] of Object.entries(TABLA_DE)) {
    const fechas = FECHAS[tabla] ?? new Set();
    const filas = (datos[claveDB] ?? []).map((f) => {
      const fila = { ...f };
      for (const campo of fechas) {
        if (campo in fila) fila[campo] = aFecha(fila[campo]);
      }
      // La DB usa (id_lote, id_donacion, id_entrega); el esquema valida
      // (tipo_entidad, id_entidad). Se deriva en la dirección que falta
      // (espejo de normalizarIncidencia en buildStore.js).
      if (tabla === 'Incidencias' && fila.id_entidad == null) {
        if (fila.id_lote != null) { fila.tipo_entidad = 'Lote'; fila.id_entidad = fila.id_lote; }
        else if (fila.id_donacion != null) { fila.tipo_entidad = 'Donación'; fila.id_entidad = fila.id_donacion; }
        else if (fila.id_entrega != null) { fila.tipo_entidad = 'Entrega'; fila.id_entidad = fila.id_entrega; }
      }
      // Procedencia: dónde vive esta fila en el sistema de registro.
      Object.defineProperty(fila, '_origen', {
        value: { hoja: claveDB, fila: claveDeFila(tabla, fila), tabla, fuente: 'db' },
        enumerable: false,
      });
      return fila;
    });
    tablas[tabla] = filas;
    hojasReconocidas.push({
      hoja: claveDB, tabla, filas: filas.length,
      columnasIgnoradas: [], columnasFaltantes: [],
    });
  }

  // El supuesto de ración lo manda la base (parametros_simulacion), no el código.
  // Solo si la hoja Catalogos no lo trae: la primera coincidencia gana en buildStore.
  const racion = datos?.parametros?.kg_por_racion;
  if (racion != null && !(tablas.Catalogos ?? []).some((c) => c.catalogo === 'unidad_racion')) {
    tablas.Catalogos.unshift({
      catalogo: 'unidad_racion',
      codigo_o_valor: String(racion),
      descripcion: 'Parámetro de la base de datos.',
    });
    hojasReconocidas.find((h) => h.tabla === 'Catalogos').filas += 1;
  }

  return {
    eventos: (datos.eventos_trazabilidad ?? []).map((e) => ({ ...e, escaneado_en: new Date(e.escaneado_en) })),
    archivo: {
      nombre: 'base de datos (Postgres)',
      bytes: JSON.stringify(datos)?.length ?? 0,
      hojas: Object.keys(TABLA_DE),
      leidoEn: new Date(),
    },
    tablas,
    hojasReconocidas,
    hojasDesconocidas: [],
  };
}
