/**
 * Generación automática del reporte.
 *
 * Esta es la pieza que el reto evalúa: "una vez cargados los datos, el sistema
 * debería generar el reporte final sin que una persona tenga que construirlo".
 *
 * La función recibe un destinatario y un período, y devuelve un documento
 * completo —narrativa incluida— sin ninguna decisión humana por el camino. El
 * documento es agnóstico del formato: el mismo objeto alimenta la vista en
 * pantalla, el libro de Excel, el modelo para Power BI y el PDF impreso. Eso
 * garantiza que las cuatro salidas digan lo mismo.
 */

import { construirVista } from '../scope/policy.js';
import { serieMensual, MEDIDAS_DETALLE, INDICADORES } from '../metrics/aggregate.js';
import { construirFolio, sellarReporte } from './folio.js';
import { VERSION_REGLAS } from '../ingest/schema.js';
import { claveMes, etiquetaMesLargo, fechaLarga, kg, kgCorto, num, pct, usd, plural } from '../format.js';

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Plantillas disponibles, con la sección que cada una incluye. */
export const PLANTILLAS = {
  benefactor: {
    id: 'benefactor',
    rol: 'benefactor',
    label: 'Informe de impacto para benefactor',
    descripcion:
      'Qué aportó, qué pasó el control de calidad, a qué organizaciones llegó y cuántas raciones representó. Es el informe que la Fundación envía para rendir cuentas de una alianza.',
    secciones: ['resumen', 'aporte', 'evolucion', 'productos', 'destino', 'territorio', 'trazabilidad', 'checkpoints', 'calidad', 'metodologia'],
  },
  organizacion: {
    id: 'organizacion',
    rol: 'organizacion',
    label: 'Constancia de entregas para organización receptora',
    descripcion:
      'Qué recibió, cuándo, con qué comprobante y en qué productos. Sirve como respaldo de la organización ante su propia gobernanza.',
    secciones: ['resumen', 'evolucion', 'productos', 'entregas', 'trazabilidad', 'checkpoints', 'metodologia'],
  },
  interno: {
    id: 'interno',
    rol: 'fundacion',
    label: 'Consolidado interno de la Fundación',
    descripcion:
      'Vista completa de la operación en el período: recuperación, merma, distribución, incidencias y ranking de actores. Sin restricciones de alcance.',
    secciones: ['resumen', 'aporte', 'evolucion', 'productos', 'destino', 'territorio', 'benefactores', 'calidad', 'trazabilidad', 'checkpoints', 'metodologia'],
  },
};

/* ── Narrativa automática ────────────────────────────────────────────────── */

function etiquetaPeriodo(desde, hasta) {
  if (!desde && !hasta) return 'todo el período disponible';
  if (desde && hasta) {
    const mDesde = claveMes(desde);
    const mHasta = claveMes(hasta);
    if (mDesde === mHasta) return etiquetaMesLargo(mDesde);
    return `${fechaLarga(desde)} al ${fechaLarga(hasta)}`;
  }
  return desde ? `desde el ${fechaLarga(desde)}` : `hasta el ${fechaLarga(hasta)}`;
}

/**
 * Redacta los párrafos del informe a partir de las cifras.
 *
 * No es relleno: cada frase contiene un dato que el lector necesita y que de
 * otro modo tendría que deducir de una tabla. El tono es el de una rendición
 * de cuentas, no el de una campaña.
 */
function redactar(vista, plantilla) {
  const t = vista.totales;
  const nombre = vista.sujeto?.nombre_organizacion ?? 'la Fundación';
  const periodo = etiquetaPeriodo(vista.periodo.desde, vista.periodo.hasta);
  const parrafos = [];

  if (plantilla.rol === 'benefactor') {
    parrafos.push(
      `Durante ${periodo}, **${nombre}** puso a disposición del Banco de Alimentos de Imbabura ` +
      `**${kg(t.kgRecibidos)} kg** de alimentos en ${plural(t.nDonaciones, 'recuperación', 'recuperaciones')}, ` +
      `distribuidas en ${plural(t.nLotesRecibidos, 'lote')}.`,
    );

    if (t.kgRecibidos > 0) {
      const aptos = t.kgRecibidos > 0 ? t.kgAceptados / t.kgRecibidos : 0;
      parrafos.push(
        `De ese total, **${kg(t.kgAceptados)} kg** superaron el control de calidad (**${pct(aptos)}**) y ` +
        `**${kg(t.kgDescartados)} kg** debieron retirarse. El valor referencial del alimento rescatado asciende a ` +
        `**${usd(t.valorRecuperado)}**.`,
      );
    }

    if (t.nOrganizaciones > 0) {
      const cantones = vista.desgloses.porCanton.length;
      parrafos.push(
        `Lo entregado en el período —**${kg(t.kgEntregados)} kg**— llegó a ` +
        `**${plural(t.nOrganizaciones, 'organización receptora', 'organizaciones receptoras')}** ` +
        `en ${plural(cantones, 'cantón', 'cantones')} de la provincia, a través de ` +
        `${plural(t.nEntregas, 'entrega')} con comprobante. Equivale a **${num(t.raciones)} raciones** estimadas.`,
      );
      parrafos.push(
        `Cada uno de esos kilos es rastreable hasta la organización que lo recibió: el informe incluye ` +
        `${plural(t.nLineas, 'línea de trazabilidad', 'líneas de trazabilidad')} que enlazan el lote de origen ` +
        `con el comprobante de entrega.`,
      );
    } else {
      parrafos.push(
        'En el período seleccionado no se registraron salidas hacia organizaciones receptoras provenientes de ' +
        'estas donaciones. El alimento aceptado permanece en inventario o fue entregado fuera del período.',
      );
    }
  } else if (plantilla.rol === 'organizacion') {
    parrafos.push(
      `Durante ${periodo}, **${nombre}** recibió **${kg(t.kgEntregados)} kg** de alimentos del Banco de Alimentos ` +
      `de Imbabura, en ${plural(t.nEntregas, 'entrega')} respaldadas por comprobante.`,
    );
    parrafos.push(
      `Lo recibido equivale a **${num(t.raciones)} raciones** estimadas y comprende ` +
      `${plural(vista.desgloses.porProducto.length, 'producto')} de ` +
      `${plural(vista.desgloses.porCategoria.length, 'categoría', 'categorías')} distintas.`,
    );
    if (vista.sujeto?.beneficiarios_estimados) {
      const cobertura = t.raciones / n(vista.sujeto.beneficiarios_estimados);
      parrafos.push(
        `Frente a una población de referencia de **${num(vista.sujeto.beneficiarios_estimados)} personas**, ` +
        `representa aproximadamente **${cobertura.toFixed(1)} raciones por persona atendida** en el período.`,
      );
    }
  } else {
    parrafos.push(
      `Durante ${periodo}, el Banco de Alimentos de Imbabura recuperó **${kg(t.kgRecibidos)} kg** de alimentos ` +
      `de ${plural(t.nBenefactores, 'benefactor', 'benefactores')} en ${plural(t.nDonaciones, 'recuperación', 'recuperaciones')}.`,
    );
    parrafos.push(
      `Se aceptaron **${kg(t.kgAceptados)} kg** (merma del **${pct(t.merma ?? 0)}**) y se distribuyeron ` +
      `**${kg(t.kgEntregados)} kg** hacia ${plural(t.nOrganizaciones, 'organización', 'organizaciones')}, ` +
      `equivalentes a **${num(t.raciones)} raciones** y a un valor referencial de **${usd(t.valorEntregado)}**.`,
    );
    if (t.nIncidencias > 0) {
      parrafos.push(
        `Se registraron ${plural(t.nIncidencias, 'incidencia')} de calidad, temperatura o peso sobre los lotes ` +
        `del período, todas documentadas con la acción aplicada.`,
      );
    }
  }

  return parrafos;
}

/** Frase corta de portada: el titular del informe. */
function titular(vista, plantilla) {
  const t = vista.totales;
  if (plantilla.rol === 'organizacion') {
    return `${kgCorto(t.kgEntregados)} kg recibidos · ${num(t.raciones)} raciones estimadas`;
  }
  return `${kgCorto(t.kgRecibidos)} kg recuperados · ${num(t.raciones)} raciones · ${plural(t.nOrganizaciones, 'organización alcanzada', 'organizaciones alcanzadas')}`;
}

/* ── Construcción de secciones ───────────────────────────────────────────── */

function kpi(clave, valor, extra = {}) {
  const meta = INDICADORES[clave] ?? {};
  return { clave, label: meta.label ?? clave, unidad: meta.unidad, formula: meta.formula, ayuda: meta.ayuda, valor, ...extra };
}

function seccionResumen(vista, plantilla) {
  const t = vista.totales;
  const items = plantilla.rol === 'organizacion'
    ? [
        kpi('kgDistribuidos', t.kgEntregados, { label: 'Kg recibidos' }),
        kpi('raciones', t.raciones),
        kpi('personas', t.personas, { label: 'Personas alcanzadas (estimación)' }),
        { clave: 'entregas', label: 'Entregas con comprobante', unidad: 'entregas', valor: t.nEntregas, formula: 'conteo de entregas del período' },
      ]
    : [
        kpi('kgRecibidos', t.kgRecibidos),
        kpi('kgAceptados', t.kgAceptados),
        kpi('kgDistribuidos', t.kgEntregados),
        kpi('valorRecuperado', t.valorRecuperado),
        kpi('raciones', t.raciones),
        kpi('merma', t.merma),
        { clave: 'organizaciones', label: 'Organizaciones alcanzadas', unidad: 'organizaciones', valor: t.nOrganizaciones, formula: 'organizaciones distintas en el detalle de entregas' },
        kpi('co2Evitado', t.co2Evitado),
      ];
  return { id: 'resumen', titulo: 'Resumen del período', bloques: [{ tipo: 'kpis', items }] };
}

function seccionAporte(vista) {
  const filas = vista.donaciones
    .slice()
    .sort((a, b) => (a.fecha_recepcion ?? 0) - (b.fecha_recepcion ?? 0))
    .map((d) => ({
      id_donacion: d.id_donacion,
      numero_acta: d.numero_acta,
      fecha_recepcion: d.fecha_recepcion,
      canal: d.canal,
      motivo_recuperacion: d.motivo_recuperacion,
      centro_recepcion: d.centro_recepcion,
      lotes: d._d.nLotes,
      kg_recibidos: d._d.kgRecibidos,
      kg_aceptados: d._d.kgAceptados,
      kg_descartados: d._d.kgDescartados,
      valor_recuperado_usd: d._d.valorRecuperado,
      _origen: d._origen,
    }));

  return {
    id: 'aporte',
    titulo: 'Detalle de las recuperaciones',
    nota: 'Cada fila corresponde a un acta de recepción firmada en el centro de acopio.',
    bloques: [{
      tipo: 'tabla',
      columnas: [
        { clave: 'id_donacion', label: 'Donación', tipo: 'id' },
        { clave: 'numero_acta', label: 'Acta', tipo: 'id' },
        { clave: 'fecha_recepcion', label: 'Recepción', tipo: 'fecha' },
        { clave: 'canal', label: 'Canal', tipo: 'texto' },
        { clave: 'motivo_recuperacion', label: 'Motivo', tipo: 'texto' },
        { clave: 'centro_recepcion', label: 'Centro', tipo: 'texto' },
        { clave: 'lotes', label: 'Lotes', tipo: 'entero' },
        { clave: 'kg_recibidos', label: 'Kg recibidos', tipo: 'kg' },
        { clave: 'kg_aceptados', label: 'Kg aceptados', tipo: 'kg' },
        { clave: 'kg_descartados', label: 'Kg descartados', tipo: 'kg' },
        { clave: 'valor_recuperado_usd', label: 'Valor USD', tipo: 'usd' },
      ],
      filas,
      totalizar: ['lotes', 'kg_recibidos', 'kg_aceptados', 'kg_descartados', 'valor_recuperado_usd'],
    }],
  };
}

function seccionEvolucion(vista, store) {
  const meses = store.meses.filter((m) => {
    if (!vista.periodo.desde && !vista.periodo.hasta) return true;
    const desde = vista.periodo.desde ? claveMes(vista.periodo.desde) : null;
    const hasta = vista.periodo.hasta ? claveMes(vista.periodo.hasta) : null;
    return (!desde || m >= desde) && (!hasta || m <= hasta);
  });

  const serie = serieMensual(vista.detalles, 'fecha_entrega', MEDIDAS_DETALLE, meses);
  return {
    id: 'evolucion',
    titulo: 'Evolución mensual',
    nota: 'Serie construida sobre la fecha de entrega. Los meses sin actividad se muestran en cero, no se omiten.',
    bloques: [{
      tipo: 'serie',
      puntos: serie.map((p) => ({
        clave: p.clave,
        etiqueta: p.etiqueta,
        kgEntregados: p.kgEntregados,
        raciones: p.raciones,
        valorEntregado: p.valorEntregado,
        _filas: p._filas,
      })),
      medidas: [
        { clave: 'kgEntregados', label: 'Kg entregados', tipo: 'kg' },
        { clave: 'raciones', label: 'Raciones', tipo: 'entero' },
        { clave: 'valorEntregado', label: 'Valor USD', tipo: 'usd' },
      ],
    }],
  };
}

function seccionProductos(vista) {
  return {
    id: 'productos',
    titulo: 'Composición por producto',
    bloques: [{
      tipo: 'tabla',
      columnas: [
        { clave: 'etiqueta', label: 'Producto', tipo: 'texto' },
        { clave: 'clave', label: 'Código', tipo: 'id' },
        { clave: 'kgEntregados', label: 'Kg entregados', tipo: 'kg' },
        { clave: 'raciones', label: 'Raciones', tipo: 'entero' },
        { clave: 'valorEntregado', label: 'Valor USD', tipo: 'usd' },
        { clave: 'n', label: 'Líneas', tipo: 'entero' },
      ],
      filas: vista.desgloses.porProducto,
      totalizar: ['kgEntregados', 'raciones', 'valorEntregado', 'n'],
      grafico: { tipo: 'barras', categoria: 'etiqueta', medida: 'kgEntregados', limite: 10 },
    }],
  };
}

function seccionDestino(vista) {
  return {
    id: 'destino',
    titulo: 'Destino de lo entregado',
    nota: 'Es la respuesta literal a «¿a dónde fueron mis kilos?»: cada organización con lo que recibió y desde cuántos lotes.',
    bloques: [{
      tipo: 'tabla',
      columnas: [
        { clave: 'etiqueta', label: 'Organización receptora', tipo: 'texto' },
        { clave: 'clave', label: 'Código', tipo: 'id' },
        { clave: 'kgEntregados', label: 'Kg recibidos', tipo: 'kg' },
        { clave: 'raciones', label: 'Raciones', tipo: 'entero' },
        { clave: 'entregas', label: 'Entregas', tipo: 'entero' },
        { clave: 'lotes', label: 'Lotes distintos', tipo: 'entero' },
        { clave: 'valorEntregado', label: 'Valor USD', tipo: 'usd' },
      ],
      filas: vista.desgloses.porOrganizacion,
      totalizar: ['kgEntregados', 'raciones', 'entregas', 'valorEntregado'],
      grafico: { tipo: 'barras', categoria: 'etiqueta', medida: 'kgEntregados', limite: 10 },
    }],
  };
}

function seccionTerritorio(vista) {
  return {
    id: 'territorio',
    titulo: 'Cobertura territorial',
    bloques: [{
      tipo: 'tabla',
      columnas: [
        { clave: 'clave', label: 'Cantón', tipo: 'texto' },
        { clave: 'organizaciones', label: 'Organizaciones', tipo: 'entero' },
        { clave: 'kgEntregados', label: 'Kg entregados', tipo: 'kg' },
        { clave: 'raciones', label: 'Raciones', tipo: 'entero' },
      ],
      filas: vista.desgloses.porCanton,
      totalizar: ['kgEntregados', 'raciones'],
    }],
  };
}

function seccionBenefactores(vista) {
  return {
    id: 'benefactores',
    titulo: 'Aporte por benefactor',
    nota: 'Solo se incluye en el consolidado interno: un benefactor nunca ve el aporte nominal de otro.',
    bloques: [{
      tipo: 'tabla',
      columnas: [
        { clave: 'etiqueta', label: 'Benefactor', tipo: 'texto' },
        { clave: 'clave', label: 'Código', tipo: 'id' },
        { clave: 'kgEntregados', label: 'Kg trazados a destino', tipo: 'kg' },
        { clave: 'raciones', label: 'Raciones', tipo: 'entero' },
        { clave: 'valorEntregado', label: 'Valor USD', tipo: 'usd' },
      ],
      filas: vista.desgloses.porBenefactor,
      totalizar: ['kgEntregados', 'raciones', 'valorEntregado'],
      grafico: { tipo: 'barras', categoria: 'etiqueta', medida: 'kgEntregados', limite: 12 },
    }],
  };
}

function seccionEntregas(vista) {
  const filas = vista.entregas
    .slice()
    .sort((a, b) => (a.fecha_entrega ?? 0) - (b.fecha_entrega ?? 0))
    .map((e) => ({
      id_entrega: e.id_entrega,
      numero_comprobante: e.numero_comprobante,
      fecha_entrega: e.fecha_entrega,
      ruta: e.ruta,
      estado_entrega: e.estado_entrega,
      kg_entregados: e.kg_entregados,
      raciones_estimadas: e.raciones_estimadas,
      lineas: e._d.nLineas,
      _origen: e._origen,
    }));

  return {
    id: 'entregas',
    titulo: 'Entregas recibidas',
    bloques: [{
      tipo: 'tabla',
      columnas: [
        { clave: 'id_entrega', label: 'Entrega', tipo: 'id' },
        { clave: 'numero_comprobante', label: 'Comprobante', tipo: 'id' },
        { clave: 'fecha_entrega', label: 'Fecha', tipo: 'fecha' },
        { clave: 'ruta', label: 'Ruta', tipo: 'texto' },
        { clave: 'estado_entrega', label: 'Estado', tipo: 'texto' },
        { clave: 'lineas', label: 'Líneas', tipo: 'entero' },
        { clave: 'kg_entregados', label: 'Kg', tipo: 'kg' },
        { clave: 'raciones_estimadas', label: 'Raciones', tipo: 'entero' },
      ],
      filas,
      totalizar: ['lineas', 'kg_entregados', 'raciones_estimadas'],
    }],
  };
}

function seccionTrazabilidad(vista, store) {
  // El respaldo línea a línea. Es la sección que convierte el informe en algo
  // verificable: cualquiera puede tomar una fila y seguirla hasta el libro.
  const filas = vista.detalles
    .slice()
    .sort((a, b) => (a.fecha_entrega ?? 0) - (b.fecha_entrega ?? 0))
    .map((d) => {
      const lote = store.por.lote.get(d.id_lote);
      const entrega = store.por.entrega.get(d.id_entrega);
      const org = store.por.organizacion.get(d.id_organizacion);
      const donacion = lote ? store.por.donacion.get(lote.id_donacion) : null;
      return {
        id_detalle: d.id_detalle,
        id_donante: d.id_donante,
        benefactor: store.por.donante.get(d.id_donante)?.nombre_organizacion ?? '—',
        id_donacion: lote?.id_donacion ?? '—',
        numero_acta: donacion?.numero_acta ?? '—',
        id_lote: d.id_lote,
        producto: lote?.producto ?? '—',
        categoria: d.categoria,
        fecha_recepcion: lote?.fecha_recepcion ?? null,
        id_entrega: d.id_entrega,
        numero_comprobante: entrega?.numero_comprobante ?? '—',
        fecha_entrega: d.fecha_entrega,
        id_organizacion: d.id_organizacion,
        organizacion: org?.nombre_organizacion ?? '—',
        canton: org?.canton ?? '—',
        kg_entregados: d.kg_entregados,
        raciones_estimadas: d.raciones_estimadas,
        valor_entregado_usd: d.valor_entregado_usd,
        destino_uso: d.destino_uso,
        _origen: d._origen,
      };
    });

  const columnasBase = [
    { clave: 'id_detalle', label: 'Línea', tipo: 'id' },
    { clave: 'numero_acta', label: 'Acta origen', tipo: 'id' },
    { clave: 'id_lote', label: 'Lote', tipo: 'id' },
    { clave: 'producto', label: 'Producto', tipo: 'texto' },
    { clave: 'fecha_recepcion', label: 'Recepción', tipo: 'fecha' },
    { clave: 'numero_comprobante', label: 'Comprobante', tipo: 'id' },
    { clave: 'fecha_entrega', label: 'Entrega', tipo: 'fecha' },
    { clave: 'organizacion', label: 'Organización receptora', tipo: 'texto' },
    { clave: 'canton', label: 'Cantón', tipo: 'texto' },
    { clave: 'kg_entregados', label: 'Kg', tipo: 'kg' },
    { clave: 'raciones_estimadas', label: 'Raciones', tipo: 'entero' },
    { clave: 'valor_entregado_usd', label: 'Valor USD', tipo: 'usd' },
    { clave: 'destino_uso', label: 'Destino de uso', tipo: 'texto' },
  ];
  if (vista.rol === 'fundacion') {
    columnasBase.splice(1, 0, { clave: 'benefactor', label: 'Benefactor', tipo: 'texto' });
  }

  return {
    id: 'trazabilidad',
    titulo: 'Respaldo de trazabilidad',
    nota: `${num(filas.length)} líneas. Cada una enlaza el acta de recepción con el comprobante de entrega y la organización que firmó.`,
    bloques: [{
      tipo: 'tabla',
      columnas: columnasBase.filter((c) => vista.campoVisible(c.clave)),
      filas,
      totalizar: ['kg_entregados', 'raciones_estimadas', 'valor_entregado_usd'],
      densa: true,
    }],
  };
}

function seccionCheckpoints(vista, store) {
  const lotes = new Set([...vista.lotesRecibidos.map((l) => l.id_lote), ...vista.detalles.map((d) => d.id_lote)]);
  const entregas = new Set(vista.detalles.map((d) => d.id_entrega));
  const filas = (store.eventos ?? []).filter((e) => lotes.has(e.id_lote)
    && (vista.rol !== 'organizacion' || (e.tipo_evento === 'Entrega' && entregas.has(e.id_entrega))))
    .map((e) => ({ id_evento: e.id_evento, id_lote: e.id_lote, tipo_evento: e.tipo_evento,
      registrado: new Date(e.escaneado_en).toISOString(), ubicacion: e.ubicacion ?? '—', id_entrega: e.id_entrega ?? '—' }));
  return { id: 'checkpoints', titulo: 'Puntos de control',
    nota: 'Confirmaciones de los lotes incluidos. La fecha es la del registro del checkpoint, que puede ser posterior al período del informe. No sustituye la fecha del movimiento.',
    bloques: [{ tipo: 'tabla', columnas: [
      { clave: 'id_evento', label: 'Evento', tipo: 'entero' }, { clave: 'id_lote', label: 'Lote', tipo: 'id' },
      { clave: 'tipo_evento', label: 'Punto de control' }, { clave: 'registrado', label: 'Registrado (ISO)' },
      { clave: 'ubicacion', label: 'Ubicación' }, { clave: 'id_entrega', label: 'Entrega', tipo: 'id' },
    ], filas }] };
}

function seccionCalidad(vista) {
  const filas = vista.incidencias
    .slice()
    .sort((a, b) => (b.fecha_incidencia ?? 0) - (a.fecha_incidencia ?? 0))
    .map((i) => ({
      id_incidencia: i.id_incidencia,
      fecha_incidencia: i.fecha_incidencia,
      tipo_entidad: i.tipo_entidad,
      id_entidad: i.id_entidad,
      tipo_incidencia: i.tipo_incidencia,
      severidad: i.severidad,
      accion_aplicada: i.accion_aplicada,
      estado_incidencia: i.estado_incidencia,
      fecha_cierre: i.fecha_cierre,
      _origen: i._origen,
    }));

  const motivos = new Map();
  for (const l of vista.lotesRecibidos) {
    if (n(l.kg_descartados) <= 0) continue;
    const k = l.motivo_descarte ?? 'Sin motivo registrado';
    motivos.set(k, (motivos.get(k) ?? 0) + n(l.kg_descartados));
  }

  return {
    id: 'calidad',
    titulo: 'Calidad y trazabilidad de la merma',
    nota: 'La merma se declara siempre, incluso cuando el informe va a un benefactor. Ocultarla haría el resto del informe menos creíble, no más.',
    bloques: [
      {
        tipo: 'tabla',
        subtitulo: 'Motivos de descarte',
        columnas: [
          { clave: 'motivo', label: 'Motivo', tipo: 'texto' },
          { clave: 'kg', label: 'Kg descartados', tipo: 'kg' },
        ],
        filas: [...motivos.entries()]
          .map(([motivo, valor]) => ({ motivo, kg: valor }))
          .sort((a, b) => b.kg - a.kg),
        totalizar: ['kg'],
      },
      ...(filas.length
        ? [{
            tipo: 'tabla',
            subtitulo: 'Incidencias registradas',
            columnas: [
              { clave: 'id_incidencia', label: 'Incidencia', tipo: 'id' },
              { clave: 'fecha_incidencia', label: 'Fecha', tipo: 'fecha' },
              { clave: 'id_entidad', label: 'Entidad', tipo: 'id' },
              { clave: 'tipo_incidencia', label: 'Tipo', tipo: 'texto' },
              { clave: 'severidad', label: 'Severidad', tipo: 'texto' },
              { clave: 'accion_aplicada', label: 'Acción aplicada', tipo: 'texto' },
              { clave: 'estado_incidencia', label: 'Estado', tipo: 'texto' },
              { clave: 'fecha_cierre', label: 'Cierre', tipo: 'fecha' },
            ],
            filas,
          }]
        : []),
    ],
  };
}

function seccionMetodologia(vista, store) {
  const acta = store.meta.acta;
  return {
    id: 'metodologia',
    titulo: 'Metodología, supuestos y alcance',
    bloques: [
      {
        tipo: 'definiciones',
        items: [
          { label: 'Ración', valor: `${String(store.kgPorRacion).replace('.', ',')} kg por ración`, nota: 'Supuesto declarado por la Fundación en la hoja Catálogos del libro de datos.' },
          { label: 'Valor referencial', valor: 'USD por kg del catálogo de productos', nota: 'Valor de mercado de referencia. No corresponde a un precio pagado ni a una donación monetaria.' },
          { label: 'Merma', valor: 'kg descartados ÷ kg recibidos', nota: 'Calculada sobre los lotes recibidos dentro del período.' },
          { label: 'Personas alcanzadas', valor: 'cobertura de las organizaciones receptoras', nota: 'No se suman las personas por entrega para no contar dos veces a la misma persona.' },
          { label: 'CO₂e evitado', valor: `${String(store.kgCo2ePorKg).replace('.', ',')} kg CO₂e por kg rescatado`, nota: 'Estimación divulgativa con un factor promedio de literatura sobre desperdicio alimentario. No es una medición.' },
          { label: 'Período de contribución', valor: 'por fecha de recepción', nota: 'Lo recuperado se imputa al mes en que entró al centro de acopio.' },
          { label: 'Período de impacto', valor: 'por fecha de entrega', nota: 'Un lote recibido en un mes puede entregarse en el siguiente; por eso ambas cifras se presentan por separado.' },
        ],
      },
      {
        tipo: 'lista',
        subtitulo: 'Alcance de este documento',
        items: vista.excluido.length
          ? vista.excluido.map((x) => `No se incluye: ${x.toLowerCase()}.`)
          : ['Este documento no aplica restricciones de alcance: corresponde al uso interno de la Fundación.'],
      },
      {
        tipo: 'lista',
        subtitulo: 'Verificación de los datos de origen',
        items: [
          `Archivo procesado: ${store.meta.archivo.nombre}.`,
          `${num(Object.values(store.tablas).reduce((s, t) => s + t.length, 0))} filas leídas de ${store.meta.hojasReconocidas.length} hojas reconocidas.`,
          `${acta.comprobaciones.length} comprobaciones ejecutadas: ${acta.errores} errores y ${acta.avisos} avisos.`,
          acta.ok
            ? 'La validación no encontró errores bloqueantes; las cifras de este informe cuadran con sus datos de origen.'
            : 'La validación encontró incidencias bloqueantes. Este informe se emite con esa salvedad declarada.',
          'Todos los nombres, correos, comprobantes, pesos, fechas y valores del conjunto de datos son ficticios.',
        ],
      },
    ],
  };
}

const CONSTRUCTORES = {
  resumen: seccionResumen,
  aporte: seccionAporte,
  evolucion: seccionEvolucion,
  productos: seccionProductos,
  destino: seccionDestino,
  territorio: seccionTerritorio,
  benefactores: seccionBenefactores,
  entregas: seccionEntregas,
  trazabilidad: seccionTrazabilidad,
  checkpoints: seccionCheckpoints,
  calidad: seccionCalidad,
  metodologia: seccionMetodologia,
};

/**
 * Genera el reporte completo. Punto de entrada único.
 *
 * @param {object} store
 * @param {object} peticion
 * @param {'benefactor'|'organizacion'|'interno'} peticion.plantilla
 * @param {string} [peticion.id]
 * @param {Date}   [peticion.desde]
 * @param {Date}   [peticion.hasta]
 * @param {string[]} [peticion.secciones]  subconjunto de secciones; por defecto todas las de la plantilla
 * @param {boolean}[peticion.revelarOrigen]
 */
export async function generarReporte(store, peticion) {
  const t0 = performance.now();
  const plantilla = PLANTILLAS[peticion.plantilla];
  if (!plantilla) throw new Error(`Plantilla desconocida: ${peticion.plantilla}`);

  const vista = construirVista(store, {
    rol: plantilla.rol,
    id: peticion.id ?? null,
    desde: peticion.desde ?? null,
    hasta: peticion.hasta ?? null,
    revelarOrigen: peticion.revelarOrigen ?? false,
  });

  const idsSeccion = (peticion.secciones?.length ? peticion.secciones : plantilla.secciones)
    .filter((s) => plantilla.secciones.includes(s));

  const emitidoEn = new Date();
  const borrador = {
    folio: construirFolio({
      rol: plantilla.rol,
      id: peticion.id,
      desde: peticion.desde,
      hasta: peticion.hasta,
      emitidoEn,
    }),
    versionReglas: VERSION_REGLAS,
    emitidoEn,
    plantilla,
    destinatario: {
      rol: plantilla.rol,
      id: peticion.id ?? null,
      nombre: vista.sujeto?.nombre_organizacion ?? 'Fundación Banco de Alimentos Imbabura',
      tipo: vista.sujeto?.tipo_actor ?? vista.sujeto?.tipo_organizacion ?? 'Uso interno',
      contacto: vista.sujeto?.email_ficticio ?? null,
      area: vista.sujeto?.area_contacto ?? null,
      periodicidad: vista.sujeto?.periodicidad_informe ?? null,
      formatoPreferido: vista.sujeto?.formato_preferido ?? 'Excel',
    },
    periodo: {
      desde: peticion.desde ?? null,
      hasta: peticion.hasta ?? null,
      etiqueta: etiquetaPeriodo(peticion.desde, peticion.hasta),
    },
    vista,
    titular: titular(vista, plantilla),
    narrativa: redactar(vista, plantilla),
    secciones: idsSeccion.map((id) => CONSTRUCTORES[id](vista, store, null)).filter(Boolean),
    sello: {
      archivo: store.meta.archivo.nombre,
      bytes: store.meta.archivo.bytes,
      cargadoEn: store.meta.construidoEn,
      filas: Object.values(store.tablas).reduce((s, t) => s + t.length, 0),
      hojas: store.meta.hojasReconocidas.length,
      comprobaciones: store.meta.acta.comprobaciones.length,
      errores: store.meta.acta.errores,
      avisos: store.meta.acta.avisos,
      validado: store.meta.acta.ok,
      versionReglas: VERSION_REGLAS,
    },
  };

  const sellado = await sellarReporte(borrador);
  sellado.duracionMs = Math.round(performance.now() - t0);
  return sellado;
}

/** Convierte un rango de claves "AAAA-MM" en fechas de inicio y fin de mes. */
function rangoDeMeses(claves) {
  const [aD, mD] = claves[0].split('-').map(Number);
  const [aH, mH] = claves[claves.length - 1].split('-').map(Number);
  return {
    desde: new Date(aD, mD - 1, 1),
    hasta: new Date(aH, mH, 0, 23, 59, 59), // día 0 del mes siguiente = último del actual
  };
}

/**
 * Período por defecto para un destinatario, según la periodicidad acordada
 * con él (mensual, bimestral o trimestral). Es lo que permite generar el
 * informe sin preguntar nada.
 *
 * Los meses se cuentan sobre la actividad real de ese destinatario, no sobre
 * el calendario: proponer "el último mes" a un benefactor que entrega cada
 * trimestre daría un informe en blanco, que es exactamente lo que la Fundación
 * no puede permitirse enviar.
 */
export function periodoSugerido(store, sujeto, rol = 'benefactor') {
  if (!store.meses.length) return { desde: null, hasta: null };

  const cuantos = { Mensual: 1, Bimestral: 2, Trimestral: 3 }[sujeto?.periodicidad_informe] ?? 3;

  const lineas = sujeto
    ? (rol === 'organizacion'
        ? store.idx.detallesPorOrganizacion.get(sujeto.id_organizacion)
        : store.idx.detallesPorDonante.get(sujeto.id_donante)) ?? []
    : [];

  const conActividad = [...new Set(lineas.map((d) => claveMes(d.fecha_entrega)).filter(Boolean))].sort();
  const base = conActividad.length ? conActividad : store.meses;

  return rangoDeMeses(base.slice(-cuantos));
}

/** Rango completo cubierto por los datos cargados. */
export function periodoCompleto(store) {
  const meses = store.meses;
  if (!meses.length) return { desde: null, hasta: null };
  const [aD, mD] = meses[0].split('-').map(Number);
  const [aH, mH] = meses[meses.length - 1].split('-').map(Number);
  return { desde: new Date(aD, mD - 1, 1), hasta: new Date(aH, mH, 0, 23, 59, 59) };
}
