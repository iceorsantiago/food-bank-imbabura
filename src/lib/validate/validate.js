/**
 * Validación: de filas crudas a un acta verificable.
 *
 * La Fundación necesita poder responder "¿de dónde salió este número?" ante un
 * benefactor. Eso solo es defendible si antes se comprobó que los datos cierran.
 * Este módulo ejecuta 16 comprobaciones agrupadas en cuatro familias:
 *
 *   1. ESTRUCTURA   — están las hojas y las columnas indispensables
 *   2. INTEGRIDAD   — claves únicas y referencias que apuntan a algo existente
 *   3. CONSISTENCIA — los kilos cuadran entre tablas y con sus propios totales
 *   4. COHERENCIA   — las fechas y las magnitudes tienen sentido en el mundo real
 *
 * Un fallo de nivel 'error' impide cargar; uno de nivel 'aviso' se carga pero
 * queda declarado en el sello del reporte, para que nadie lo descubra después.
 */

import { TABLAS, HOJAS_OBLIGATORIAS, KG_POR_RACION } from '../ingest/schema.js';

/** Tolerancia al comparar kilos. Los datos vienen con dos decimales. */
const TOL_KG = 0.05;
/** Tolerancia relativa para valores en dólares, donde el redondeo se acumula. */
const TOL_REL_USD = 0.02;
/** Máximo de filas afectadas que se guardan por comprobación, para no inflar memoria. */
const MAX_MUESTRA = 200;

const esNum = (v) => typeof v === 'number' && Number.isFinite(v);
const esFecha = (v) => v instanceof Date && !Number.isNaN(v.getTime());

/** Acumulador de una comprobación individual. */
function crear(id, familia, titulo, descripcion, nivel = 'error') {
  return { id, familia, titulo, descripcion, nivel, afectadas: [], total: 0 };
}

function marcar(chk, fila, detalle) {
  chk.total++;
  if (chk.afectadas.length < MAX_MUESTRA) {
    chk.afectadas.push({
      hoja: fila?._origen?.hoja ?? '—',
      filaHoja: fila?._origen?.fila ?? null,
      id: fila ? (fila[TABLAS[fila._origen?.tabla]?.pk] ?? '—') : '—',
      detalle,
    });
  }
}

/**
 * Ejecuta el acta completa sobre el resultado de la ingesta.
 *
 * @param {object} lectura  salida de leerLibro()
 * @returns {{
 *   ok: boolean,
 *   errores: number,
 *   avisos: number,
 *   comprobaciones: object[],
 *   conteos: Record<string, number>,
 *   duracionMs: number
 * }}
 */
export function validar(lectura) {
  const t0 = performance.now();
  const T = lectura.tablas;
  const checks = [];
  const add = (c) => { checks.push(c); return c; };

  /* ── 1. ESTRUCTURA ─────────────────────────────────────────────────────── */

  const cHojas = add(crear(
    'estructura.hojas', 'Estructura',
    'Hojas indispensables presentes',
    'Sin estas ocho hojas no existe la cadena benefactor → lote → entrega → organización.',
  ));
  for (const hoja of HOJAS_OBLIGATORIAS) {
    if (!T[hoja] || T[hoja].length === 0) {
      cHojas.total++;
      cHojas.afectadas.push({ hoja, filaHoja: null, id: hoja, detalle: 'Hoja ausente o sin filas de datos.' });
    }
  }

  const cColumnas = add(crear(
    'estructura.columnas', 'Estructura',
    'Columnas obligatorias presentes',
    'Los campos marcados como requeridos en el diccionario deben existir en la hoja.',
  ));
  for (const info of lectura.hojasReconocidas) {
    const requeridosFaltantes = info.columnasFaltantes.filter(
      (campo) => TABLAS[info.tabla].campos.find((c) => c.campo === campo)?.requerido,
    );
    for (const campo of requeridosFaltantes) {
      cColumnas.total++;
      cColumnas.afectadas.push({ hoja: info.hoja, filaHoja: null, id: campo, detalle: `Falta la columna requerida "${campo}".` });
    }
  }

  const cDesconocidas = add(crear(
    'estructura.desconocidas', 'Estructura',
    'Hojas no reconocidas',
    'Hojas del archivo que no corresponden a ninguna tabla del modelo. Se ignoran sin bloquear la carga.',
    'aviso',
  ));
  for (const hoja of lectura.hojasDesconocidas) {
    cDesconocidas.total++;
    cDesconocidas.afectadas.push({ hoja, filaHoja: null, id: hoja, detalle: 'No coincide con ninguna tabla del esquema; se omite.' });
  }

  const cRequeridos = add(crear(
    'estructura.requeridos', 'Estructura',
    'Campos requeridos con valor',
    'Ninguna fila puede entrar al sistema sin su identificador, sus claves foráneas y su fecha principal.',
  ));
  for (const [tabla, filas] of Object.entries(T)) {
    const requeridos = TABLAS[tabla].campos.filter((c) => c.requerido);
    if (!requeridos.length) continue;
    for (const fila of filas) {
      for (const c of requeridos) {
        if (fila[c.campo] === null || fila[c.campo] === undefined) {
          marcar(cRequeridos, fila, `"${c.campo}" está vacío.`);
        }
      }
    }
  }

  /* ── 2. INTEGRIDAD ─────────────────────────────────────────────────────── */

  // Índices de clave primaria: se reutilizan para resolver las foráneas
  const indices = {};
  const cPk = add(crear(
    'integridad.pk', 'Integridad',
    'Identificadores únicos',
    'Un identificador repetido rompe la trazabilidad: el mismo número saldría en dos cadenas distintas.',
  ));
  for (const [tabla, filas] of Object.entries(T)) {
    const pk = TABLAS[tabla].pk;
    if (!pk) continue;
    const vistos = new Set();
    for (const fila of filas) {
      const v = fila[pk];
      if (v === null) continue;
      if (vistos.has(v)) marcar(cPk, fila, `El identificador "${v}" aparece más de una vez.`);
      else vistos.add(v);
    }
    indices[tabla] = vistos;
  }

  const cFk = add(crear(
    'integridad.fk', 'Integridad',
    'Referencias con destino existente',
    'Cada clave foránea debe apuntar a una fila real. Una referencia huérfana es un kilo que no se puede atribuir a nadie.',
  ));
  for (const [tabla, filas] of Object.entries(T)) {
    const fks = TABLAS[tabla].campos.filter((c) => c.fk);
    if (!fks.length) continue;
    for (const fila of filas) {
      for (const c of fks) {
        const v = fila[c.campo];
        if (v === null) continue;
        if (!indices[c.fk]?.has(v)) {
          marcar(cFk, fila, `${c.campo} = "${v}" no existe en ${c.fk}.`);
        }
      }
    }
  }

  const cIncidencias = add(crear(
    'integridad.incidencias', 'Integridad',
    'Incidencias vinculadas a una entidad real',
    'La incidencia usa una referencia polimórfica (lote, donación o entrega); debe resolverse en la tabla que declara. Se acepta el formato del workbook (tipo_entidad + id_entidad) y el de la DB (id_lote / id_donacion / id_entrega).',
    'aviso',
  ));
  const TIPO_A_TABLA = { Lote: 'Lotes', Donacion: 'Donaciones', Donación: 'Donaciones', Entrega: 'Entregas' };
  const PADRE_A_TABLA = { id_lote: 'Lotes', id_donacion: 'Donaciones', id_entrega: 'Entregas' };
  for (const fila of T.Incidencias ?? []) {
    const padres = ['id_lote', 'id_donacion', 'id_entrega'].filter((k) => fila[k] !== null && fila[k] !== undefined);
    if (padres.length > 0 || fila.tipo_entidad === null || fila.tipo_entidad === undefined) {
      // Formato DB (el que construye el form de ingesta): exactamente un padre, con destino existente.
      if (padres.length !== 1) {
        marcar(cIncidencias, fila, `Debe apuntar a exactamente un padre (lote, donación o entrega), trae ${padres.length}.`);
      }
      for (const k of padres) {
        if (!indices[PADRE_A_TABLA[k]]?.has(fila[k])) {
          marcar(cIncidencias, fila, `${k} "${fila[k]}" no existe en ${PADRE_A_TABLA[k]}.`);
        }
      }
      continue;
    }
    const destino = TIPO_A_TABLA[fila.tipo_entidad];
    if (!destino) {
      marcar(cIncidencias, fila, `Tipo de entidad "${fila.tipo_entidad ?? '—'}" no reconocido.`);
    } else if (fila.id_entidad !== null && !indices[destino]?.has(fila.id_entidad)) {
      marcar(cIncidencias, fila, `${fila.tipo_entidad} "${fila.id_entidad}" no existe en ${destino}.`);
    }
  }

  /* ── 3. CONSISTENCIA DE KILOS ──────────────────────────────────────────── */

  const cBalanceLote = add(crear(
    'consistencia.balance_lote', 'Consistencia',
    'Balance de cada lote: recibidos = aceptados + descartados',
    'Si el balance no cierra, el porcentaje de merma que se reporta al benefactor no es defendible.',
  ));
  for (const lote of T.Lotes ?? []) {
    const { kg_recibidos: r, kg_aceptados: a, kg_descartados: d } = lote;
    if (!esNum(r) || !esNum(a) || !esNum(d)) continue;
    const dif = r - (a + d);
    if (Math.abs(dif) > TOL_KG) {
      marcar(cBalanceLote, lote, `Descuadre de ${dif.toFixed(2)} kg (recibidos ${r} ≠ aceptados ${a} + descartados ${d}).`);
    }
  }

  const cSaldo = add(crear(
    'consistencia.saldo', 'Consistencia',
    'Saldo de bodega: aceptados − distribuidos = saldo',
    'El saldo es lo que la Fundación declara tener disponible. Debe derivarse, no afirmarse.',
  ));
  for (const lote of T.Lotes ?? []) {
    const { kg_aceptados: a, kg_distribuidos: dis, kg_saldo: s } = lote;
    if (!esNum(a) || !esNum(dis) || !esNum(s)) continue;
    if (Math.abs(a - dis - s) > TOL_KG) {
      marcar(cSaldo, lote, `Saldo declarado ${s} kg; derivado ${(a - dis).toFixed(2)} kg.`);
    }
    if (dis - a > TOL_KG) {
      marcar(cSaldo, lote, `Se distribuyeron ${dis} kg de un lote con solo ${a} kg aceptados.`);
    }
  }

  // El corazón de la trazabilidad: lo que sale por el detalle debe coincidir
  // con lo que el lote declara haber distribuido.
  const cTrazaLote = add(crear(
    'consistencia.traza_lote', 'Consistencia',
    'Lo entregado desde cada lote coincide con lo que el lote declara',
    'Es la comprobación que sostiene todo el sistema: sin ella, no se puede afirmar a qué comedor llegó un kilo concreto.',
  ));
  const porLote = new Map();
  for (const det of T.Detalle_entregas ?? []) {
    if (det.id_lote === null || !esNum(det.kg_entregados)) continue;
    porLote.set(det.id_lote, (porLote.get(det.id_lote) ?? 0) + det.kg_entregados);
  }
  for (const lote of T.Lotes ?? []) {
    const declarado = lote.kg_distribuidos;
    if (!esNum(declarado)) continue;
    const sumado = porLote.get(lote.id_lote) ?? 0;
    if (Math.abs(declarado - sumado) > TOL_KG) {
      marcar(cTrazaLote, lote, `El lote declara ${declarado} kg distribuidos; el detalle de entregas suma ${sumado.toFixed(2)} kg.`);
    }
  }

  const cTrazaEntrega = add(crear(
    'consistencia.traza_entrega', 'Consistencia',
    'El total de cada entrega coincide con la suma de sus líneas',
    'La cabecera de entrega y su detalle deben contar la misma historia; si no, el comprobante no respalda el reporte.',
  ));
  const porEntrega = new Map();
  for (const det of T.Detalle_entregas ?? []) {
    if (det.id_entrega === null || !esNum(det.kg_entregados)) continue;
    porEntrega.set(det.id_entrega, (porEntrega.get(det.id_entrega) ?? 0) + det.kg_entregados);
  }
  for (const ent of T.Entregas ?? []) {
    const declarado = ent.kg_entregados;
    if (!esNum(declarado)) continue;
    const sumado = porEntrega.get(ent.id_entrega) ?? 0;
    if (Math.abs(declarado - sumado) > TOL_KG) {
      marcar(cTrazaEntrega, ent, `La entrega declara ${declarado} kg; sus líneas suman ${sumado.toFixed(2)} kg.`);
    }
  }

  const cValor = add(crear(
    'consistencia.valor', 'Consistencia',
    'Valor recuperado = kg aceptados × valor referencial',
    'El valor en dólares es la cifra más sensible del reporte a un benefactor; debe ser reproducible con una multiplicación.',
    'aviso',
  ));
  for (const lote of T.Lotes ?? []) {
    const { kg_aceptados: a, valor_referencial_usd_kg: p, valor_recuperado_usd: v } = lote;
    if (!esNum(a) || !esNum(p) || !esNum(v)) continue;
    const esperado = a * p;
    if (Math.abs(v - esperado) > Math.max(0.05, esperado * TOL_REL_USD)) {
      marcar(cValor, lote, `Valor declarado ${v.toFixed(2)} USD; calculado ${esperado.toFixed(2)} USD.`);
    }
  }

  const cRaciones = add(crear(
    'consistencia.raciones', 'Consistencia',
    `Raciones = kg ÷ ${KG_POR_RACION.toString().replace('.', ',')}`,
    'La ración es el dato que más se cita públicamente. Se verifica contra el supuesto declarado en la hoja Catálogos.',
    'aviso',
  ));
  for (const det of T.Detalle_entregas ?? []) {
    const { kg_entregados: k, raciones_estimadas: r } = det;
    if (!esNum(k) || !esNum(r)) continue;
    const esperado = Math.round(k / KG_POR_RACION);
    if (Math.abs(r - esperado) > 1) {
      marcar(cRaciones, det, `Declara ${r} raciones; con ${k} kg corresponden ${esperado}.`);
    }
  }

  /* ── 4. COHERENCIA CON EL MUNDO REAL ───────────────────────────────────── */

  const cFechasDonacion = add(crear(
    'coherencia.fechas_donacion', 'Coherencia',
    'Cronología de la donación: registro ≤ retiro ≤ recepción',
    'Una recepción anterior al retiro indica un error de captura que arrastraría el reporte a un período equivocado.',
    'aviso',
  ));
  for (const don of T.Donaciones ?? []) {
    const { fecha_registro: reg, fecha_retiro: ret, fecha_recepcion: rec } = don;
    if (esFecha(reg) && esFecha(ret) && ret < reg) marcar(cFechasDonacion, don, 'El retiro es anterior al registro.');
    if (esFecha(ret) && esFecha(rec) && rec < ret) marcar(cFechasDonacion, don, 'La recepción es anterior al retiro.');
  }

  const cEntregaAntes = add(crear(
    'coherencia.entrega_antes', 'Coherencia',
    'Ninguna entrega es anterior a la recepción de su lote',
    'No se puede entregar un alimento antes de haberlo recibido. Es la prueba temporal de la cadena.',
  ));
  const fechaLote = new Map((T.Lotes ?? []).map((l) => [l.id_lote, l.fecha_recepcion]));
  for (const det of T.Detalle_entregas ?? []) {
    const fr = fechaLote.get(det.id_lote);
    if (esFecha(fr) && esFecha(det.fecha_entrega) && det.fecha_entrega < fr) {
      marcar(cEntregaAntes, det, `Entrega el ${det.fecha_entrega.toLocaleDateString('es-EC')} de un lote recibido el ${fr.toLocaleDateString('es-EC')}.`);
    }
  }

  const cCaducidad = add(crear(
    'coherencia.caducidad', 'Coherencia',
    'Entregas dentro de la fecha preferente del lote',
    'Entregar después de la fecha preferente no invalida el dato, pero debe quedar registrado por seguridad alimentaria.',
    'aviso',
  ));
  const caducidadLote = new Map((T.Lotes ?? []).map((l) => [l.id_lote, l.fecha_caducidad_preferente]));
  for (const det of T.Detalle_entregas ?? []) {
    const fc = caducidadLote.get(det.id_lote);
    if (esFecha(fc) && esFecha(det.fecha_entrega) && det.fecha_entrega > fc) {
      marcar(cCaducidad, det, `Entregado el ${det.fecha_entrega.toLocaleDateString('es-EC')}, tras la fecha preferente ${fc.toLocaleDateString('es-EC')}.`);
    }
  }

  const cCadenaFrio = add(crear(
    'coherencia.cadena_frio', 'Coherencia',
    'Temperatura de recepción compatible con el producto',
    'Los productos refrigerados deben recibirse entre 0 y 10 °C. Fuera de ese rango se exige una incidencia que lo respalde.',
    'aviso',
  ));
  const almacenamiento = new Map((T.Productos ?? []).map((p) => [p.id_producto, p.tipo_almacenamiento]));
  for (const lote of T.Lotes ?? []) {
    const tipo = almacenamiento.get(lote.id_producto);
    const t = lote.temperatura_recepcion_c;
    if (!esNum(t)) continue;
    if ((tipo === 'Refrigerado' || tipo === 'Congelado') && (t < 0 || t > 10)) {
      marcar(cCadenaFrio, lote, `${tipo}: recibido a ${t} °C, fuera del rango 0–10 °C.`);
    }
  }

  const cMagnitudes = add(crear(
    'coherencia.magnitudes', 'Coherencia',
    'Magnitudes dentro de rango plausible',
    'Pesos negativos o merma total apuntan a un error de captura, no a un hecho operativo.',
  ));
  for (const lote of T.Lotes ?? []) {
    for (const campo of ['kg_recibidos', 'kg_aceptados', 'kg_descartados', 'kg_distribuidos', 'kg_saldo']) {
      const v = lote[campo];
      if (esNum(v) && v < -TOL_KG) marcar(cMagnitudes, lote, `"${campo}" es negativo (${v}).`);
    }
    if (esNum(lote.kg_recibidos) && lote.kg_recibidos > 0 && lote.kg_aceptados === 0) {
      marcar(cMagnitudes, lote, `Se recibieron ${lote.kg_recibidos} kg y no se aceptó ninguno.`);
    }
  }

  const cHuerfanos = add(crear(
    'coherencia.sin_lotes', 'Coherencia',
    'Cada donación tiene al menos un lote',
    'Una donación sin lotes es una recepción registrada que nunca se detalló: no puede aparecer en ningún reporte.',
    'aviso',
  ));
  const lotesPorDonacion = new Set((T.Lotes ?? []).map((l) => l.id_donacion));
  for (const don of T.Donaciones ?? []) {
    if (!lotesPorDonacion.has(don.id_donacion)) {
      marcar(cHuerfanos, don, 'La donación no tiene ningún lote asociado.');
    }
  }

  /* ── Cierre del acta ───────────────────────────────────────────────────── */

  for (const c of checks) c.estado = c.total === 0 ? 'ok' : c.nivel;

  const errores = checks.filter((c) => c.estado === 'error').reduce((s, c) => s + c.total, 0);
  const avisos = checks.filter((c) => c.estado === 'aviso').reduce((s, c) => s + c.total, 0);

  const conteos = {};
  for (const [tabla, filas] of Object.entries(T)) conteos[tabla] = filas.length;

  return {
    ok: errores === 0,
    errores,
    avisos,
    comprobaciones: checks,
    conteos,
    duracionMs: Math.round(performance.now() - t0),
  };
}

/** Agrupa el acta por familia, que es como se presenta en pantalla. */
export function porFamilia(acta) {
  const mapa = new Map();
  for (const c of acta.comprobaciones) {
    if (!mapa.has(c.familia)) mapa.set(c.familia, []);
    mapa.get(c.familia).push(c);
  }
  return [...mapa.entries()].map(([familia, comprobaciones]) => ({
    familia,
    comprobaciones,
    errores: comprobaciones.filter((c) => c.estado === 'error').length,
    avisos: comprobaciones.filter((c) => c.estado === 'aviso').length,
  }));
}
