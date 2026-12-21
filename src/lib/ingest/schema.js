/**
 * Esquema canónico de la base de trazabilidad.
 *
 * No está inventado: reproduce campo por campo la hoja "Diccionario" del
 * libro del Banco de Alimentos (106 definiciones). Es la única fuente de
 * verdad de la que dependen la ingesta, la validación y el reporte, de modo
 * que un cambio en la hoja se refleja cambiando solo este archivo.
 *
 * tipo:     'texto' | 'numero' | 'fecha'
 * requerido: true  → sin valor la fila no puede entrar al sistema
 * fk:       tabla destino; la integridad referencial se comprueba al validar
 */

export const TABLAS = {
  Donantes: {
    etiqueta: 'Benefactores y aliados',
    singular: 'benefactor',
    pk: 'id_donante',
    ruta: '/benefactores',
    prefijo: 'DON-',
    descripcion:
      'Organizaciones que aportan alimentos o colaboran con la Fundación. Es el destinatario natural del reporte personalizado.',
    campos: [
      { campo: 'id_donante', tipo: 'texto', requerido: true, def: 'Identificador único del benefactor, donante o aliado.' },
      { campo: 'nombre_organizacion', tipo: 'texto', def: 'Nombre ficticio de la organización.' },
      { campo: 'tipo_actor', tipo: 'texto', def: 'Rol principal en la red.' },
      { campo: 'sector', tipo: 'texto', def: 'Actividad económica.' },
      { campo: 'provincia', tipo: 'texto', def: 'Provincia de operación.' },
      { campo: 'canton', tipo: 'texto', def: 'Cantón de referencia.' },
      { campo: 'periodicidad_informe', tipo: 'texto', def: 'Frecuencia acordada para el informe.' },
      { campo: 'formato_preferido', tipo: 'texto', def: 'Formato de entrega preferido.' },
      { campo: 'area_contacto', tipo: 'texto', def: 'Área de contacto, sin datos personales.' },
      { campo: 'email_ficticio', tipo: 'texto', def: 'Correo sintético bajo example.org.' },
      { campo: 'estado_relacion', tipo: 'texto', def: 'Estado del vínculo institucional.' },
      { campo: 'fecha_alta', tipo: 'fecha', def: 'Fecha de incorporación a la red.' },
    ],
  },

  Productos: {
    etiqueta: 'Catálogo de productos',
    singular: 'producto',
    pk: 'id_producto',
    ruta: '/productos',
    prefijo: 'PRO-',
    descripcion: 'Normalización de los alimentos recuperados: categoría, conservación y valor referencial por kilogramo.',
    campos: [
      { campo: 'id_producto', tipo: 'texto', requerido: true, def: 'Identificador del producto.' },
      { campo: 'categoria', tipo: 'texto', def: 'Grupo alimentario.' },
      { campo: 'producto', tipo: 'texto', def: 'Nombre normalizado.' },
      { campo: 'tipo_almacenamiento', tipo: 'texto', def: 'Condición principal de almacenamiento.' },
      { campo: 'unidad_base', tipo: 'texto', def: 'Unidad de análisis.' },
      { campo: 'vida_util_referencial_dias', tipo: 'numero', def: 'Vida útil usada para la simulación.' },
      { campo: 'valor_referencial_usd_kg', tipo: 'numero', def: 'Valor ficticio por kilogramo.' },
      { campo: 'observacion_alergenos', tipo: 'texto', def: 'Advertencia general.' },
      { campo: 'condicion_almacenamiento', tipo: 'texto', def: 'Condición recomendada.' },
      { campo: 'estado', tipo: 'texto', def: 'Disponibilidad en el catálogo.' },
    ],
  },

  Donaciones: {
    etiqueta: 'Donaciones recibidas',
    singular: 'donación',
    pk: 'id_donacion',
    ruta: '/donaciones',
    prefijo: 'REC-',
    descripcion: 'Cada acto de recuperación: quién entregó, cuándo, por qué canal y con qué acta de respaldo.',
    campos: [
      { campo: 'id_donacion', tipo: 'texto', requerido: true, def: 'Identificador del ingreso o recuperación.' },
      { campo: 'id_donante', tipo: 'texto', requerido: true, fk: 'Donantes', def: 'FK a Donantes.id_donante.' },
      { campo: 'fecha_registro', tipo: 'fecha', def: 'Fecha de registro del ofrecimiento.' },
      { campo: 'fecha_retiro', tipo: 'fecha', def: 'Fecha de retiro o entrega acordada.' },
      { campo: 'fecha_recepcion', tipo: 'fecha', requerido: true, def: 'Fecha de ingreso al banco.' },
      { campo: 'canal', tipo: 'texto', def: 'Modalidad de recuperación.' },
      { campo: 'motivo_recuperacion', tipo: 'texto', def: 'Razón del excedente.' },
      { campo: 'centro_recepcion', tipo: 'texto', def: 'Bodega o centro de acopio.' },
      { campo: 'numero_acta', tipo: 'texto', def: 'Comprobante ficticio.' },
      { campo: 'kg_declarados', tipo: 'numero', def: 'Peso informado antes de recepción.' },
      { campo: 'estado_donacion', tipo: 'texto', def: 'Situación del ingreso.' },
      { campo: 'responsable_recepcion', tipo: 'texto', def: 'Equipo responsable, sin nombres personales.' },
      { campo: 'observaciones', tipo: 'texto', def: 'Novedad operativa.' },
    ],
  },

  Lotes: {
    etiqueta: 'Lotes',
    singular: 'lote',
    pk: 'id_lote',
    ruta: '/lotes',
    prefijo: 'LOT-',
    descripcion:
      'El eslabón físico: qué alimento entró, cuánto pasó el control de calidad, cuánto se descartó y cuánto queda en bodega.',
    campos: [
      { campo: 'id_lote', tipo: 'texto', requerido: true, def: 'Identificador único del lote.' },
      { campo: 'id_donacion', tipo: 'texto', requerido: true, fk: 'Donaciones', def: 'FK a Donaciones.id_donacion.' },
      { campo: 'id_donante', tipo: 'texto', requerido: true, fk: 'Donantes', def: 'FK a Donantes.id_donante, repetida para facilitar reportes.' },
      { campo: 'fecha_recepcion', tipo: 'fecha', requerido: true, def: 'Fecha de ingreso físico.' },
      { campo: 'id_producto', tipo: 'texto', requerido: true, fk: 'Productos', def: 'FK a Productos.id_producto.' },
      { campo: 'categoria', tipo: 'texto', def: 'Categoría repetida para análisis.' },
      { campo: 'producto', tipo: 'texto', def: 'Producto repetido para análisis.' },
      { campo: 'lote_origen', tipo: 'texto', def: 'Código ficticio del lote de origen.' },
      { campo: 'fecha_caducidad_preferente', tipo: 'fecha', def: 'Fecha preferente o de caducidad simulada.' },
      { campo: 'kg_recibidos', tipo: 'numero', def: 'Peso verificado al ingreso.' },
      { campo: 'kg_aceptados', tipo: 'numero', def: 'Peso apto luego del control.' },
      { campo: 'kg_descartados', tipo: 'numero', def: 'Peso retirado por control de calidad.' },
      { campo: 'motivo_descarte', tipo: 'texto', def: 'Causa del descarte.' },
      { campo: 'unidades_recibidas', tipo: 'numero', def: 'Unidades equivalentes recibidas.' },
      { campo: 'peso_unitario_kg', tipo: 'numero', def: 'Peso promedio por unidad.' },
      { campo: 'temperatura_recepcion_c', tipo: 'numero', def: 'Temperatura de recepción en °C.' },
      { campo: 'resultado_control_calidad', tipo: 'texto', def: 'Resultado del control.' },
      { campo: 'ubicacion_almacenamiento', tipo: 'texto', def: 'Zona de bodega.' },
      { campo: 'valor_referencial_usd_kg', tipo: 'numero', def: 'Valor ficticio por kg.' },
      { campo: 'valor_recuperado_usd', tipo: 'numero', def: 'Kg aceptados por valor referencial.' },
      { campo: 'kg_distribuidos', tipo: 'numero', def: 'Suma distribuida desde el lote.' },
      { campo: 'kg_saldo', tipo: 'numero', def: 'Kg aceptados menos kg distribuidos.' },
      { campo: 'estado_lote', tipo: 'texto', def: 'Estado operativo del lote.' },
    ],
  },

  Organizaciones: {
    etiqueta: 'Organizaciones receptoras',
    singular: 'organización',
    pk: 'id_organizacion',
    ruta: '/organizaciones',
    prefijo: 'ORG-',
    descripcion: 'Comedores, fundaciones y centros comunitarios que reciben los alimentos y los hacen llegar a las personas.',
    campos: [
      { campo: 'id_organizacion', tipo: 'texto', requerido: true, def: 'Identificador de la organización receptora.' },
      { campo: 'nombre_organizacion', tipo: 'texto', def: 'Nombre ficticio.' },
      { campo: 'tipo_organizacion', tipo: 'texto', def: 'Tipo de entidad social.' },
      { campo: 'provincia', tipo: 'texto', def: 'Provincia.' },
      { campo: 'canton', tipo: 'texto', def: 'Cantón.' },
      { campo: 'poblacion_prioritaria', tipo: 'texto', def: 'Grupo atendido principalmente.' },
      { campo: 'beneficiarios_estimados', tipo: 'numero', def: 'Población de referencia.' },
      { campo: 'prioridad', tipo: 'texto', def: 'Prioridad operativa simulada.' },
      { campo: 'area_contacto', tipo: 'texto', def: 'Área de contacto.' },
      { campo: 'email_ficticio', tipo: 'texto', def: 'Correo sintético bajo example.org.' },
      { campo: 'estado', tipo: 'texto', def: 'Estado del vínculo.' },
    ],
  },

  Entregas: {
    etiqueta: 'Entregas',
    singular: 'entrega',
    pk: 'id_entrega',
    ruta: '/entregas',
    prefijo: 'ENT-',
    descripcion: 'La salida hacia la comunidad: ruta, comprobante, kilos entregados y personas alcanzadas.',
    campos: [
      { campo: 'id_entrega', tipo: 'texto', requerido: true, def: 'Identificador de la entrega.' },
      { campo: 'fecha_entrega', tipo: 'fecha', requerido: true, def: 'Fecha de entrega.' },
      { campo: 'id_organizacion', tipo: 'texto', requerido: true, fk: 'Organizaciones', def: 'FK a Organizaciones.id_organizacion.' },
      { campo: 'canton', tipo: 'texto', def: 'Cantón de destino.' },
      { campo: 'ruta', tipo: 'texto', def: 'Ruta logística.' },
      { campo: 'responsable_entrega', tipo: 'texto', def: 'Equipo responsable.' },
      { campo: 'cargo_receptor', tipo: 'texto', def: 'Cargo, sin nombre personal.' },
      { campo: 'numero_comprobante', tipo: 'texto', def: 'Comprobante ficticio.' },
      { campo: 'estado_entrega', tipo: 'texto', def: 'Estado de la entrega.' },
      { campo: 'kg_entregados', tipo: 'numero', def: 'Peso total entregado.' },
      { campo: 'raciones_estimadas', tipo: 'numero', def: 'Raciones calculadas a 0,45 kg por ración.' },
      { campo: 'personas_alcanzadas_estimadas', tipo: 'numero', def: 'Estimación de personas alcanzadas.' },
      { campo: 'valor_entregado_usd', tipo: 'numero', def: 'Valor referencial entregado.' },
      { campo: 'observaciones', tipo: 'texto', def: 'Novedad de la entrega.' },
    ],
  },

  Detalle_entregas: {
    etiqueta: 'Detalle de entregas',
    singular: 'línea de entrega',
    pk: 'id_detalle',
    ruta: '/trazabilidad',
    prefijo: 'DET-',
    descripcion:
      'La tabla puente que hace posible la trazabilidad: une cada lote con la entrega, la organización receptora y el benefactor de origen.',
    campos: [
      { campo: 'id_detalle', tipo: 'texto', requerido: true, def: 'Identificador de la línea de entrega.' },
      { campo: 'id_entrega', tipo: 'texto', requerido: true, fk: 'Entregas', def: 'FK a Entregas.id_entrega.' },
      { campo: 'fecha_entrega', tipo: 'fecha', requerido: true, def: 'Fecha repetida para análisis temporal.' },
      { campo: 'id_lote', tipo: 'texto', requerido: true, fk: 'Lotes', def: 'FK a Lotes.id_lote.' },
      { campo: 'id_donante', tipo: 'texto', requerido: true, fk: 'Donantes', def: 'FK a Donantes.id_donante.' },
      { campo: 'id_producto', tipo: 'texto', requerido: true, fk: 'Productos', def: 'FK a Productos.id_producto.' },
      { campo: 'categoria', tipo: 'texto', def: 'Categoría del producto.' },
      { campo: 'id_organizacion', tipo: 'texto', requerido: true, fk: 'Organizaciones', def: 'FK a Organizaciones.id_organizacion.' },
      { campo: 'kg_entregados', tipo: 'numero', def: 'Peso trazado desde el lote.' },
      { campo: 'unidades_equivalentes', tipo: 'numero', def: 'Unidades equivalentes estimadas.' },
      { campo: 'raciones_estimadas', tipo: 'numero', def: 'Kg / 0,45, redondeado.' },
      { campo: 'valor_entregado_usd', tipo: 'numero', def: 'Kg por valor referencial.' },
      { campo: 'destino_uso', tipo: 'texto', def: 'Uso previsto del alimento.' },
    ],
  },

  Incidencias: {
    etiqueta: 'Incidencias',
    singular: 'incidencia',
    pk: 'id_incidencia',
    ruta: '/incidencias',
    prefijo: 'INC-',
    descripcion: 'Desviaciones de calidad, temperatura o peso, con la acción aplicada y su cierre. No rompe la cadena: la documenta.',
    campos: [
      { campo: 'id_incidencia', tipo: 'texto', requerido: true, def: 'Identificador de la incidencia.' },
      { campo: 'tipo_entidad', tipo: 'texto', def: 'Tabla a la que se vincula.' },
      { campo: 'id_entidad', tipo: 'texto', requerido: true, def: 'Identificador de la donación, lote o entrega.' },
      { campo: 'fecha_incidencia', tipo: 'fecha', def: 'Fecha del evento.' },
      { campo: 'tipo_incidencia', tipo: 'texto', def: 'Clasificación.' },
      { campo: 'severidad', tipo: 'texto', def: 'Baja, media o alta.' },
      { campo: 'accion_aplicada', tipo: 'texto', def: 'Respuesta registrada.' },
      { campo: 'estado_incidencia', tipo: 'texto', def: 'Seguimiento o cierre.' },
      { campo: 'fecha_cierre', tipo: 'fecha', def: 'Fecha de cierre cuando aplica.' },
      { campo: 'observaciones', tipo: 'texto', def: 'Descripción breve.' },
    ],
  },

  Catalogos: {
    etiqueta: 'Catálogos',
    singular: 'valor de catálogo',
    pk: null,
    ruta: '/diccionario',
    descripcion: 'Valores admitidos por campo y los supuestos declarados, como la equivalencia de una ración.',
    campos: [
      { campo: 'catalogo', tipo: 'texto', requerido: true, def: 'Campo al que aplica el catálogo.' },
      { campo: 'codigo_o_valor', tipo: 'texto', requerido: true, def: 'Valor admitido.' },
      { campo: 'descripcion', tipo: 'texto', def: 'Significado del valor.' },
    ],
  },

  Diccionario: {
    etiqueta: 'Diccionario de datos',
    singular: 'definición',
    pk: null,
    ruta: '/diccionario',
    descripcion: 'La definición oficial de cada campo. Se carga tal cual viene del libro y se publica sin editar.',
    campos: [
      { campo: 'tabla', tipo: 'texto', requerido: true, def: 'Tabla a la que pertenece el campo.' },
      { campo: 'campo', tipo: 'texto', requerido: true, def: 'Nombre del campo.' },
      { campo: 'tipo', tipo: 'texto', def: 'Tipo de dato.' },
      { campo: 'requerido', tipo: 'texto', def: 'Obligatoriedad declarada.' },
      { campo: 'definicion', tipo: 'texto', def: 'Definición en lenguaje natural.' },
    ],
  },
};

/** Hojas indispensables: las 8 que exige el backend (import_from_excel.py). */
export const HOJAS_OBLIGATORIAS = [
  'Donantes',
  'Productos',
  'Donaciones',
  'Lotes',
  'Organizaciones',
  'Entregas',
  'Detalle_entregas',
  'Incidencias',
];

/** Hojas que enriquecen el análisis pero cuya ausencia no bloquea la carga. */
export const HOJAS_OPCIONALES = ['Catalogos', 'Diccionario'];

/** Hojas que se ignoran al importar: son vistas precalculadas, no datos fuente. */
export const HOJAS_IGNORADAS = ['Resumen'];

/**
 * Equivalencia kg → ración. Declarada por la Fundación en la hoja Catalogos
 * ("unidad_racion = 0,45 kg"). Se define aquí como respaldo por si el libro
 * cargado no trae esa hoja; el valor real del libro siempre tiene prioridad.
 */
export const KG_POR_RACION = 0.45;

/**
 * Factor de CO₂ equivalente evitado por kilogramo de alimento rescatado.
 * Promedio de literatura sobre desperdicio alimentario mixto (≈2,5 kg CO₂e
 * por kg no desperdiciado). Es una estimación divulgativa, y así se declara
 * en el reporte: nunca se presenta como una medición.
 */
export const KG_CO2E_POR_KG = 2.5;

/** Versión de las reglas. Viaja en el sello de cada reporte emitido. */
export const VERSION_REGLAS = '1.0.0';

/** Índice campo → definición, para el tooltip de cabecera de cualquier tabla. */
export const DEFINICIONES = (() => {
  const mapa = new Map();
  for (const [tabla, meta] of Object.entries(TABLAS)) {
    for (const c of meta.campos) mapa.set(`${tabla}.${c.campo}`, c.def);
  }
  return mapa;
})();

/** Devuelve la tabla a la que pertenece un identificador por su prefijo. */
export function tablaPorId(id) {
  const s = String(id ?? '').trim().toUpperCase();
  for (const [nombre, meta] of Object.entries(TABLAS)) {
    if (meta.prefijo && s.startsWith(meta.prefijo)) return nombre;
  }
  return null;
}
