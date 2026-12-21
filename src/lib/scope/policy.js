/**
 * Motor de alcance.
 *
 * El mismo conjunto de datos produce tres verdades distintas según quién
 * pregunte. Un benefactor tiene derecho a saber a qué comedores llegaron sus
 * kilos, pero no a ver cuánto donó el mercado de al lado. Una organización
 * receptora tiene derecho a su historial de entregas, pero los valores en
 * dólares son información de gestión de la Fundación.
 *
 * Esta política se declara una sola vez y la respetan por igual las tablas de
 * la interfaz, los gráficos, el reporte en Excel, el PDF y el portal público.
 * La pantalla "Alcance por rol" la publica para que sea auditable.
 */

import { agregar, sumar, MEDIDAS_DETALLE } from '../metrics/aggregate.js';

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const enRango = (f, desde, hasta) =>
  f instanceof Date && !Number.isNaN(f.getTime()) && (!desde || f >= desde) && (!hasta || f <= hasta);

/** Definición de los tres roles y lo que cada uno puede ver. */
export const ROLES = {
  fundacion: {
    id: 'fundacion',
    label: 'Fundación',
    descripcion: 'Personal interno del Banco de Alimentos. Acceso completo a la operación.',
    icono: 'panel',
    sujeto: null,
    ve: {
      todosLosActores: true,
      valoresUsd: true,
      mermaEIncidencias: true,
      costosInternos: true,
      origenDeLoRecibido: true,
      destinoDeLoDonado: true,
      comparativasNominales: true,
    },
    oculta: [],
  },
  benefactor: {
    id: 'benefactor',
    label: 'Benefactor o aliado',
    descripcion: 'Organización que aporta alimentos. Ve el recorrido y el impacto de lo que ella donó.',
    icono: 'donacion',
    sujeto: 'Donantes',
    ve: {
      todosLosActores: false,
      valoresUsd: true,
      mermaEIncidencias: true,       // solo de sus propios lotes
      costosInternos: false,
      origenDeLoRecibido: false,
      destinoDeLoDonado: true,
      comparativasNominales: false,  // puede verse en agregado, nunca con nombres
    },
    oculta: [
      'Donaciones y lotes de otros benefactores',
      'Valores y mermas que no provienen de sus propias donaciones',
      'Nombres de otros benefactores en comparativas',
      'Costos operativos internos de la Fundación',
    ],
  },
  organizacion: {
    id: 'organizacion',
    label: 'Organización receptora',
    descripcion: 'Comedor, fundación o centro comunitario. Ve lo que recibió y su comprobante.',
    icono: 'organizacion',
    sujeto: 'Organizaciones',
    ve: {
      todosLosActores: false,
      valoresUsd: false,
      mermaEIncidencias: false,
      costosInternos: false,
      origenDeLoRecibido: 'configurable',
      destinoDeLoDonado: false,
      comparativasNominales: false,
    },
    oculta: [
      'Entregas dirigidas a otras organizaciones',
      'Valor en dólares de lo recibido',
      'Merma e incidencias del control de calidad',
      'Identidad del benefactor de origen, salvo que se active en las opciones',
    ],
  },
};

/** Campos que nunca salen de la Fundación, sea cual sea el rol. */
const CAMPOS_INTERNOS = new Set([
  'observaciones',
  'responsable_recepcion',
  'responsable_entrega',
  'cargo_receptor',
  'area_contacto',
  'email_ficticio',
]);

/** Campos adicionales que se ocultan a una organización receptora. */
const CAMPOS_SIN_VALOR = new Set([
  'valor_entregado_usd',
  'valor_recuperado_usd',
  'valor_referencial_usd_kg',
]);

/**
 * Decide si un campo puede mostrarse a un rol.
 * Se usa tanto en las tablas de la interfaz como al escribir el Excel.
 */
export function campoVisible(rol, campo, opciones = {}) {
  if (rol === 'fundacion') return true;
  if (CAMPOS_INTERNOS.has(campo)) return false;
  if (rol === 'organizacion') {
    if (CAMPOS_SIN_VALOR.has(campo)) return false;
    if (campo === 'id_donante' && !opciones.revelarOrigen) return false;
  }
  return true;
}

/**
 * Construye la vista acotada de un destinatario.
 *
 * Todo lo que el reporte puede contar sale de aquí; nada de lo que quede fuera
 * es accesible aguas abajo. Eso evita el fallo clásico de filtrar en la vista
 * pero exportar el conjunto completo.
 *
 * @param {object} store
 * @param {object} peticion
 * @param {'fundacion'|'benefactor'|'organizacion'} peticion.rol
 * @param {string} [peticion.id]        identificador del sujeto (no aplica a fundación)
 * @param {Date}   [peticion.desde]
 * @param {Date}   [peticion.hasta]
 * @param {boolean}[peticion.revelarOrigen]  permite a una receptora ver el benefactor
 */
export function construirVista(store, peticion) {
  const { rol, id = null, desde = null, hasta = null, revelarOrigen = false } = peticion;
  const politica = ROLES[rol];
  if (!politica) throw new Error(`Rol desconocido: ${rol}`);

  const sujeto = id
    ? (rol === 'benefactor' ? store.por.donante.get(id) : store.por.organizacion.get(id))
    : null;
  if (politica.sujeto && !sujeto) {
    throw new Error(`No existe ${politica.sujeto} con identificador "${id}".`);
  }

  /* ── 1. Acotar el detalle de entregas: es el grano más fino y del que
         cuelga todo lo demás. ─────────────────────────────────────────────── */
  let detalles = store.tablas.Detalle_entregas;
  if (rol === 'benefactor') detalles = store.idx.detallesPorDonante.get(id) ?? [];
  else if (rol === 'organizacion') detalles = store.idx.detallesPorOrganizacion.get(id) ?? [];
  const detallesPeriodo = detalles.filter((d) => enRango(d.fecha_entrega, desde, hasta));

  /* ── 2. Derivar hacia arriba y hacia abajo desde ese detalle ───────────── */
  const idsLotes = new Set(detallesPeriodo.map((d) => d.id_lote));
  const lotes = [...idsLotes].map((i) => store.por.lote.get(i)).filter(Boolean);

  const idsEntregas = new Set(detallesPeriodo.map((d) => d.id_entrega));
  const entregas = [...idsEntregas].map((i) => store.por.entrega.get(i)).filter(Boolean);

  const idsOrgs = new Set(detallesPeriodo.map((d) => d.id_organizacion));
  const organizaciones = [...idsOrgs].map((i) => store.por.organizacion.get(i)).filter(Boolean);

  const idsDonantes = new Set(detallesPeriodo.map((d) => d.id_donante));
  const donantes = [...idsDonantes].map((i) => store.por.donante.get(i)).filter(Boolean);

  /* ── 3. La contribución se mide por lo recibido en el período, que no es lo
         mismo que lo entregado en el período: un lote puede entrar en julio y
         salir en agosto. Se calculan por separado y el reporte lo declara. ── */
  let lotesRecibidos = [];
  let donaciones = [];
  if (rol === 'benefactor') {
    lotesRecibidos = (store.idx.lotesPorDonante.get(id) ?? []).filter((l) =>
      enRango(l.fecha_recepcion, desde, hasta));
    donaciones = (store.idx.donacionesPorDonante.get(id) ?? []).filter((d) =>
      enRango(d.fecha_recepcion, desde, hasta));
  } else if (rol === 'fundacion') {
    lotesRecibidos = store.tablas.Lotes.filter((l) => enRango(l.fecha_recepcion, desde, hasta));
    donaciones = store.tablas.Donaciones.filter((d) => enRango(d.fecha_recepcion, desde, hasta));
  }

  /* ── 4. Incidencias visibles: solo las que tocan algo que el destinatario
         ya podía ver, y solo si su rol tiene derecho a verlas. ────────────── */
  let incidencias = [];
  if (politica.ve.mermaEIncidencias) {
    const tocados = new Set([
      ...lotes.map((l) => l.id_lote),
      ...lotesRecibidos.map((l) => l.id_lote),
      ...donaciones.map((d) => d.id_donacion),
      ...entregas.map((e) => e.id_entrega),
    ]);
    incidencias = [...tocados].flatMap((i) => store.idx.incidenciasPorEntidad.get(i) ?? []);
  }

  /* ── 5. Totales de la vista ────────────────────────────────────────────── */
  const kgEntregados = sumar(detallesPeriodo, 'kg_entregados');
  const kgRecibidos = sumar(lotesRecibidos, 'kg_recibidos');
  const kgAceptados = sumar(lotesRecibidos, 'kg_aceptados');
  const kgDescartados = sumar(lotesRecibidos, 'kg_descartados');

  const personas = rol === 'organizacion'
    ? sumar(entregas, 'personas_alcanzadas_estimadas')
    : organizaciones.reduce((s, o) => s + n(o.beneficiarios_estimados), 0);

  const totales = {
    kgRecibidos,
    kgAceptados,
    kgDescartados,
    kgSaldo: sumar(lotesRecibidos, 'kg_saldo'),
    kgEntregados,
    valorRecuperado: sumar(lotesRecibidos, 'valor_recuperado_usd'),
    valorEntregado: sumar(detallesPeriodo, 'valor_entregado_usd'),
    raciones: sumar(detallesPeriodo, 'raciones_estimadas'),
    personas,
    co2Evitado: kgEntregados * store.kgCo2ePorKg,
    merma: kgRecibidos > 0 ? kgDescartados / kgRecibidos : null,
    aprovechamiento: kgAceptados > 0 ? sumar(lotesRecibidos, 'kg_distribuidos') / kgAceptados : null,
    nDonaciones: donaciones.length,
    nLotes: lotes.length,
    nLotesRecibidos: lotesRecibidos.length,
    nLineas: detallesPeriodo.length,
    nEntregas: entregas.length,
    nOrganizaciones: organizaciones.length,
    nBenefactores: donantes.length,
    nIncidencias: incidencias.length,
  };

  /* ── 6. Desgloses que el reporte usa tal cual ──────────────────────────── */
  const porProducto = agregar(detallesPeriodo, {
    clave: (d) => d.id_producto,
    etiqueta: (d) => store.por.producto.get(d.id_producto)?.producto ?? d.id_producto,
    sumas: MEDIDAS_DETALLE,
  }).sort((a, b) => b.kgEntregados - a.kgEntregados);

  const porCategoria = agregar(detallesPeriodo, {
    clave: (d) => d.categoria,
    sumas: MEDIDAS_DETALLE,
  }).sort((a, b) => b.kgEntregados - a.kgEntregados);

  const porOrganizacion = agregar(detallesPeriodo, {
    clave: (d) => d.id_organizacion,
    etiqueta: (d) => store.por.organizacion.get(d.id_organizacion)?.nombre_organizacion ?? d.id_organizacion,
    sumas: MEDIDAS_DETALLE,
    unicos: { entregas: 'id_entrega', lotes: 'id_lote' },
  }).sort((a, b) => b.kgEntregados - a.kgEntregados);

  const porCanton = agregar(detallesPeriodo, {
    clave: (d) => store.por.organizacion.get(d.id_organizacion)?.canton ?? null,
    sumas: MEDIDAS_DETALLE,
    unicos: { organizaciones: 'id_organizacion' },
  }).sort((a, b) => b.kgEntregados - a.kgEntregados);

  // El desglose por benefactor solo tiene sentido —y solo es admisible— para
  // la Fundación y para una receptora con revelación de origen activada.
  const puedeVerOrigen = rol === 'fundacion' || (rol === 'organizacion' && revelarOrigen);
  const porBenefactor = puedeVerOrigen
    ? agregar(detallesPeriodo, {
        clave: (d) => d.id_donante,
        etiqueta: (d) => store.por.donante.get(d.id_donante)?.nombre_organizacion ?? d.id_donante,
        sumas: MEDIDAS_DETALLE,
      }).sort((a, b) => b.kgEntregados - a.kgEntregados)
    : [];

  return {
    rol,
    politica,
    sujeto,
    periodo: { desde, hasta },
    opciones: { revelarOrigen },
    // Conjuntos visibles
    detalles: detallesPeriodo,
    lotes,
    lotesRecibidos,
    donaciones,
    entregas,
    organizaciones,
    donantes,
    incidencias,
    // Cifras y desgloses
    totales,
    desgloses: { porProducto, porCategoria, porOrganizacion, porCanton, porBenefactor },
    // Declaración de lo que se dejó fuera: viaja con el reporte
    excluido: politica.oculta,
    campoVisible: (campo) => campoVisible(rol, campo, { revelarOrigen }),
  };
}

/** Matriz completa de visibilidad, para publicarla en la pantalla de alcance. */
export const MATRIZ_ALCANCE = [
  { capacidad: 'Sus propios kilos, valor y raciones', fundacion: true, benefactor: true, organizacion: true },
  { capacidad: 'Cadena de trazabilidad de lo suyo', fundacion: true, benefactor: true, organizacion: true },
  { capacidad: 'Comprobantes y actas asociados', fundacion: true, benefactor: true, organizacion: true },
  { capacidad: 'A qué organizaciones llegó lo que donó', fundacion: true, benefactor: true, organizacion: false },
  { capacidad: 'Quién donó lo que recibió', fundacion: true, benefactor: false, organizacion: 'opcional' },
  { capacidad: 'Merma e incidencias de sus lotes', fundacion: true, benefactor: true, organizacion: false },
  { capacidad: 'Valor en dólares', fundacion: true, benefactor: true, organizacion: false },
  { capacidad: 'Datos de otros benefactores', fundacion: true, benefactor: false, organizacion: false },
  { capacidad: 'Entregas a otras organizaciones', fundacion: true, benefactor: false, organizacion: false },
  { capacidad: 'Comparativas con nombres de terceros', fundacion: true, benefactor: false, organizacion: false },
  { capacidad: 'Responsables y observaciones internas', fundacion: true, benefactor: false, organizacion: false },
  { capacidad: 'Bitácora de cargas y emisiones', fundacion: true, benefactor: false, organizacion: false },
];
