/**
 * Motor de trazabilidad.
 *
 * Reconstruye el recorrido completo de un alimento a partir de cualquier punto
 * de la cadena. Da igual si lo que se tiene en la mano es el número de acta de
 * la recepción, el código del lote o el comprobante que firmó el comedor: el
 * recorrido se resuelve hacia atrás y hacia adelante hasta cubrir los seis
 * eslabones.
 *
 *   BENEFACTOR → DONACIÓN → LOTE → LÍNEA DE ENTREGA → ENTREGA → ORGANIZACIÓN
 *
 * Todo el recorrido se hace sobre los índices del modelo, nunca con barridos:
 * resolver la cadena de un lote cuesta lo mismo con 700 filas que con 700.000.
 */

import { buscarPorId } from '../model/buildStore.js';
import { diasEntre } from '../format.js';

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const unicos = (arr) => [...new Set(arr.filter((v) => v !== null && v !== undefined))];

/**
 * Resuelve el conjunto de entidades que toca un identificador cualquiera.
 * Devuelve los cinco conjuntos que componen la cadena, ya deduplicados.
 *
 * @param {object} store
 * @param {string} id
 * @param {{rol?: string, sujetoId?: string}} [alcance]
 *   Cuando se pasa un rol acotado, la cadena se recorta al sujeto ANTES de
 *   calcular nada: un benefactor no ve la cadena de otro, y una organización
 *   receptora solo ve el tramo que terminó en ella. Recortar aquí y no en la
 *   pantalla es lo que garantiza que los totales, el reparto y la exportación
 *   hablen del mismo conjunto reducido.
 */
export function resolverAmbito(store, id, alcance = null) {
  const encontrado = buscarPorId(store, id);
  if (!encontrado) return null;

  const { tabla, fila } = encontrado;
  const { idx, por } = store;

  let lotes = [];
  let donaciones = [];
  let detalles = [];
  let entregas = [];

  switch (tabla) {
    case 'Lotes': {
      lotes = [fila];
      break;
    }
    case 'Detalle_entregas': {
      const lote = por.lote.get(fila.id_lote);
      lotes = lote ? [lote] : [];
      detalles = [fila];
      break;
    }
    case 'Donaciones': {
      lotes = idx.lotesPorDonacion.get(fila.id_donacion) ?? [];
      break;
    }
    case 'Donantes': {
      lotes = idx.lotesPorDonante.get(fila.id_donante) ?? [];
      break;
    }
    case 'Entregas': {
      detalles = idx.detallesPorEntrega.get(fila.id_entrega) ?? [];
      lotes = unicos(detalles.map((d) => d.id_lote)).map((i) => por.lote.get(i)).filter(Boolean);
      break;
    }
    case 'Organizaciones': {
      detalles = idx.detallesPorOrganizacion.get(fila.id_organizacion) ?? [];
      lotes = unicos(detalles.map((d) => d.id_lote)).map((i) => por.lote.get(i)).filter(Boolean);
      break;
    }
    case 'Productos': {
      lotes = idx.lotesPorProducto.get(fila.id_producto) ?? [];
      break;
    }
    case 'Incidencias': {
      // La incidencia apunta a otra entidad; se delega en ella
      return resolverAmbito(store, fila.id_entidad, alcance);
    }
    default:
      return null;
  }

  // Hacia atrás: de los lotes salen sus donaciones y sus benefactores
  if (!donaciones.length) {
    donaciones = unicos(lotes.map((l) => l.id_donacion)).map((i) => por.donacion.get(i)).filter(Boolean);
  }
  // Hacia adelante: de los lotes salen sus líneas, entregas y organizaciones.
  // Si el ancla era una entrega o una organización, las líneas ya están
  // acotadas y no deben ampliarse: el usuario preguntó por ese recorrido.
  const anclaAcotaDetalle = tabla === 'Entregas' || tabla === 'Organizaciones' || tabla === 'Detalle_entregas';
  if (!anclaAcotaDetalle) {
    detalles = lotes.flatMap((l) => idx.detallesPorLote.get(l.id_lote) ?? []);
  }
  if (!entregas.length) {
    entregas = unicos(detalles.map((d) => d.id_entrega)).map((i) => por.entrega.get(i)).filter(Boolean);
  }
  /* ── Recorte por alcance ───────────────────────────────────────────────
     Se filtran las líneas de entrega —el grano más fino— y se recomponen
     lotes, donaciones, entregas y actores a partir de lo que quede. Si el
     ancla no pertenece al sujeto, no queda nada y se devuelve null: la
     pantalla lo traduce en "fuera de tu alcance". */
  const rolAcotado = alcance?.rol && alcance.rol !== 'fundacion' && alcance.sujetoId;
  if (rolAcotado) {
    const campo = alcance.rol === 'benefactor' ? 'id_donante' : 'id_organizacion';
    const mios = detalles.filter((d) => d[campo] === alcance.sujetoId);

    // Un lote recién recibido todavía no tiene líneas. Si el ancla es del
    // sujeto, el tramo de entrada sigue siendo suyo aunque no haya salidas.
    const loteEsMio = alcance.rol === 'benefactor'
      && lotes.length > 0 && lotes.every((l) => l.id_donante === alcance.sujetoId);

    if (!mios.length && !loteEsMio) return null;

    detalles = mios;
    if (mios.length) {
      const idsLote = new Set(mios.map((d) => d.id_lote));
      lotes = lotes.filter((l) => idsLote.has(l.id_lote));
      const idsEntrega = new Set(mios.map((d) => d.id_entrega));
      entregas = entregas.filter((e) => idsEntrega.has(e.id_entrega));
    } else {
      entregas = [];
    }
    donaciones = donaciones.filter((d) => lotes.some((l) => l.id_donacion === d.id_donacion));
  }

  // Incidencias sobre cualquier eslabón del recorrido
  const idsTocados = [
    ...lotes.map((l) => l.id_lote),
    ...donaciones.map((d) => d.id_donacion),
    ...entregas.map((e) => e.id_entrega),
  ];
  const incidencias = idsTocados.flatMap((i) => idx.incidenciasPorEntidad.get(i) ?? []);

  // Los actores se derivan del conjunto final, ya recortado
  const donantes = unicos(lotes.map((l) => l.id_donante)).map((i) => por.donante.get(i)).filter(Boolean);
  const organizaciones = unicos(detalles.map((d) => d.id_organizacion))
    .map((i) => por.organizacion.get(i))
    .filter(Boolean);

  return {
    ancla: encontrado,
    donantes,
    donaciones,
    lotes,
    detalles,
    entregas,
    organizaciones,
    incidencias,
    productos: unicos(lotes.map((l) => l.id_producto)).map((i) => por.producto.get(i)).filter(Boolean),
  };
}

/** Suma los indicadores de un ámbito resuelto. */
export function totalizarAmbito(ambito) {
  const kgRecibidos = ambito.lotes.reduce((s, l) => s + n(l.kg_recibidos), 0);
  const kgAceptados = ambito.lotes.reduce((s, l) => s + n(l.kg_aceptados), 0);
  const kgDescartados = ambito.lotes.reduce((s, l) => s + n(l.kg_descartados), 0);
  const kgEntregados = ambito.detalles.reduce((s, d) => s + n(d.kg_entregados), 0);

  return {
    kgRecibidos,
    kgAceptados,
    kgDescartados,
    kgSaldo: ambito.lotes.reduce((s, l) => s + n(l.kg_saldo), 0),
    kgEntregados,
    valorRecuperado: ambito.lotes.reduce((s, l) => s + n(l.valor_recuperado_usd), 0),
    valorEntregado: ambito.detalles.reduce((s, d) => s + n(d.valor_entregado_usd), 0),
    raciones: ambito.detalles.reduce((s, d) => s + n(d.raciones_estimadas), 0),
    merma: kgRecibidos > 0 ? kgDescartados / kgRecibidos : null,
    aprovechamiento: kgAceptados > 0 ? kgEntregados / kgAceptados : null,
    nBenefactores: ambito.donantes.length,
    nDonaciones: ambito.donaciones.length,
    nLotes: ambito.lotes.length,
    nLineas: ambito.detalles.length,
    nEntregas: ambito.entregas.length,
    nOrganizaciones: ambito.organizaciones.length,
    nIncidencias: ambito.incidencias.length,
  };
}

/**
 * Niveles de evidencia de un punto de control.
 *
 * Es la pieza honesta del modelo: el sistema dibuja los diez checkpoints que
 * la Fundación reconoce como su proceso, pero declara cuáles puede probar con
 * un dato y cuáles solo deduce. Fingir que los diez están documentados sería
 * más bonito y menos defendible ante un auditor.
 */
export const EVIDENCIA = {
  evidenciado: {
    id: 'evidenciado',
    label: 'Evidenciado',
    descripcion: 'Respaldado por un registro del proceso o una confirmación QR.',
    tono: 'ok',
    marca: '✓',
  },
  derivado: {
    id: 'derivado',
    label: 'Derivado',
    descripcion: 'Se deduce de columnas existentes; no hay un evento propio que lo registre.',
    tono: 'info',
    marca: '◐',
  },
  ausente: {
    id: 'ausente',
    label: 'Sin evidencia directa',
    descripcion: 'Todavía no hay un registro que confirme este punto para el recorrido consultado.',
    tono: 'warn',
    marca: '○',
  },
};

const menorFecha = (fechas) => fechas.filter(esFecha).sort((a, b) => a - b)[0] ?? null;
const mayorFecha = (fechas) => fechas.filter(esFecha).sort((a, b) => b - a)[0] ?? null;
const esFecha = (v) => v instanceof Date && !Number.isNaN(v.getTime());

/** Rótulo que se adapta a si el ámbito cubre un elemento o muchos. */
function rotulo(lista, deUno, plural) {
  if (lista.length === 1) return deUno(lista[0]);
  if (lista.length === 0) return `Sin ${plural}`;
  return `${lista.length} ${plural}`;
}

/** Valores distintos de un campo dentro de una lista, como texto legible. */
function distintos(lista, campo, max = 3) {
  const vals = [...new Set(lista.map((x) => x[campo]).filter(Boolean))];
  if (!vals.length) return null;
  if (vals.length <= max) return vals.join(' · ');
  return `${vals.slice(0, max).join(' · ')} y ${vals.length - max} más`;
}

/**
 * Construye la cadena de trazabilidad como diez puntos de control.
 *
 * Los diez son el proceso que la Fundación reconoce —de la organización
 * donante a la organización beneficiaria—, y se resuelven sobre las seis
 * uniones relacionales que la base sí tiene. Cada punto declara de qué
 * columnas sale, qué documento lo respalda y con qué nivel de evidencia.
 */
export function construirCadena(store, id, alcance = null) {
  const ambito = resolverAmbito(store, id, alcance);
  if (!ambito) return null;

  const t = totalizarAmbito(ambito);
  const { ancla } = ambito;
  const { donantes, donaciones, lotes, detalles, entregas, organizaciones } = ambito;

  // Cuando el ámbito cubre un único elemento se puede ser específico; cuando
  // cubre muchos, el punto de control resume en lugar de mentir con un detalle.
  const unDonante = donantes.length === 1 ? donantes[0] : null;
  const unaDonacion = donaciones.length === 1 ? donaciones[0] : null;
  const unLote = lotes.length === 1 ? lotes[0] : null;
  const unaEntrega = entregas.length === 1 ? entregas[0] : null;
  const unaOrg = organizaciones.length === 1 ? organizaciones[0] : null;

  const fechaRegistro = menorFecha(donaciones.map((d) => d.fecha_registro));
  const fechaRetiro = menorFecha(donaciones.map((d) => d.fecha_retiro));
  const fechaRecepcion = menorFecha(lotes.map((l) => l.fecha_recepcion));
  const fechaPrimeraEntrega = menorFecha(detalles.map((d) => d.fecha_entrega));
  const fechaUltimaEntrega = mayorFecha(detalles.map((d) => d.fecha_entrega));
  const caducidad = menorFecha(lotes.map((l) => l.fecha_caducidad_preferente));

  const diasBodega = diasEntre(fechaRecepcion, fechaPrimeraEntrega ?? new Date());
  const temperaturas = lotes.map((l) => l.temperatura_recepcion_c).filter((v) => typeof v === 'number');
  const rechazados = lotes.filter((l) => l.resultado_control_calidad === 'Rechazado').length;

  const puntos = [
    {
      n: 1,
      id: 'donante',
      etapa: 'Organización donante',
      icono: 'donacion',
      evidencia: 'evidenciado',
      fuente: 'Donantes',
      fecha: unDonante?.fecha_alta ?? null,
      fechaLabel: 'Alta en la red',
      titulo: rotulo(donantes, (d) => d.nombre_organizacion, 'benefactores'),
      ruta: unDonante ? `/benefactores/${unDonante.id_donante}` : '/benefactores',
      datos: unDonante
        ? [
            { label: 'Identificador', valor: unDonante.id_donante, mono: true },
            { label: 'Tipo de actor', valor: unDonante.tipo_actor },
            { label: 'Sector', valor: unDonante.sector },
            { label: 'Cantón', valor: unDonante.canton },
            { label: 'Relación', valor: unDonante.estado_relacion, estado: true },
          ]
        : [
            { label: 'Benefactores distintos', valor: donantes.length, num: true },
            { label: 'Sectores', valor: distintos(donantes, 'sector') },
          ],
    },

    {
      n: 2,
      id: 'recuperacion',
      etapa: 'Donación / recuperación',
      icono: 'archivo',
      evidencia: fechaRegistro ? 'evidenciado' : 'derivado',
      fuente: 'Donaciones.fecha_registro · fecha_retiro · canal · motivo_recuperacion',
      fecha: fechaRegistro,
      fechaLabel: 'Registro del ofrecimiento',
      titulo: rotulo(donaciones, (d) => `${d.canal ?? 'Recuperación'} · ${d.motivo_recuperacion ?? ''}`.trim(), 'recuperaciones'),
      ruta: '/donaciones',
      datos: [
        { label: 'Canal', valor: unaDonacion?.canal ?? distintos(donaciones, 'canal') },
        { label: 'Motivo del excedente', valor: unaDonacion?.motivo_recuperacion ?? distintos(donaciones, 'motivo_recuperacion') },
        { label: 'Fecha de retiro acordada', valor: fechaRetiro, fecha: true },
        { label: 'Kg declarados por el donante', valor: donaciones.reduce((s, d) => s + (d.kg_declarados ?? 0), 0), kg: true },
      ],
    },

    {
      n: 3,
      id: 'recepcion',
      etapa: 'Recepción',
      icono: 'entrega',
      evidencia: 'evidenciado',
      fuente: 'Donaciones.fecha_recepcion · numero_acta · centro_recepcion',
      fecha: fechaRecepcion,
      fechaLabel: 'Ingreso al centro de acopio',
      documento: unaDonacion?.numero_acta
        ? { label: 'Acta de recepción', valor: unaDonacion.numero_acta }
        : donaciones.length > 1
          ? { label: 'Actas de recepción', valor: `${donaciones.length} actas` }
          : null,
      titulo: unaDonacion
        ? `Acta ${unaDonacion.numero_acta ?? unaDonacion.id_donacion}`
        : `${donaciones.length} actas de recepción`,
      ruta: '/donaciones',
      datos: [
        { label: 'Centro de recepción', valor: unaDonacion?.centro_recepcion ?? distintos(donaciones, 'centro_recepcion') },
        { label: 'Responsable', valor: unaDonacion?.responsable_recepcion ?? distintos(donaciones, 'responsable_recepcion'), interno: true },
        { label: 'Kg verificados en balanza', valor: t.kgRecibidos, kg: true },
        {
          label: 'Diferencia con lo declarado',
          valor: t.kgRecibidos - donaciones.reduce((s, d) => s + (d.kg_declarados ?? 0), 0),
          kg: true,
          signo: true,
        },
      ],
    },

    {
      n: 4,
      id: 'calidad',
      etapa: 'Control de calidad',
      icono: 'temperatura',
      // Derivado, no evidenciado: el resultado del control está registrado
      // (apto, kg descartados, motivo, temperatura), pero no hay un evento con
      // fecha propia que lo separe de la recepción. Contarlo como probado
      // inflaría la cobertura de la cadena.
      evidencia: 'derivado',
      fuente: 'Lotes.resultado_control_calidad · kg_aceptados · kg_descartados · temperatura_recepcion_c',
      fecha: fechaRecepcion,
      fechaLabel: 'Mismo día de la recepción',
      nota: 'El resultado del control sí está registrado, pero comparte fecha con la recepción: no hay un evento propio que lo pruebe como hecho separado.',
      alerta: t.kgDescartados > 0 || rechazados > 0,
      titulo: rechazados > 0
        ? `${rechazados} lote(s) rechazado(s)`
        : t.kgDescartados > 0
          ? `Apto con descarte de ${t.kgDescartados.toFixed(2)} kg`
          : 'Apto sin descarte',
      ruta: '/lotes',
      datos: [
        { label: 'Kg aceptados', valor: t.kgAceptados, kg: true },
        { label: 'Kg descartados', valor: t.kgDescartados, kg: true, alerta: t.kgDescartados > 0 },
        { label: 'Merma', valor: t.merma, pct: true },
        { label: 'Motivo del descarte', valor: distintos(lotes.filter((l) => (l.kg_descartados ?? 0) > 0), 'motivo_descarte') },
        {
          label: 'Temperatura de recepción',
          valor: temperaturas.length ? temperaturas.reduce((s, v) => s + v, 0) / temperaturas.length : null,
          temp: true,
        },
      ],
    },

    {
      n: 5,
      id: 'lote',
      etapa: 'Lote / inventario',
      icono: 'lote',
      evidencia: 'evidenciado',
      fuente: 'Lotes.id_lote · lote_origen · kg_recibidos · unidades_recibidas',
      fecha: fechaRecepcion,
      fechaLabel: 'Alta en inventario',
      documento: unLote?.lote_origen ? { label: 'Lote de origen', valor: unLote.lote_origen } : null,
      titulo: rotulo(lotes, (l) => `${l.producto} · ${l.id_lote}`, 'lotes'),
      ruta: '/lotes',
      datos: unLote
        ? [
            { label: 'Producto', valor: unLote.producto },
            { label: 'Categoría', valor: unLote.categoria },
            { label: 'Unidades recibidas', valor: unLote.unidades_recibidas, num: true },
            { label: 'Peso unitario', valor: unLote.peso_unitario_kg, kg: true },
            { label: 'Valor referencial', valor: unLote.valor_recuperado_usd, usd: true },
          ]
        : [
            { label: 'Lotes', valor: lotes.length, num: true },
            { label: 'Productos distintos', valor: new Set(lotes.map((l) => l.id_producto)).size, num: true },
            { label: 'Categorías', valor: distintos(lotes, 'categoria') },
            { label: 'Valor referencial', valor: t.valorRecuperado, usd: true },
          ],
    },

    {
      n: 6,
      id: 'almacenamiento',
      etapa: 'Almacenamiento',
      icono: 'base',
      evidencia: 'derivado',
      fuente: 'Lotes.ubicacion_almacenamiento · fecha_caducidad_preferente · kg_saldo',
      fecha: null,
      nota: 'No existe un evento de entrada a bodega: la ubicación y el saldo se leen del propio lote, y los días en bodega se calculan entre la recepción y la primera salida.',
      alerta: lotes.some((l) => l._d?.riesgo === 'vencido' || l._d?.riesgo === 'critico'),
      titulo: unLote
        ? (unLote.ubicacion_almacenamiento ?? 'Sin ubicación registrada')
        : (distintos(lotes, 'ubicacion_almacenamiento') ?? 'Varias ubicaciones'),
      ruta: '/lotes',
      datos: [
        { label: 'Días en bodega', valor: diasBodega, num: true, sufijo: 'días' },
        { label: 'Fecha preferente', valor: caducidad, fecha: true },
        { label: 'Saldo sin distribuir', valor: t.kgSaldo, kg: true, alerta: t.kgSaldo > 0.05 },
        { label: 'Condición', valor: unLote ? store.por.producto.get(unLote.id_producto)?.condicion_almacenamiento : null },
      ],
    },

    {
      n: 7,
      id: 'asignacion',
      etapa: 'Asignación',
      icono: 'capas',
      evidencia: 'evidenciado',
      fuente: 'Detalle_entregas.kg_entregados · raciones_estimadas · destino_uso',
      fecha: fechaPrimeraEntrega,
      fechaLabel: 'Primera asignación',
      titulo: `${detalles.length} ${detalles.length === 1 ? 'línea asignada' : 'líneas asignadas'}`,
      ruta: '/entregas',
      datos: [
        { label: 'Kg asignados', valor: t.kgEntregados, kg: true },
        { label: 'Organizaciones destinatarias', valor: organizaciones.length, num: true },
        { label: 'Destino de uso', valor: distintos(detalles, 'destino_uso') },
        { label: 'Raciones estimadas', valor: t.raciones, num: true },
      ],
    },

    {
      n: 8,
      id: 'despacho',
      etapa: 'Despacho',
      icono: 'traza',
      evidencia: 'ausente',
      fuente: 'Entregas.ruta · responsable_entrega',
      fecha: null,
      nota: 'La base no registra una fecha de salida de bodega distinta de la de entrega, así que este punto no puede probarse por separado. Es el checkpoint que cubriría el escaneo del código del lote al cargar el vehículo.',
      titulo: unaEntrega
        ? (unaEntrega.ruta ?? 'Sin ruta registrada')
        : (distintos(entregas, 'ruta') ?? 'Varias rutas'),
      ruta: '/entregas',
      datos: [
        { label: 'Ruta logística', valor: unaEntrega?.ruta ?? distintos(entregas, 'ruta') },
        { label: 'Equipo responsable', valor: unaEntrega?.responsable_entrega ?? distintos(entregas, 'responsable_entrega'), interno: true },
        { label: 'Rutas distintas', valor: new Set(entregas.map((e) => e.ruta).filter(Boolean)).size, num: true },
      ],
    },

    {
      n: 9,
      id: 'entrega',
      etapa: 'Entrega',
      icono: 'checkCirculo',
      evidencia: 'evidenciado',
      fuente: 'Entregas.numero_comprobante · fecha_entrega · cargo_receptor · estado_entrega',
      fecha: fechaUltimaEntrega,
      fechaLabel: 'Fecha de entrega',
      documento: unaEntrega?.numero_comprobante
        ? { label: 'Comprobante firmado', valor: unaEntrega.numero_comprobante }
        : entregas.length > 1
          ? { label: 'Comprobantes firmados', valor: `${entregas.length} comprobantes` }
          : null,
      titulo: unaEntrega
        ? `Comprobante ${unaEntrega.numero_comprobante ?? unaEntrega.id_entrega}`
        : `${entregas.length} entregas con comprobante`,
      ruta: '/entregas',
      datos: [
        { label: 'Estado', valor: unaEntrega?.estado_entrega ?? distintos(entregas, 'estado_entrega'), estado: true },
        { label: 'Cargo que recibe', valor: unaEntrega?.cargo_receptor ?? distintos(entregas, 'cargo_receptor'), interno: true },
        { label: 'Kg entregados', valor: t.kgEntregados, kg: true },
        { label: 'Valor entregado', valor: t.valorEntregado, usd: true },
      ],
    },

    {
      n: 10,
      id: 'beneficiaria',
      etapa: 'Organización beneficiaria',
      icono: 'organizacion',
      evidencia: 'evidenciado',
      fin: true,
      fuente: 'Organizaciones.tipo_organizacion · poblacion_prioritaria · beneficiarios_estimados',
      fecha: fechaUltimaEntrega,
      fechaLabel: 'Recepción confirmada',
      titulo: rotulo(organizaciones, (o) => o.nombre_organizacion, 'organizaciones receptoras'),
      ruta: unaOrg ? `/organizaciones/${unaOrg.id_organizacion}` : '/organizaciones',
      datos: unaOrg
        ? [
            { label: 'Identificador', valor: unaOrg.id_organizacion, mono: true },
            { label: 'Tipo', valor: unaOrg.tipo_organizacion },
            { label: 'Cantón', valor: unaOrg.canton },
            { label: 'Población atendida', valor: unaOrg.poblacion_prioritaria },
            { label: 'Personas de referencia', valor: unaOrg.beneficiarios_estimados, num: true },
            { label: 'Raciones recibidas', valor: t.raciones, num: true },
          ]
        : [
            { label: 'Organizaciones alcanzadas', valor: organizaciones.length, num: true },
            { label: 'Cantones', valor: new Set(organizaciones.map((o) => o.canton).filter(Boolean)).size, num: true },
            { label: 'Personas de referencia', valor: organizaciones.reduce((s, o) => s + (o.beneficiarios_estimados ?? 0), 0), num: true },
            { label: 'Raciones entregadas', valor: t.raciones, num: true },
          ],
    },
  ];

  // No marcar entregas ni destinatarios inexistentes como hechos probados.
  if (!detalles.length) {
    for (const p of puntos.filter((p) => ['asignacion', 'entrega', 'beneficiaria'].includes(p.id))) {
      p.evidencia = 'ausente'; p.nota = 'Pendiente: todavía no se registran entregas en este recorrido.';
    }
  }
  if (!fechaRecepcion) puntos.find((p) => p.id === 'recepcion').evidencia = 'ausente';
  const tipoPorPunto = { recepcion: 'Recepcion', calidad: 'Control_calidad', almacenamiento: 'Almacenamiento', despacho: 'Salida_bodega', entrega: 'Entrega' };
  for (const p of puntos) {
    const tipo = tipoPorPunto[p.id];
    if (!tipo) continue;
    const eventos = (store.eventos ?? []).filter((e) => e.tipo_evento === tipo && lotes.some((l) => l.id_lote === e.id_lote)
      && (!e.id_entrega || entregas.some((ent) => ent.id_entrega === e.id_entrega)));
    p.eventos = eventos;
    p.confirmadosQR = new Set(eventos.map((e) => e.id_lote)).size;
    if (lotes.length && p.confirmadosQR === lotes.length) {
      p.evidencia = 'evidenciado';
      p.fecha = mayorFecha(eventos.map((e) => new Date(e.escaneado_en)));
      p.fechaLabel = 'Última confirmación del punto de control';
      p.fuente = 'eventos_trazabilidad · id_evento';
      p.nota = `${eventos.length} confirmaciones registradas. La fecha corresponde al registro del checkpoint; no sustituye las fechas de recepción o entrega.`;
    } else if (eventos.length) {
      p.nota = `${p.confirmadosQR} de ${lotes.length} lotes tienen confirmación en este punto. La cobertura del conjunto es parcial.`;
    }
  }

  // El punto donde está el ancla se resalta: es lo que la persona buscó.
  const anclaEn = {
    Donantes: 'donante',
    Donaciones: 'recepcion',
    Lotes: 'lote',
    Detalle_entregas: 'asignacion',
    Entregas: 'entrega',
    Organizaciones: 'beneficiaria',
    Productos: 'lote',
  }[ancla.tabla] ?? null;
  for (const p of puntos) p.esAncla = p.id === anclaEn;

  const cobertura = {
    evidenciados: puntos.filter((p) => p.evidencia === 'evidenciado').length,
    derivados: puntos.filter((p) => p.evidencia === 'derivado').length,
    ausentes: puntos.filter((p) => p.evidencia === 'ausente').length,
    total: puntos.length,
  };

  return {
    ancla,
    ambito,
    totales: t,
    puntos,
    cobertura,
    fechaRecepcion,
    fechaUltimaEntrega,
    diasBodega,
    completa: organizaciones.length > 0,
    incidencias: ambito.incidencias,
  };
}

/**
 * Reparto de un lote entre organizaciones: la respuesta literal a
 * "¿a dónde fueron mis kilos?".
 */
export function repartoPorOrganizacion(store, detalles) {
  const mapa = new Map();
  for (const d of detalles) {
    const id = d.id_organizacion;
    if (!id) continue;
    const acc = mapa.get(id) ?? { id, kg: 0, raciones: 0, valor: 0, lineas: 0, entregas: new Set() };
    acc.kg += n(d.kg_entregados);
    acc.raciones += n(d.raciones_estimadas);
    acc.valor += n(d.valor_entregado_usd);
    acc.lineas++;
    acc.entregas.add(d.id_entrega);
    mapa.set(id, acc);
  }
  return [...mapa.values()]
    .map((a) => ({
      ...a,
      entregas: a.entregas.size,
      organizacion: store.por.organizacion.get(a.id),
      nombre: store.por.organizacion.get(a.id)?.nombre_organizacion ?? a.id,
    }))
    .sort((a, b) => b.kg - a.kg);
}

/** Reparto por producto: qué alimentos componen un recorrido. */
export function repartoPorProducto(store, detalles) {
  const mapa = new Map();
  for (const d of detalles) {
    const id = d.id_producto;
    if (!id) continue;
    const acc = mapa.get(id) ?? { id, kg: 0, raciones: 0, valor: 0 };
    acc.kg += n(d.kg_entregados);
    acc.raciones += n(d.raciones_estimadas);
    acc.valor += n(d.valor_entregado_usd);
    mapa.set(id, acc);
  }
  return [...mapa.values()]
    .map((a) => ({
      ...a,
      producto: store.por.producto.get(a.id),
      nombre: store.por.producto.get(a.id)?.producto ?? a.id,
      categoria: store.por.producto.get(a.id)?.categoria ?? '—',
    }))
    .sort((a, b) => b.kg - a.kg);
}
