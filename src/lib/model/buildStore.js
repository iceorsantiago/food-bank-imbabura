/**
 * Modelo en memoria.
 *
 * Toma las filas validadas y construye el grafo relacional con el que trabaja
 * el resto de la aplicación: índices por clave primaria y por clave foránea
 * (para que recorrer la cadena sea O(1) y no un barrido de 934 filas), más los
 * campos derivados que la hoja de cálculo no trae: merma, aprovechamiento,
 * días en bodega, riesgo de caducidad y los totales por actor.
 *
 * Nada de lo que se calcula aquí se inventa: todo sale de columnas existentes,
 * y cada derivado declara su fórmula en `FORMULAS` para poder mostrarla en la
 * interfaz junto al número.
 */

import { KG_POR_RACION, KG_CO2E_POR_KG, TABLAS } from '../ingest/schema.js';
import { claveMes, diasEntre } from '../format.js';

const esNum = (v) => typeof v === 'number' && Number.isFinite(v);
const esFecha = (v) => v instanceof Date && !Number.isNaN(v.getTime());
const n = (v) => (esNum(v) ? v : 0);

/** Fórmulas publicadas: se muestran junto al dato en la interfaz y el reporte. */
export const FORMULAS = {
  merma: 'kg descartados ÷ kg recibidos',
  aprovechamiento: 'kg distribuidos ÷ kg aceptados',
  saldo: 'kg aceptados − kg distribuidos',
  raciones: `kg entregados ÷ ${String(KG_POR_RACION).replace('.', ',')} kg por ración`,
  valorRecuperado: 'kg aceptados × valor referencial USD/kg',
  diasBodega: 'fecha de entrega − fecha de recepción del lote',
  co2: `kg distribuidos × ${String(KG_CO2E_POR_KG).replace('.', ',')} kg CO₂e evitados por kg`,
  personas: 'población declarada por las organizaciones receptoras alcanzadas (no personas servidas)',
};

/** Agrupa un arreglo en un Map por la clave que devuelva `clave`. */
function agrupar(filas, clave) {
  const m = new Map();
  for (const f of filas) {
    const k = clave(f);
    if (k === null || k === undefined) continue;
    const lista = m.get(k);
    if (lista) lista.push(f);
    else m.set(k, [f]);
  }
  return m;
}

/** Índice por clave primaria. */
function indexar(filas, pk) {
  const m = new Map();
  for (const f of filas) if (f[pk] !== null) m.set(f[pk], f);
  return m;
}

/** Adjunta un campo no enumerable, para que no contamine las tablas ni el JSON. */
function adjuntar(obj, valor) {
  Object.defineProperty(obj, '_d', { value: valor, enumerable: false, configurable: true });
}

/**
 * Tabla workbook -> columna DB. Mismo mapa que el ETL
 * (backend/etl/import_from_excel.py::incidencias_parent_columns).
 */
const PADRE_POR_TIPO = { Lote: 'id_lote', Donacion: 'id_donacion', Donación: 'id_donacion', Entrega: 'id_entrega' };

/**
 * Normaliza una incidencia para que convivan los dos formatos:
 * el workbook trae (tipo_entidad, id_entidad) y la DB / el form de ingesta
 * usan (id_lote, id_donacion, id_entrega). Se deriva un formato del otro,
 * en la dirección que falte, para que cadena, alcance, reportes y validación
 * funcionen con filas de cualquier procedencia sin bifurcarse.
 */
function normalizarIncidencia(i) {
  if (i.id_lote == null && i.id_donacion == null && i.id_entrega == null && i.id_entidad != null) {
    const campo = PADRE_POR_TIPO[i.tipo_entidad];
    if (campo) i[campo] = i.id_entidad;
  }
  if (i.id_entidad == null) {
    if (i.id_lote != null) { i.tipo_entidad = 'Lote'; i.id_entidad = i.id_lote; }
    else if (i.id_donacion != null) { i.tipo_entidad = 'Donación'; i.id_entidad = i.id_donacion; }
    else if (i.id_entrega != null) { i.tipo_entidad = 'Entrega'; i.id_entidad = i.id_entrega; }
  }
}

/** Acumulador de totales reutilizado por benefactor, organización y global. */
function nuevoTotal() {
  return {
    donaciones: 0, lotes: 0, entregas: 0, lineas: 0,
    kgRecibidos: 0, kgAceptados: 0, kgDescartados: 0, kgDistribuidos: 0, kgSaldo: 0,
    kgEntregados: 0, valorRecuperado: 0, valorEntregado: 0,
    raciones: 0, personas: 0, incidencias: 0,
    primeraFecha: null, ultimaFecha: null,
  };
}

function ampliarRango(t, fecha) {
  if (!esFecha(fecha)) return;
  if (!t.primeraFecha || fecha < t.primeraFecha) t.primeraFecha = fecha;
  if (!t.ultimaFecha || fecha > t.ultimaFecha) t.ultimaFecha = fecha;
}

/** Cierra un acumulador calculando sus ratios. */
function cerrarTotal(t) {
  t.merma = t.kgRecibidos > 0 ? t.kgDescartados / t.kgRecibidos : null;
  t.aprovechamiento = t.kgAceptados > 0 ? t.kgDistribuidos / t.kgAceptados : null;
  t.co2Evitado = t.kgDistribuidos * KG_CO2E_POR_KG;
  return t;
}

/**
 * Construye el almacén completo.
 *
 * @param {object} lectura  salida de leerLibro()
 * @param {object} acta     salida de validar()
 */
export function construirModelo(lectura, acta) {
  const t0 = performance.now();
  const T = lectura.tablas;

  const donantes = T.Donantes ?? [];
  const productos = T.Productos ?? [];
  const donaciones = T.Donaciones ?? [];
  const lotes = T.Lotes ?? [];
  const organizaciones = T.Organizaciones ?? [];
  const entregas = T.Entregas ?? [];
  const detalles = T.Detalle_entregas ?? [];
  const incidencias = T.Incidencias ?? [];
  const catalogos = T.Catalogos ?? [];
  const diccionario = T.Diccionario ?? [];

  /* ── Índices por clave primaria ────────────────────────────────────────── */
  for (const i of incidencias) normalizarIncidencia(i);
  const por = {
    donante: indexar(donantes, 'id_donante'),
    producto: indexar(productos, 'id_producto'),
    donacion: indexar(donaciones, 'id_donacion'),
    lote: indexar(lotes, 'id_lote'),
    organizacion: indexar(organizaciones, 'id_organizacion'),
    entrega: indexar(entregas, 'id_entrega'),
    detalle: indexar(detalles, 'id_detalle'),
    incidencia: indexar(incidencias, 'id_incidencia'),
  };

  /* ── Índices por clave foránea: la base del recorrido de la cadena ─────── */
  const idx = {
    donacionesPorDonante: agrupar(donaciones, (d) => d.id_donante),
    lotesPorDonacion: agrupar(lotes, (l) => l.id_donacion),
    lotesPorDonante: agrupar(lotes, (l) => l.id_donante),
    lotesPorProducto: agrupar(lotes, (l) => l.id_producto),
    detallesPorLote: agrupar(detalles, (d) => d.id_lote),
    detallesPorEntrega: agrupar(detalles, (d) => d.id_entrega),
    detallesPorDonante: agrupar(detalles, (d) => d.id_donante),
    detallesPorOrganizacion: agrupar(detalles, (d) => d.id_organizacion),
    detallesPorProducto: agrupar(detalles, (d) => d.id_producto),
    entregasPorOrganizacion: agrupar(entregas, (e) => e.id_organizacion),
    incidenciasPorEntidad: agrupar(incidencias, (i) => i.id_entidad),
  };

  /* ── Catálogo de valores admitidos ─────────────────────────────────────── */
  const catalogo = new Map();
  for (const c of catalogos) {
    if (!catalogo.has(c.catalogo)) catalogo.set(c.catalogo, []);
    catalogo.get(c.catalogo).push({ valor: c.codigo_o_valor, descripcion: c.descripcion });
  }
  // El supuesto de ración lo manda el libro cargado, no la constante del código
  const filaRacion = catalogos.find((c) => c.catalogo === 'unidad_racion');
  const kgPorRacion = filaRacion
    ? (Number(String(filaRacion.codigo_o_valor).replace(',', '.').replace(/[^\d.]/g, '')) || KG_POR_RACION)
    : KG_POR_RACION;

  /* ── Derivados por lote ────────────────────────────────────────────────── */
  const hoy = new Date();
  for (const lote of lotes) {
    const recibidos = n(lote.kg_recibidos);
    const aceptados = n(lote.kg_aceptados);
    const distribuidos = n(lote.kg_distribuidos);
    const misDetalles = idx.detallesPorLote.get(lote.id_lote) ?? [];

    // Días en bodega: de la recepción a la primera salida. Si nunca salió, a hoy.
    let primeraSalida = null;
    for (const d of misDetalles) {
      if (esFecha(d.fecha_entrega) && (!primeraSalida || d.fecha_entrega < primeraSalida)) {
        primeraSalida = d.fecha_entrega;
      }
    }
    const diasBodega = diasEntre(lote.fecha_recepcion, primeraSalida ?? hoy);

    const saldo = n(lote.kg_saldo);
    const diasACaducar = diasEntre(hoy, lote.fecha_caducidad_preferente);
    // Solo tiene sentido hablar de riesgo si todavía queda producto por salir
    let riesgo = 'ninguno';
    if (saldo > 0.05 && diasACaducar !== null) {
      if (diasACaducar < 0) riesgo = 'vencido';
      else if (diasACaducar <= 3) riesgo = 'critico';
      else if (diasACaducar <= 7) riesgo = 'proximo';
    }

    adjuntar(lote, {
      merma: recibidos > 0 ? n(lote.kg_descartados) / recibidos : null,
      aprovechamiento: aceptados > 0 ? distribuidos / aceptados : null,
      diasBodega,
      primeraSalida,
      diasACaducar,
      riesgo,
      nLineas: misDetalles.length,
      organizaciones: new Set(misDetalles.map((d) => d.id_organizacion)).size,
      incidencias: (idx.incidenciasPorEntidad.get(lote.id_lote) ?? []).length,
      mes: claveMes(lote.fecha_recepcion),
    });
  }

  /* ── Derivados por donación ────────────────────────────────────────────── */
  for (const don of donaciones) {
    const misLotes = idx.lotesPorDonacion.get(don.id_donacion) ?? [];
    const recibidos = misLotes.reduce((s, l) => s + n(l.kg_recibidos), 0);
    const aceptados = misLotes.reduce((s, l) => s + n(l.kg_aceptados), 0);
    const descartados = misLotes.reduce((s, l) => s + n(l.kg_descartados), 0);
    adjuntar(don, {
      nLotes: misLotes.length,
      kgRecibidos: recibidos,
      kgAceptados: aceptados,
      kgDescartados: descartados,
      kgDistribuidos: misLotes.reduce((s, l) => s + n(l.kg_distribuidos), 0),
      valorRecuperado: misLotes.reduce((s, l) => s + n(l.valor_recuperado_usd), 0),
      merma: recibidos > 0 ? descartados / recibidos : null,
      // Diferencia entre lo que el donante anunció y lo que realmente entró
      desvioDeclarado: esNum(don.kg_declarados) && recibidos > 0 ? recibidos - don.kg_declarados : null,
      categorias: [...new Set(misLotes.map((l) => l.categoria).filter(Boolean))],
      incidencias: (idx.incidenciasPorEntidad.get(don.id_donacion) ?? []).length,
      mes: claveMes(don.fecha_recepcion),
    });
  }

  /* ── Derivados por entrega ─────────────────────────────────────────────── */
  for (const ent of entregas) {
    const misLineas = idx.detallesPorEntrega.get(ent.id_entrega) ?? [];
    adjuntar(ent, {
      nLineas: misLineas.length,
      donantes: [...new Set(misLineas.map((d) => d.id_donante).filter(Boolean))],
      categorias: [...new Set(misLineas.map((d) => d.categoria).filter(Boolean))],
      lotes: misLineas.map((d) => d.id_lote),
      incidencias: (idx.incidenciasPorEntidad.get(ent.id_entrega) ?? []).length,
      mes: claveMes(ent.fecha_entrega),
    });
  }

  /* ── Totales por benefactor ────────────────────────────────────────────── */
  for (const d of donantes) {
    const t = nuevoTotal();
    const misDonaciones = idx.donacionesPorDonante.get(d.id_donante) ?? [];
    const misLotes = idx.lotesPorDonante.get(d.id_donante) ?? [];
    const misLineas = idx.detallesPorDonante.get(d.id_donante) ?? [];

    t.donaciones = misDonaciones.length;
    t.lotes = misLotes.length;
    t.lineas = misLineas.length;

    for (const don of misDonaciones) ampliarRango(t, don.fecha_recepcion);
    for (const l of misLotes) {
      t.kgRecibidos += n(l.kg_recibidos);
      t.kgAceptados += n(l.kg_aceptados);
      t.kgDescartados += n(l.kg_descartados);
      t.kgDistribuidos += n(l.kg_distribuidos);
      t.kgSaldo += n(l.kg_saldo);
      t.valorRecuperado += n(l.valor_recuperado_usd);
      t.incidencias += l._d.incidencias;
    }
    const entregasTocadas = new Set();
    const orgsAlcanzadas = new Set();
    for (const li of misLineas) {
      t.kgEntregados += n(li.kg_entregados);
      t.valorEntregado += n(li.valor_entregado_usd);
      t.raciones += n(li.raciones_estimadas);
      entregasTocadas.add(li.id_entrega);
      if (li.id_organizacion) orgsAlcanzadas.add(li.id_organizacion);
    }
    t.entregas = entregasTocadas.size;
    t.organizaciones = orgsAlcanzadas.size;
    /* No sumamos `personas_alcanzadas_estimadas` de cada entrega porque
       contaría varias veces a la misma persona. Pero la alternativa tampoco es
       un recuento de personas servidas: es la población que declaran atender
       las organizaciones alcanzadas. Se nombra así en la interfaz para no
       atribuir a un benefactor una cobertura que no financió por completo. */
    t.personas = [...orgsAlcanzadas].reduce(
      (s, id) => s + n(por.organizacion.get(id)?.beneficiarios_estimados), 0,
    );
    t.categorias = [...new Set(misLotes.map((l) => l.categoria).filter(Boolean))];
    t.productos = new Set(misLotes.map((l) => l.id_producto)).size;

    adjuntar(d, cerrarTotal(t));
  }

  /* ── Totales por organización receptora ────────────────────────────────── */
  for (const o of organizaciones) {
    const t = nuevoTotal();
    const misEntregas = idx.entregasPorOrganizacion.get(o.id_organizacion) ?? [];
    const misLineas = idx.detallesPorOrganizacion.get(o.id_organizacion) ?? [];

    t.entregas = misEntregas.length;
    t.lineas = misLineas.length;
    for (const e of misEntregas) {
      t.kgEntregados += n(e.kg_entregados);
      t.valorEntregado += n(e.valor_entregado_usd);
      t.raciones += n(e.raciones_estimadas);
      t.personas += n(e.personas_alcanzadas_estimadas);
      t.incidencias += e._d.incidencias;
      ampliarRango(t, e.fecha_entrega);
    }
    t.donantes = new Set(misLineas.map((l) => l.id_donante).filter(Boolean)).size;
    t.categorias = [...new Set(misLineas.map((l) => l.categoria).filter(Boolean))];
    t.cobertura = esNum(o.beneficiarios_estimados) && o.beneficiarios_estimados > 0
      ? t.raciones / o.beneficiarios_estimados
      : null;

    adjuntar(o, cerrarTotal(t));
  }

  /* ── Totales por producto ──────────────────────────────────────────────── */
  for (const p of productos) {
    const misLotes = idx.lotesPorProducto.get(p.id_producto) ?? [];
    const misLineas = idx.detallesPorProducto.get(p.id_producto) ?? [];
    const recibidos = misLotes.reduce((s, l) => s + n(l.kg_recibidos), 0);
    const descartados = misLotes.reduce((s, l) => s + n(l.kg_descartados), 0);
    adjuntar(p, {
      nLotes: misLotes.length,
      kgRecibidos: recibidos,
      kgAceptados: misLotes.reduce((s, l) => s + n(l.kg_aceptados), 0),
      kgDescartados: descartados,
      kgDistribuidos: misLotes.reduce((s, l) => s + n(l.kg_distribuidos), 0),
      kgSaldo: misLotes.reduce((s, l) => s + n(l.kg_saldo), 0),
      valorRecuperado: misLotes.reduce((s, l) => s + n(l.valor_recuperado_usd), 0),
      merma: recibidos > 0 ? descartados / recibidos : null,
      raciones: misLineas.reduce((s, d) => s + n(d.raciones_estimadas), 0),
      donantes: new Set(misLotes.map((l) => l.id_donante)).size,
    });
  }

  /* ── Totales globales ──────────────────────────────────────────────────── */
  const global = nuevoTotal();
  global.donaciones = donaciones.length;
  global.lotes = lotes.length;
  global.entregas = entregas.length;
  global.lineas = detalles.length;
  global.benefactores = donantes.length;
  global.organizaciones = organizaciones.length;
  global.productos = productos.length;
  global.incidencias = incidencias.length;
  for (const l of lotes) {
    global.kgRecibidos += n(l.kg_recibidos);
    global.kgAceptados += n(l.kg_aceptados);
    global.kgDescartados += n(l.kg_descartados);
    global.kgDistribuidos += n(l.kg_distribuidos);
    global.kgSaldo += n(l.kg_saldo);
    global.valorRecuperado += n(l.valor_recuperado_usd);
    ampliarRango(global, l.fecha_recepcion);
  }
  for (const e of entregas) {
    global.kgEntregados += n(e.kg_entregados);
    global.valorEntregado += n(e.valor_entregado_usd);
    global.raciones += n(e.raciones_estimadas);
    global.personas += n(e.personas_alcanzadas_estimadas);
    ampliarRango(global, e.fecha_entrega);
  }
  global.incidenciasAbiertas = incidencias.filter((i) => i.estado_incidencia === 'En seguimiento').length;
  // Se separan dos situaciones que no piden la misma acción: lo que aún se
  // puede colocar a tiempo y lo que ya quedó fuera de su fecha preferente.
  // Mezclarlas en un solo "en riesgo" produce una alarma que nadie atiende.
  const porVencer = lotes.filter((l) => l._d.riesgo === 'critico' || l._d.riesgo === 'proximo');
  const vencidos = lotes.filter((l) => l._d.riesgo === 'vencido');
  global.lotesPorVencer = porVencer.length;
  global.kgPorVencer = porVencer.reduce((s, l) => s + n(l.kg_saldo), 0);
  global.lotesSaldoVencido = vencidos.length;
  global.kgSaldoVencido = vencidos.reduce((s, l) => s + n(l.kg_saldo), 0);
  cerrarTotal(global);

  /* ── Meses cubiertos, ordenados ────────────────────────────────────────── */
  const meses = [...new Set([
    ...lotes.map((l) => l._d.mes),
    ...entregas.map((e) => e._d.mes),
  ].filter(Boolean))].sort();

  return {
    tablas: {
      Donantes: donantes, Productos: productos, Donaciones: donaciones, Lotes: lotes,
      Organizaciones: organizaciones, Entregas: entregas, Detalle_entregas: detalles,
      Incidencias: incidencias, Catalogos: catalogos, Diccionario: diccionario,
    },
    eventos: lectura.eventos ?? [],
    por,
    idx,
    catalogo,
    diccionario,
    global,
    meses,
    kgPorRacion,
    kgCo2ePorKg: KG_CO2E_POR_KG,
    meta: {
      archivo: lectura.archivo,
      hojasReconocidas: lectura.hojasReconocidas,
      hojasDesconocidas: lectura.hojasDesconocidas,
      acta,
      construidoEn: new Date(),
      duracionMs: Math.round(performance.now() - t0),
    },
  };
}

/** Devuelve la fila y la tabla a la que pertenece un identificador cualquiera. */
export function buscarPorId(store, id) {
  const clave = String(id ?? '').trim();
  if (!clave) return null;
  const rutas = [
    ['Lotes', store.por.lote], ['Donaciones', store.por.donacion], ['Donantes', store.por.donante],
    ['Entregas', store.por.entrega], ['Organizaciones', store.por.organizacion],
    ['Detalle_entregas', store.por.detalle], ['Productos', store.por.producto],
    ['Incidencias', store.por.incidencia],
  ];
  for (const [tabla, mapa] of rutas) {
    const fila = mapa.get(clave);
    if (fila) return { tabla, fila, meta: TABLAS[tabla] };
  }
  // Los comprobantes y actas no son clave primaria pero la gente los teclea igual
  const porActa = store.tablas.Donaciones.find((d) => d.numero_acta === clave);
  if (porActa) return { tabla: 'Donaciones', fila: porActa, meta: TABLAS.Donaciones, via: 'numero_acta' };
  const porComprobante = store.tablas.Entregas.find((e) => e.numero_comprobante === clave);
  if (porComprobante) return { tabla: 'Entregas', fila: porComprobante, meta: TABLAS.Entregas, via: 'numero_comprobante' };
  const porLoteOrigen = store.tablas.Lotes.find((l) => l.lote_origen === clave);
  if (porLoteOrigen) return { tabla: 'Lotes', fila: porLoteOrigen, meta: TABLAS.Lotes, via: 'lote_origen' };
  return null;
}
