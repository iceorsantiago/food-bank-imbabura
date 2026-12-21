import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Vacio, Medidor, Defs, IdTrazable, Valor } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { SerieTemporal, colorSlot } from '../components/Graficos.jsx';
import { CadenaResumen } from '../components/Cadena.jsx';
import { CajonProcedencia } from '../components/CajonProcedencia.jsx';
import { useProcedencia } from '../hooks/useProcedencia.js';
import { useStore } from '../state/DatosProvider.jsx';
import { construirCadena, repartoPorProducto } from '../lib/trace/chain.js';
import { agregar, serieMensual, MEDIDAS_DETALLE, INDICADORES } from '../lib/metrics/aggregate.js';
import { etiquetaMes, fechaCorta, num } from '../lib/format.js';

/**
 * Ficha de una organización receptora.
 *
 * Lo que recibió, de qué lotes salió y con qué comprobante. Incluye el origen
 * —qué benefactor donó cada cosa—, que es información interna: en la constancia
 * que se le envía a ella, ese dato solo aparece si se activa expresamente.
 */
export function OrganizacionDetallePage() {
  const { id } = useParams();
  const store = useStore();
  const proc = useProcedencia();

  const org = store.por.organizacion.get(id);

  const datos = useMemo(() => {
    if (!org) return null;
    const entregas = store.idx.entregasPorOrganizacion.get(id) ?? [];
    const detalles = store.idx.detallesPorOrganizacion.get(id) ?? [];

    const serie = serieMensual(detalles, 'fecha_entrega', MEDIDAS_DETALLE, store.meses)
      .map((p) => ({ clave: p.clave, etiqueta: etiquetaMes(p.clave), kgEntregados: p.kgEntregados, raciones: p.raciones }));

    const origen = agregar(detalles, {
      clave: (d) => d.id_donante,
      etiqueta: (d) => store.por.donante.get(d.id_donante)?.nombre_organizacion ?? d.id_donante,
      sumas: MEDIDAS_DETALLE,
    }).sort((a, b) => b.kgEntregados - a.kgEntregados);

    return {
      entregas,
      detalles,
      serie,
      origen,
      productos: repartoPorProducto(store, detalles),
      cadena: detalles.length ? construirCadena(store, id) : null,
    };
  }, [store, id, org]);

  if (!org) {
    return (
      <>
        <Cabecera titulo="Organización no encontrada" volver={{ a: '/organizaciones', label: 'Organizaciones' }} />
        <Tarjeta>
          <Vacio icono="alerta" titulo={`«${id}» no existe`} texto="Revisa el identificador o vuelve al listado." />
        </Tarjeta>
      </>
    );
  }

  const t = org._d;
  const maxOrigen = datos.origen[0]?.kgEntregados ?? 0;
  const maxProd = datos.productos[0]?.kg ?? 0;

  return (
    <>
      <Cabecera
        titulo={org.nombre_organizacion}
        sub={`${org.tipo_organizacion} · ${org.canton} · atiende a ${org.poblacion_prioritaria?.toLowerCase() ?? 'población mixta'} · ${org.id_organizacion}`}
        volver={{ a: '/organizaciones', label: 'Organizaciones' }}
      >
        <Link className="btn btn-primario" to="/reportes">
          <Icono nombre="reporte" />
          Generar su constancia
        </Link>
      </Cabecera>

      <div className="pila-16">
        <div className="grid-kpi">
          <Kpi label="Kg recibidos" valor={t.kgEntregados} tipo="kg" unidad="kg"
            nota={`${num(t.entregas)} entregas con comprobante`}
            formula={INDICADORES.kgDistribuidos.formula}
            onOrigen={() => proc.abrir('Kg recibidos', datos.detalles, { formula: INDICADORES.kgDistribuidos.formula, tabla: 'Detalle_entregas' })} />
          <Kpi label="Raciones" valor={t.raciones} tipo="entero"
            nota={`a ${String(store.kgPorRacion).replace('.', ',')} kg por ración`} />
          <Kpi label="Población de referencia" valor={org.beneficiarios_estimados} tipo="entero"
            nota={org.poblacion_prioritaria} />
          <Kpi label="Raciones por persona" valor={t.cobertura} tipo="decimal"
            nota="en todo el período cubierto" />
          <Kpi label="Benefactores de origen" valor={t.donantes} tipo="entero"
            nota="dato interno; no aparece en su constancia salvo que se active" />
          <Kpi label="Valor recibido" valor={t.valorEntregado} tipo="usd"
            nota="valor referencial; no se incluye en su constancia" />
        </div>

        <div className="grid-detalle">
          <div className="pila-16">
            <Tarjeta titulo="Lo que recibió mes a mes">
              <SerieTemporal
                datos={datos.serie}
                series={[{ clave: 'kgEntregados', label: 'Kg recibidos', color: colorSlot(0) }]}
                alto={210}
                tipo="kg"
              />
            </Tarjeta>

            <Tarjeta
              titulo="Sus entregas"
              sub={`${num(datos.entregas.length)} entregas, cada una con su comprobante.`}
              sinPadding
            >
              <div className="tabla-wrap" style={{ maxHeight: 440 }}>
                <table className="tabla">
                  <thead>
                    <tr>
                      <th>Entrega</th>
                      <th>Comprobante</th>
                      <th>Fecha</th>
                      <th>Ruta</th>
                      <th className="num">Líneas</th>
                      <th className="num">Kg</th>
                      <th className="num">Raciones</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...datos.entregas]
                      .sort((a, b) => (b.fecha_entrega ?? 0) - (a.fecha_entrega ?? 0))
                      .map((e) => (
                        <tr key={e.id_entrega}>
                          <td><IdTrazable valor={e.id_entrega} /></td>
                          <td><IdTrazable valor={e.numero_comprobante} /></td>
                          <td>{fechaCorta(e.fecha_entrega)}</td>
                          <td>{e.ruta}</td>
                          <td className="num">{num(e._d.nLineas)}</td>
                          <td className="num"><Valor v={e.kg_entregados} tipo="kg" /></td>
                          <td className="num"><Valor v={e.raciones_estimadas} tipo="entero" /></td>
                          <td><Valor v={e.estado_entrega} tipo="estado" /></td>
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
                  { label: 'Identificador', valor: org.id_organizacion },
                  { label: 'Tipo', valor: org.tipo_organizacion },
                  { label: 'Provincia', valor: org.provincia },
                  { label: 'Cantón', valor: org.canton },
                  { label: 'Población prioritaria', valor: org.poblacion_prioritaria },
                  { label: 'Personas de referencia', valor: org.beneficiarios_estimados, tipo: 'entero' },
                  { label: 'Prioridad operativa', valor: org.prioridad, tipo: 'estado' },
                  { label: 'Área de contacto', valor: org.area_contacto },
                  { label: 'Correo', valor: org.email_ficticio },
                  { label: 'Estado', valor: org.estado, tipo: 'estado' },
                ]}
              />
            </Tarjeta>

            {datos.origen.length ? (
              <Tarjeta
                titulo="De quién vino"
                sub="Información interna de la Fundación. En la constancia de esta organización solo aparece si se activa la revelación de origen."
              >
                <div className="pila-8">
                  {datos.origen.slice(0, 10).map((o) => (
                    <Medidor key={o.clave} nombre={o.etiqueta} valor={o.kgEntregados} maximo={maxOrigen} a={`/benefactores/${o.clave}`} />
                  ))}
                </div>
              </Tarjeta>
            ) : null}

            {datos.productos.length ? (
              <Tarjeta titulo="Qué recibió" sub="Kilogramos por alimento.">
                <div className="pila-8">
                  {datos.productos.slice(0, 8).map((p) => (
                    <Medidor key={p.id} nombre={p.nombre} valor={p.kg} maximo={maxProd} />
                  ))}
                </div>
              </Tarjeta>
            ) : null}

            {datos.cadena ? (
              <Tarjeta titulo="Cobertura de trazabilidad">
                <div className="pila-12">
                  <CadenaResumen cadena={datos.cadena} />
                  <Link className="btn btn-sec btn-sm" to={`/trazabilidad/${org.id_organizacion}`}>
                    <Icono nombre="traza" />
                    Ver la cadena completa
                  </Link>
                </div>
              </Tarjeta>
            ) : null}
          </div>
        </div>
      </div>

      <CajonProcedencia {...proc.props} />
    </>
  );
}
