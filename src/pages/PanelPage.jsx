import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { FlujoTrabajo } from '../components/FlujoTrabajo.jsx';
import { useDatos } from '../state/DatosProvider.jsx';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Medidor, Sello, Aviso } from '../components/ui.jsx';
import { Kpi, Variacion } from '../components/Kpi.jsx';
import { SerieTemporal, BarrasApiladas, Leyenda, colorSlot } from '../components/Graficos.jsx';
import { CajonProcedencia } from '../components/CajonProcedencia.jsx';
import { useProcedencia } from '../hooks/useProcedencia.js';
import { useStore } from '../state/DatosProvider.jsx';
import { agregar, serieMensual, top, topConOtros, variacion, MEDIDAS_DETALLE, MEDIDAS_LOTE, INDICADORES } from '../lib/metrics/aggregate.js';
import { claveMes, etiquetaMes, kg, num } from '../lib/format.js';

/**
 * Panel general.
 *
 * Responde tres preguntas en este orden: cuánto se rescató, a dónde fue y qué
 * está en riesgo. Toda cifra agregada es pulsable y abre las filas que la
 * componen, de modo que el panel no pide que se le crea nada.
 */
export function PanelPage() {
  const store = useStore();
  const { reportesAutomaticos } = useDatos();
  const proc = useProcedencia();
  const g = store.global;

  const { serieFlujo, serieCategorias, categorias, rankBenefactores, rankOrganizaciones, rankProductos, alertas } = useMemo(() => {
    const meses = store.meses;

    // Entrada y salida en el mismo eje: comparten unidad, así que comparten
    // gráfico. Si tuvieran unidades distintas serían dos gráficos.
    const recepcion = serieMensual(store.tablas.Lotes, 'fecha_recepcion', MEDIDAS_LOTE, meses);
    const salida = serieMensual(store.tablas.Detalle_entregas, 'fecha_entrega', MEDIDAS_DETALLE, meses);
    const flujo = meses.map((m, i) => ({
      clave: m,
      etiqueta: etiquetaMes(m),
      kgAceptados: recepcion[i]?.kgAceptados ?? 0,
      kgEntregados: salida[i]?.kgEntregados ?? 0,
      raciones: salida[i]?.raciones ?? 0,
      _filasRecepcion: recepcion[i]?._filas ?? [],
      _filasSalida: salida[i]?._filas ?? [],
    }));

    // Composición mensual por categoría, plegando la cola en "Otras"
    const porCategoria = agregar(store.tablas.Detalle_entregas, { clave: (d) => d.categoria, sumas: MEDIDAS_DETALLE });
    const principales = topConOtros(porCategoria, 'kgEntregados', 5, 'Otras').map((c) => c.clave);
    const mapaCat = new Map(porCategoria.map((c) => [c.clave, c]));
    const catsVisibles = principales.filter((c) => c !== '__otros__');

    // Pivote mes × categoría: se inicializan todos los meses en cero para que
    // el apilado no tenga huecos, y luego se acumula en una sola pasada.
    const apiladas = meses.map((m) => {
      const fila = { clave: m, etiqueta: etiquetaMes(m), Otras: 0 };
      for (const c of catsVisibles) fila[c] = 0;
      return fila;
    });
    const porClave = new Map(apiladas.map((a) => [a.clave, a]));
    for (const d of store.tablas.Detalle_entregas) {
      const f = d.fecha_entrega;
      if (!(f instanceof Date)) continue;
      const clave = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}`;
      const fila = porClave.get(clave);
      if (!fila) continue;
      const cat = catsVisibles.includes(d.categoria) ? d.categoria : 'Otras';
      fila[cat] = (fila[cat] ?? 0) + (d.kg_entregados ?? 0);
    }
    const seriesCat = [...catsVisibles, ...(mapaCat.size > catsVisibles.length ? ['Otras'] : [])]
      .map((c, i) => ({ clave: c, label: c, color: colorSlot(i) }));

    const benef = top(
      agregar(store.tablas.Detalle_entregas, {
        clave: (d) => d.id_donante,
        etiqueta: (d) => store.por.donante.get(d.id_donante)?.nombre_organizacion ?? d.id_donante,
        sumas: MEDIDAS_DETALLE,
      }), 'kgEntregados', 8);

    const orgs = top(
      agregar(store.tablas.Detalle_entregas, {
        clave: (d) => d.id_organizacion,
        etiqueta: (d) => store.por.organizacion.get(d.id_organizacion)?.nombre_organizacion ?? d.id_organizacion,
        sumas: MEDIDAS_DETALLE,
      }), 'kgEntregados', 8);

    const prods = top(
      agregar(store.tablas.Detalle_entregas, {
        clave: (d) => d.id_producto,
        etiqueta: (d) => store.por.producto.get(d.id_producto)?.producto ?? d.id_producto,
        sumas: MEDIDAS_DETALLE,
      }), 'kgEntregados', 8);

    const lotesVencidos = store.tablas.Lotes.filter((l) => l._d.riesgo === 'vencido');
    const lotesPorVencer = store.tablas.Lotes.filter((l) => l._d.riesgo === 'critico' || l._d.riesgo === 'proximo');
    const incidenciasAbiertas = store.tablas.Incidencias.filter((i) => i.estado_incidencia === 'En seguimiento');

    return {
      serieFlujo: flujo,
      serieCategorias: apiladas,
      categorias: seriesCat,
      rankBenefactores: benef,
      rankOrganizaciones: orgs,
      rankProductos: prods,
      alertas: { lotesVencidos, lotesPorVencer, incidenciasAbiertas },
    };
  }, [store]);

  // El último mes del conjunto puede estar en curso. Comparar contra un mes
  // incompleto produce una caída espectacular que no significa nada, así que
  // la variación se calcula entre meses cerrados y se dice cuáles son.
  const mesEnCurso = claveMes(new Date());
  const serieCerrada = serieFlujo.filter((p) => p.clave !== mesEnCurso);
  const hayMesParcial = serieCerrada.length !== serieFlujo.length;
  const serieVariacion = hayMesParcial && serieCerrada.length >= 2 ? serieCerrada : serieFlujo;
  const varKg = variacion(serieVariacion, 'kgEntregados');
  const notaVariacion = hayMesParcial && serieCerrada.length >= 2
    ? `${etiquetaMes(serieVariacion.at(-1).clave)} frente a ${etiquetaMes(serieVariacion.at(-2).clave)}`
    : 'frente al mes anterior';
  const maxBenef = rankBenefactores[0]?.kgEntregados ?? 0;
  const maxOrg = rankOrganizaciones[0]?.kgEntregados ?? 0;
  const maxProd = rankProductos[0]?.kgEntregados ?? 0;
  const acta = store.meta.acta;

  return (
    <>
      <Cabecera
        titulo="Resumen de operación"
        sub={`Operación de ${etiquetaMes(store.meses[0])} a ${etiquetaMes(store.meses.at(-1))}. Consulta el impacto y sigue cada aporte hasta su destino.`}
      >
        <Link className="btn btn-sec" to="/ingesta">
          <Icono nombre="ingesta" />
          Cargar datos
        </Link>
        <Link className="btn btn-primario" to="/reportes">
          <Icono nombre="reporte" />
          Ver informes
        </Link>
      </Cabecera>

      <section className="impact-hero">
        <div><span className="hero-kicker">BANCO DE ALIMENTOS IMBABURA · TRAZABILIDAD</span>
          <h2>Del ingreso a la entrega.<br />Cada lote tiene un recorrido.</h2>
          <p>Consulta el origen y destino de los alimentos, confirma sus puntos de control con QR y revisa los informes que se actualizan con los datos.</p>
          <Link className="btn hero-button" to="/trazabilidad">Abrir trazabilidad <Icono nombre="derecha" /></Link>
        </div>
        <div className="hero-total"><Icono nombre="reporte" tam={28} /><strong>{reportesAutomaticos.length}</strong><span>informes disponibles</span><small>Preparados en esta sesión · sin enviar</small></div>
      </section>
      <FlujoTrabajo />
      <div className="section-heading"><div><span className="eyebrow">EL RESULTADO DE CADA APORTE</span><h2>Impacto del período</h2></div><span className="txt-sm txt-dim">Selecciona una cifra para ver su origen</span></div>
      <div className="pila-16">
        {/* ── Indicadores principales ───────────────────────────────────── */}
        <div className="grid-kpi">
          <Kpi
            label="Kg recuperados"
            valor={g.kgRecibidos}
            tipo="kg"
            unidad="kg"
            nota={`${num(g.donaciones)} recuperaciones · ${num(g.lotes)} lotes`}
            serie={serieFlujo.map((p) => ({ valor: p.kgAceptados }))}
            medidaSerie="valor"
            formula={INDICADORES.kgRecibidos.formula}
            onOrigen={() => proc.abrir('Kg recuperados', store.tablas.Lotes, { formula: INDICADORES.kgRecibidos.formula, tabla: 'Lotes' })}
          />
          <Kpi
            label="Kg distribuidos"
            valor={g.kgDistribuidos}
            tipo="kg"
            unidad="kg"
            nota={<span className="fila" style={{ gap: 6 }}>{notaVariacion} <Variacion valor={varKg} /></span>}
            serie={serieFlujo.map((p) => ({ valor: p.kgEntregados }))}
            medidaSerie="valor"
            formula={INDICADORES.kgDistribuidos.formula}
            onOrigen={() => proc.abrir('Kg distribuidos', store.tablas.Detalle_entregas, { formula: INDICADORES.kgDistribuidos.formula, tabla: 'Detalle_entregas' })}
          />
          <Kpi
            label="Valor recuperado"
            valor={g.valorRecuperado}
            tipo="usd"
            nota="valor referencial, no precio pagado"
            formula={INDICADORES.valorRecuperado.formula}
            onOrigen={() => proc.abrir('Valor recuperado', store.tablas.Lotes, { formula: INDICADORES.valorRecuperado.formula, tabla: 'Lotes' })}
          />
          <Kpi
            label="Raciones estimadas"
            valor={g.raciones}
            tipo="entero"
            nota={`a ${String(store.kgPorRacion).replace('.', ',')} kg por ración`}
            serie={serieFlujo.map((p) => ({ valor: p.raciones }))}
            medidaSerie="valor"
            formula={INDICADORES.raciones.formula}
            onOrigen={() => proc.abrir('Raciones estimadas', store.tablas.Detalle_entregas, { formula: INDICADORES.raciones.formula, tabla: 'Detalle_entregas' })}
          />
        </div>
        <details className="disclosure"><summary>Ver indicadores de operación y sostenibilidad</summary><div className="grid-kpi">
          <Kpi
            label="Merma"
            valor={g.merma}
            tipo="pct"
            nota={`${kg(g.kgDescartados)} kg retirados en control`}
            tono={g.merma > 0.08 ? 'warn' : undefined}
            formula={INDICADORES.merma.formula}
            onOrigen={() => proc.abrir('Merma', store.tablas.Lotes.filter((l) => (l.kg_descartados ?? 0) > 0), { formula: INDICADORES.merma.formula, tabla: 'Lotes' })}
          />
          <Kpi
            label="Aprovechamiento"
            valor={g.aprovechamiento}
            tipo="pct"
            nota={`${kg(g.kgSaldo)} kg todavía en bodega`}
            formula={INDICADORES.aprovechamiento.formula}
            onOrigen={() => proc.abrir('Aprovechamiento', store.tablas.Lotes, { formula: INDICADORES.aprovechamiento.formula, tabla: 'Lotes' })}
          />
          <Kpi
            label="Organizaciones alcanzadas"
            valor={g.organizaciones}
            tipo="entero"
            nota={`${num(g.entregas)} entregas con comprobante`}
            onOrigen={() => proc.abrir('Organizaciones receptoras', store.tablas.Organizaciones, { tabla: 'Organizaciones' })}
          />
          <Kpi
            label="CO₂e evitado"
            valor={g.co2Evitado}
            tipo="entero"
            unidad="kg"
            nota="estimación divulgativa, no medición"
            formula={INDICADORES.co2Evitado.formula}
          />
        </div>

        </details>
        {/* ── Alertas operativas ────────────────────────────────────────── */}
        {alertas.lotesPorVencer.length || alertas.incidenciasAbiertas.length || g.kgSaldoVencido > 0 ? (
          <div className="grid-3">
            {alertas.lotesPorVencer.length ? (
              <Aviso tono="warn" titulo={`${alertas.lotesPorVencer.length} lotes por vencer`}>
                {kg(g.kgPorVencer)} kg con saldo y fecha preferente dentro de 7 días.{' '}
                <Link to="/lotes">Ver lotes</Link>
              </Aviso>
            ) : null}
            {g.kgSaldoVencido > 0 ? (
              <Aviso tono="danger" titulo={`${kg(g.kgSaldoVencido)} kg de saldo fuera de fecha`}>
                Repartidos en {num(g.lotesSaldoVencido)} lotes que superaron su fecha preferente sin distribuirse por completo.
              </Aviso>
            ) : null}
            {alertas.incidenciasAbiertas.length ? (
              <Aviso tono="info" titulo={`${alertas.incidenciasAbiertas.length} incidencias en seguimiento`}>
                Pendientes de cierre en control de calidad.{' '}
                <Link to="/incidencias">Ver incidencias</Link>
              </Aviso>
            ) : null}
          </div>
        ) : null}

        {/* ── Flujo mensual ─────────────────────────────────────────────── */}
        <Tarjeta
          titulo="Entrada y salida mes a mes"
          sub="Ambas series están en kilogramos, por eso comparten un solo eje. La distancia entre las dos líneas es el inventario que queda en bodega."
          acciones={<Leyenda series={[
            { clave: 'kgAceptados', label: 'Kg aceptados en recepción', color: colorSlot(0) },
            { clave: 'kgEntregados', label: 'Kg entregados a organizaciones', color: colorSlot(1) },
          ]} />}
        >
          <SerieTemporal
            datos={serieFlujo}
            series={[
              { clave: 'kgAceptados', label: 'Kg aceptados', color: colorSlot(0) },
              { clave: 'kgEntregados', label: 'Kg entregados', color: colorSlot(1) },
            ]}
            alto={240}
            tipo="kg"
          />
        </Tarjeta>

        <div className="grid-2">
          <Tarjeta
            titulo="Composición de lo entregado"
            sub="Kilogramos por categoría de alimento en cada mes."
          >
            <BarrasApiladas datos={serieCategorias} series={categorias} alto={230} tipo="kg" />
          </Tarjeta>

          <Tarjeta
            titulo="Estado de los datos"
            sub="Procedencia y validación del conjunto con el que se calcula todo lo anterior."
          >
            <div className="pila-12">
              <Sello items={[
                { label: 'Archivo', valor: store.meta.archivo.nombre },
                { label: 'Filas', valor: num(Object.values(store.tablas).reduce((s, t) => s + t.length, 0)) },
                { label: 'Hojas', valor: `${store.meta.hojasReconocidas.length} reconocidas` },
                { label: 'Comprobaciones', valor: `${acta.comprobaciones.length} ejecutadas` },
                { label: 'Resultado', valor: acta.ok ? 'Sin errores' : `${acta.errores} errores`, color: acta.ok ? 'ok' : 'danger' },
                { label: 'Procesado en', valor: `${acta.duracionMs + store.meta.duracionMs} ms` },
              ]} />
              <p className="txt-sm txt-dim">
                Los datos se leyeron, validaron y modelaron en el navegador al abrir la aplicación.
                No hay cifras precargadas: si el panel muestra contenido es porque el flujo completo funcionó.
              </p>
              <div className="fila-wrap">
                <Link className="btn btn-sec btn-sm" to="/ingesta">
                  <Icono nombre="ingesta" />
                  Ver acta de validación
                </Link>
                <Link className="btn btn-sec btn-sm" to="/auditoria">
                  <Icono nombre="auditoria" />
                  Bitácora
                </Link>
              </div>
            </div>
          </Tarjeta>
        </div>

        {/* ── Rankings ──────────────────────────────────────────────────── */}
        <div className="grid-3">
          <Tarjeta titulo="Benefactores por volumen" sub="Kilogramos trazados hasta una organización receptora.">
            <div className="pila-8">
              {rankBenefactores.map((b) => (
                <Medidor key={b.clave} nombre={b.etiqueta} valor={b.kgEntregados} maximo={maxBenef} a={`/benefactores/${b.clave}`} />
              ))}
            </div>
          </Tarjeta>

          <Tarjeta titulo="Organizaciones receptoras" sub="Kilogramos recibidos en el período completo.">
            <div className="pila-8">
              {rankOrganizaciones.map((o) => (
                <Medidor key={o.clave} nombre={o.etiqueta} valor={o.kgEntregados} maximo={maxOrg} a={`/organizaciones/${o.clave}`} />
              ))}
            </div>
          </Tarjeta>

          <Tarjeta titulo="Productos más distribuidos" sub="Kilogramos entregados por alimento.">
            <div className="pila-8">
              {rankProductos.map((p) => (
                <Medidor key={p.clave} nombre={p.etiqueta} valor={p.kgEntregados} maximo={maxProd} />
              ))}
            </div>
          </Tarjeta>
        </div>

        {/* ── Accesos al flujo ──────────────────────────────────────────── */}
        <div className="grid-3">
          <Link className="link-card" to="/trazabilidad">
            <span className="link-card-icono"><Icono nombre="traza" /></span>
            <span>
              <span className="link-card-titulo">Seguir un alimento</span>
              <span className="link-card-sub">Pega un acta, un comprobante o un lote y ve su recorrido completo</span>
            </span>
          </Link>
          <Link className="link-card" to="/reportes">
            <span className="link-card-icono"><Icono nombre="reporte" /></span>
            <span>
              <span className="link-card-titulo">Generar un reporte</span>
              <span className="link-card-sub">Excel, modelo Power BI, CSV y PDF, sin construirlo a mano</span>
            </span>
          </Link>
          <Link className="link-card" to="/alcance">
            <span className="link-card-icono"><Icono nombre="alcance" /></span>
            <span>
              <span className="link-card-titulo">Qué ve cada destinatario</span>
              <span className="link-card-sub">La matriz de visibilidad por rol, publicada y auditable</span>
            </span>
          </Link>
        </div>
      </div>

      <CajonProcedencia {...proc.props} />
    </>
  );
}
