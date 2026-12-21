import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Vacio, Medidor, Defs, IdTrazable, Valor, Aviso } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { SerieTemporal, Anillo, colorSlot } from '../components/Graficos.jsx';
import { CadenaResumen } from '../components/Cadena.jsx';
import { CajonProcedencia } from '../components/CajonProcedencia.jsx';
import { useProcedencia } from '../hooks/useProcedencia.js';
import { useStore } from '../state/DatosProvider.jsx';
import { construirCadena, repartoPorOrganizacion, repartoPorProducto } from '../lib/trace/chain.js';
import { serieMensual, MEDIDAS_DETALLE, MEDIDAS_LOTE, INDICADORES } from '../lib/metrics/aggregate.js';
import { etiquetaMes, fechaCorta, kg, num } from '../lib/format.js';

/**
 * Ficha de un benefactor.
 *
 * Es la vista interna equivalente al informe que se le envía: las mismas
 * cifras, calculadas con el mismo motor, pero con el contexto operativo que la
 * Fundación sí puede ver. Desde aquí se emite su informe y se abre el enlace
 * que él recibiría.
 */
export function BenefactorDetallePage() {
  const { id } = useParams();
  const store = useStore();
  const proc = useProcedencia();

  const donante = store.por.donante.get(id);

  const datos = useMemo(() => {
    if (!donante) return null;
    const lotes = store.idx.lotesPorDonante.get(id) ?? [];
    const donaciones = store.idx.donacionesPorDonante.get(id) ?? [];
    const detalles = store.idx.detallesPorDonante.get(id) ?? [];

    const recepcion = serieMensual(lotes, 'fecha_recepcion', MEDIDAS_LOTE, store.meses);
    const salida = serieMensual(detalles, 'fecha_entrega', MEDIDAS_DETALLE, store.meses);
    const serie = store.meses.map((m, i) => ({
      clave: m,
      etiqueta: etiquetaMes(m),
      kgAceptados: recepcion[i]?.kgAceptados ?? 0,
      kgEntregados: salida[i]?.kgEntregados ?? 0,
    }));

    return {
      lotes,
      donaciones,
      detalles,
      serie,
      reparto: repartoPorOrganizacion(store, detalles),
      productos: repartoPorProducto(store, detalles),
      cadena: detalles.length || lotes.length ? construirCadena(store, id) : null,
    };
  }, [store, id, donante]);

  if (!donante) {
    return (
      <>
        <Cabecera titulo="Benefactor no encontrado" volver={{ a: '/benefactores', label: 'Benefactores' }} />
        <Tarjeta>
          <Vacio icono="alerta" titulo={`«${id}» no existe`} texto="Revisa el identificador o vuelve al listado." />
        </Tarjeta>
      </>
    );
  }

  const t = donante._d;
  const maxOrg = datos.reparto[0]?.kg ?? 0;
  const maxProd = datos.productos[0]?.kg ?? 0;

  return (
    <>
      <Cabecera
        titulo={donante.nombre_organizacion}
        sub={`${donante.tipo_actor} · ${donante.sector} · ${donante.canton} · ${donante.id_donante}`}
        volver={{ a: '/benefactores', label: 'Benefactores' }}
      >
        <Link className="btn btn-sec" to={`/portal/${donante.id_donante}`}>
          <Icono nombre="externo" />
          Ver su portal
        </Link>
        <Link className="btn btn-primario" to="/reportes">
          <Icono nombre="reporte" />
          Generar su informe
        </Link>
      </Cabecera>

      <div className="pila-16">
        <div className="grid-kpi">
          <Kpi label="Kg recibidos" valor={t.kgRecibidos} tipo="kg" unidad="kg"
            nota={`${num(t.donaciones)} recuperaciones · ${num(t.lotes)} lotes`}
            formula={INDICADORES.kgRecibidos.formula}
            onOrigen={() => proc.abrir('Kg recibidos', datos.lotes, { formula: INDICADORES.kgRecibidos.formula, tabla: 'Lotes' })} />
          <Kpi label="Kg a destino" valor={t.kgEntregados} tipo="kg" unidad="kg"
            nota={`${num(t.organizaciones)} organizaciones alcanzadas`}
            formula={INDICADORES.kgDistribuidos.formula}
            onOrigen={() => proc.abrir('Kg entregados', datos.detalles, { formula: INDICADORES.kgDistribuidos.formula, tabla: 'Detalle_entregas' })} />
          <Kpi label="Valor recuperado" valor={t.valorRecuperado} tipo="usd"
            nota="valor referencial del alimento" formula={INDICADORES.valorRecuperado.formula} />
          <Kpi label="Raciones" valor={t.raciones} tipo="entero"
            nota={`a ${String(store.kgPorRacion).replace('.', ',')} kg por ración`} />
          <Kpi label="Merma" valor={t.merma} tipo="pct"
            tono={t.merma > 0.08 ? 'warn' : undefined}
            nota={`${kg(t.kgDescartados)} kg retirados en control`}
            formula={INDICADORES.merma.formula} />
          <Kpi label="Saldo en bodega" valor={t.kgSaldo} tipo="kg" unidad="kg"
            nota="aceptado y aún sin distribuir" />
        </div>

        {t.kgEntregados <= 0 ? (
          <Aviso tono="warn" titulo="Sin entregas trazadas a destino">
            Este benefactor tiene donaciones registradas, pero ninguna línea de entrega asociada.
            Su informe saldría con la contribución pero sin impacto.
          </Aviso>
        ) : null}

        <div className="grid-detalle">
          <div className="pila-16">
            <Tarjeta
              titulo="Su aporte mes a mes"
              sub="Lo recibido en el centro de acopio frente a lo que salió hacia organizaciones. Ambas series en kilogramos."
            >
              <SerieTemporal
                datos={datos.serie}
                series={[
                  { clave: 'kgAceptados', label: 'Kg aceptados', color: colorSlot(0) },
                  { clave: 'kgEntregados', label: 'Kg entregados', color: colorSlot(1) },
                ]}
                alto={220}
                tipo="kg"
              />
            </Tarjeta>

            {datos.reparto.length ? (
              <Tarjeta
                titulo="A dónde llegó lo que donó"
                sub="Es la sección que convierte el informe en rendición de cuentas y no en publicidad."
              >
                <div className="pila-8">
                  {datos.reparto.map((r) => (
                    <Medidor key={r.id} nombre={r.nombre} valor={r.kg} maximo={maxOrg} a={`/organizaciones/${r.id}`} />
                  ))}
                </div>
              </Tarjeta>
            ) : null}

            <Tarjeta
              titulo="Sus recuperaciones"
              sub={`${num(datos.donaciones.length)} actas de recepción.`}
              sinPadding
            >
              <div className="tabla-wrap" style={{ maxHeight: 420 }}>
                <table className="tabla">
                  <thead>
                    <tr>
                      <th>Donación</th>
                      <th>Acta</th>
                      <th>Recepción</th>
                      <th>Canal</th>
                      <th>Motivo</th>
                      <th className="num">Lotes</th>
                      <th className="num">Kg recibidos</th>
                      <th className="num">Kg aceptados</th>
                      <th className="num">Merma</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...datos.donaciones]
                      .sort((a, b) => (b.fecha_recepcion ?? 0) - (a.fecha_recepcion ?? 0))
                      .map((d) => (
                        <tr key={d.id_donacion}>
                          <td><IdTrazable valor={d.id_donacion} /></td>
                          <td><IdTrazable valor={d.numero_acta} /></td>
                          <td>{fechaCorta(d.fecha_recepcion)}</td>
                          <td>{d.canal}</td>
                          <td>{d.motivo_recuperacion}</td>
                          <td className="num">{num(d._d.nLotes)}</td>
                          <td className="num"><Valor v={d._d.kgRecibidos} tipo="kg" /></td>
                          <td className="num"><Valor v={d._d.kgAceptados} tipo="kg" /></td>
                          <td className="num"><Valor v={d._d.merma} tipo="pct" /></td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </Tarjeta>
          </div>

          <div className="pila-16">
            <Tarjeta titulo="Ficha">
              <Defs
                columnas={1}
                items={[
                  { label: 'Identificador', valor: donante.id_donante },
                  { label: 'Tipo de actor', valor: donante.tipo_actor },
                  { label: 'Sector', valor: donante.sector },
                  { label: 'Provincia', valor: donante.provincia },
                  { label: 'Cantón', valor: donante.canton },
                  { label: 'Área de contacto', valor: donante.area_contacto },
                  { label: 'Correo', valor: donante.email_ficticio },
                  { label: 'Alta en la red', valor: donante.fecha_alta, tipo: 'fecha' },
                  { label: 'Estado', valor: donante.estado_relacion, tipo: 'estado' },
                ]}
              />
            </Tarjeta>

            <Tarjeta titulo="Informe acordado">
              <div className="pila-12">
                <Defs
                  columnas={2}
                  items={[
                    { label: 'Periodicidad', valor: donante.periodicidad_informe },
                    { label: 'Formato preferido', valor: donante.formato_preferido },
                  ]}
                />
                <p className="txt-xs txt-dim">
                  El generador usa estos dos campos para proponer el período y el formato sin preguntar:
                  el sistema respeta lo que se pactó con cada aliado.
                </p>
                <Link className="btn btn-primario btn-sm" to="/reportes">
                  <Icono nombre="reporte" />
                  Ir al generador
                </Link>
              </div>
            </Tarjeta>

            {t.kgAceptados > 0 ? (
              <Tarjeta titulo="Aprovechamiento" sub="Cuánto de lo aceptado ya llegó a destino.">
                <Anillo
                  parte={t.kgDistribuidos}
                  total={t.kgAceptados}
                  etiquetaParte="Distribuido"
                  etiquetaResto="En bodega"
                />
              </Tarjeta>
            ) : null}

            {datos.cadena ? (
              <Tarjeta titulo="Cobertura de trazabilidad" sub="Puntos de control con evidencia documental.">
                <div className="pila-12">
                  <CadenaResumen cadena={datos.cadena} />
                  <Link className="btn btn-sec btn-sm" to={`/trazabilidad/${donante.id_donante}`}>
                    <Icono nombre="traza" />
                    Ver la cadena completa
                  </Link>
                </div>
              </Tarjeta>
            ) : null}

            {datos.productos.length ? (
              <Tarjeta titulo="Qué donó" sub="Kilogramos por alimento.">
                <div className="pila-8">
                  {datos.productos.slice(0, 8).map((p) => (
                    <Medidor key={p.id} nombre={p.nombre} valor={p.kg} maximo={maxProd} />
                  ))}
                </div>
              </Tarjeta>
            ) : null}

            {t.incidencias > 0 ? (
              <Tarjeta titulo="Incidencias">
                <p className="txt-sm txt-dim">
                  {num(t.incidencias)} incidencias registradas sobre lotes de este benefactor.
                  Se incluyen en su informe: ocultarlas haría el resto menos creíble.
                </p>
                <Link className="btn btn-sec btn-sm" to="/incidencias" style={{ marginTop: 10 }}>
                  <Icono nombre="incidencia" />
                  Ver incidencias
                </Link>
              </Tarjeta>
            ) : null}
          </div>
        </div>
      </div>

      <CajonProcedencia {...proc.props} />
    </>
  );
}
