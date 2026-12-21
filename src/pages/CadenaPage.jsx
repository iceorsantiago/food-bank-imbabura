import { useMemo } from 'react';
import { Link, useParams, useLocation } from 'react-router-dom';
import { CheckpointLote } from '../components/CheckpointLote.jsx';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Aviso, Vacio, Medidor, Valor, Etiqueta, IdTrazable } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { Cadena } from '../components/Cadena.jsx';
import { CajonProcedencia } from '../components/CajonProcedencia.jsx';
import { useProcedencia } from '../hooks/useProcedencia.js';
import { useStore } from '../state/DatosProvider.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { construirCadena, repartoPorOrganizacion, repartoPorProducto } from '../lib/trace/chain.js';
import { INDICADORES } from '../lib/metrics/aggregate.js';
import { descargarTablaCsv } from '../lib/export/toCsv.js';
import { fechaCorta, kg, num } from '../lib/format.js';
import { TABLAS } from '../lib/ingest/schema.js';

/**
 * Cadena de trazabilidad de un identificador concreto.
 *
 * Es la pantalla que demuestra el criterio central del reto: que existe
 * correspondencia comprobable entre el dato de origen y lo que se presenta.
 */
export function CadenaPage() {
  const { id } = useParams();
  const { state } = useLocation();
  const store = useStore();
  const proc = useProcedencia();
  const { modulo, sujetoId } = useSesion();

  // La cadena se resuelve con el alcance del módulo: un benefactor obtiene su
  // tramo, no el recorrido completo de un lote ajeno.
  const alcance = useMemo(() => ({ rol: modulo?.rol, sujetoId }), [modulo, sujetoId]);
  const cadena = useMemo(
    () => construirCadena(store, decodeURIComponent(id), alcance),
    [store, id, alcance],
  );
  const acotado = Boolean(alcance.rol && alcance.rol !== 'fundacion' && alcance.sujetoId);

  const reparto = useMemo(
    () => (cadena ? repartoPorOrganizacion(store, cadena.ambito.detalles) : []),
    [store, cadena],
  );
  const productos = useMemo(
    () => (cadena ? repartoPorProducto(store, cadena.ambito.detalles) : []),
    [store, cadena],
  );

  if (!cadena) {
    return (
      <>
        <Cabecera titulo="Identificador no encontrado" volver={{ a: '/trazabilidad', label: 'Explorador de cadena' }} />
        <Tarjeta>
          <Vacio
            icono="alerta"
            titulo={acotado
              ? `«${decodeURIComponent(id)}» está fuera de tu alcance`
              : `«${decodeURIComponent(id)}» no existe en el conjunto cargado`}
            texto={acotado
              ? 'No se encontró ese identificador entre los datos disponibles para tu organización.'
              : 'Se aceptan identificadores de lote, donación, acta, entrega, comprobante, benefactor, organización o producto.'}
            accion={<Link className="btn btn-primario" to="/trazabilidad">Volver al explorador</Link>}
          />
        </Tarjeta>
      </>
    );
  }

  const { ancla, ambito, totales, cobertura } = cadena;
  const meta = TABLAS[ancla.tabla];
  const maxOrg = reparto[0]?.kg ?? 0;
  const maxProd = productos[0]?.kg ?? 0;

  return (
    <>
      <Cabecera
        titulo={decodeURIComponent(id)}
        sub={
          <>
            {meta.singular.charAt(0).toUpperCase() + meta.singular.slice(1)}
            {ancla.via ? <> · encontrado por <code>{ancla.via}</code></> : null}
            {' · '}
            {cobertura.evidenciados} de {cobertura.total} puntos de control con evidencia documental
          </>
        }
        volver={{ a: '/trazabilidad', label: 'Explorador de cadena' }}
      >
        <button
          type="button"
          className="btn btn-sec"
          onClick={() => proc.abrir(`Respaldo de ${decodeURIComponent(id)}`, ambito.detalles, {
            formula: 'líneas de entrega que componen esta cadena',
            tabla: 'Detalle_entregas',
          })}
        >
          <Icono nombre="ojo" />
          Ver filas de origen
        </button>
        <button
          type="button"
          className="btn btn-primario"
          onClick={() => descargarTablaCsv(
            ambito.detalles.map((d) => {
              const lote = store.por.lote.get(d.id_lote);
              const entrega = store.por.entrega.get(d.id_entrega);
              const donacion = lote ? store.por.donacion.get(lote.id_donacion) : null;
              return {
                acta: donacion?.numero_acta ?? '',
                benefactor: store.por.donante.get(d.id_donante)?.nombre_organizacion ?? '',
                lote: d.id_lote,
                producto: lote?.producto ?? '',
                fecha_recepcion: lote?.fecha_recepcion ?? null,
                comprobante: entrega?.numero_comprobante ?? '',
                fecha_entrega: d.fecha_entrega,
                organizacion: store.por.organizacion.get(d.id_organizacion)?.nombre_organizacion ?? '',
                kg_entregados: d.kg_entregados,
                raciones: d.raciones_estimadas,
                destino_uso: d.destino_uso,
              };
            }),
            `cadena-${decodeURIComponent(id)}`,
          )}
        >
          <Icono nombre="descargar" />
          Exportar cadena
        </button>
      </Cabecera>

      <div className="pila-16">
        <div className="grid-kpi">
          <Kpi label="Kg recibidos" valor={totales.kgRecibidos} tipo="kg" unidad="kg"
            nota={`${num(totales.nLotes)} lote(s) · ${num(totales.nDonaciones)} recuperación(es)`}
            formula={INDICADORES.kgRecibidos.formula}
            onOrigen={() => proc.abrir('Kg recibidos', ambito.lotes, { formula: INDICADORES.kgRecibidos.formula, tabla: 'Lotes' })} />
          <Kpi label="Kg entregados" valor={totales.kgEntregados} tipo="kg" unidad="kg"
            nota={`${num(totales.nLineas)} línea(s) de entrega`}
            formula={INDICADORES.kgDistribuidos.formula}
            onOrigen={() => proc.abrir('Kg entregados', ambito.detalles, { formula: INDICADORES.kgDistribuidos.formula, tabla: 'Detalle_entregas' })} />
          <Kpi label="Merma" valor={totales.merma} tipo="pct"
            nota={`${kg(totales.kgDescartados)} kg retirados`}
            tono={totales.merma > 0.08 ? 'warn' : undefined}
            formula={INDICADORES.merma.formula} />
          <Kpi label="Raciones estimadas" valor={totales.raciones} tipo="entero"
            nota={`${num(totales.nOrganizaciones)} organización(es) alcanzada(s)`}
            formula={INDICADORES.raciones.formula} />
        </div>

        {cobertura.ausentes > 0 ? (
          <Aviso tono="warn" titulo={`${cobertura.ausentes} punto de control sin evidencia directa`}>
            Los puntos marcados como pendientes aún necesitan un registro. Una confirmación QR añade evidencia; no completa automáticamente los demás pasos.
          </Aviso>
        ) : null}

        {ambito.lotes.length === 1 && <CheckpointLote key={ambito.lotes[0].id_lote} lote={ambito.lotes[0]} entregas={ambito.entregas} eventos={(store.eventos ?? []).filter((e) => e.id_lote === ambito.lotes[0].id_lote && (!e.id_entrega || ambito.entregas.some((ent) => ent.id_entrega === e.id_entrega)))} codigoInicial={state?.codigoQR ?? ''} />}
        {ambito.lotes.length > 1 && !acotado && <div className="trace-lot-picker"><strong>Para registrar un checkpoint, abre un lote:</strong><div className="fila-wrap">{ambito.lotes.slice(0, 12).map((l) => <IdTrazable key={l.id_lote} valor={l.id_lote} />)}</div></div>}
        <div className="grid-detalle">
          <Tarjeta
            titulo="Recorrido del alimento"
            sub="Diez puntos de control, de la organización donante a la organización beneficiaria."
          >
            <Cadena cadena={cadena} mostrarInternos={!acotado} />
          </Tarjeta>

          <div className="pila-16">
            {reparto.length ? (
              <Tarjeta titulo="A dónde fueron los kilos" sub="El reparto real entre organizaciones receptoras.">
                <div className="pila-8">
                  {reparto.map((r) => (
                    <Medidor
                      key={r.id}
                      nombre={r.nombre}
                      valor={r.kg}
                      maximo={maxOrg}
                      a={`/organizaciones/${r.id}`}
                    />
                  ))}
                </div>
              </Tarjeta>
            ) : null}

            {productos.length > 1 ? (
              <Tarjeta titulo="Composición" sub="Kilogramos por alimento dentro de este recorrido.">
                <div className="pila-8">
                  {productos.slice(0, 8).map((p) => (
                    <Medidor key={p.id} nombre={p.nombre} valor={p.kg} maximo={maxProd} />
                  ))}
                </div>
              </Tarjeta>
            ) : null}

            {cadena.incidencias.length ? (
              <Tarjeta titulo="Incidencias en este recorrido" sub="Desviaciones registradas con su acción aplicada.">
                <div className="pila-12">
                  {cadena.incidencias.map((i) => (
                    <div key={i.id_incidencia} className="pila-4">
                      <div className="fila-wrap">
                        <span className="id-chip">{i.id_incidencia}</span>
                        <Etiqueta valor={i.severidad} />
                        <Etiqueta valor={i.estado_incidencia} />
                        <span className="txt-xs txt-faint">{fechaCorta(i.fecha_incidencia)}</span>
                      </div>
                      <p className="txt-sm">{i.tipo_incidencia}</p>
                      <p className="txt-xs txt-faint">
                        Acción: {i.accion_aplicada}
                        {i.fecha_cierre ? ` · cerrada el ${fechaCorta(i.fecha_cierre)}` : ' · sin cerrar'}
                      </p>
                    </div>
                  ))}
                </div>
              </Tarjeta>
            ) : null}
          </div>
        </div>

        {/* ── Respaldo línea a línea ──────────────────────────────────────── */}
        <Tarjeta
          titulo="Respaldo línea a línea"
          sub={`${num(ambito.detalles.length)} líneas. Cada una enlaza el acta de recepción con el comprobante firmado por la organización.`}
          sinPadding
        >
          <div className="tabla-wrap" style={{ maxHeight: 460 }}>
            <table className="tabla">
              <thead>
                <tr>
                  <th>Línea</th>
                  <th>Acta</th>
                  <th>Lote</th>
                  <th>Producto</th>
                  <th>Recepción</th>
                  <th>Comprobante</th>
                  <th>Entrega</th>
                  <th>Organización</th>
                  <th className="num">Kg</th>
                  <th className="num">Raciones</th>
                </tr>
              </thead>
              <tbody>
                {ambito.detalles.slice(0, 200).map((d) => {
                  const lote = store.por.lote.get(d.id_lote);
                  const entrega = store.por.entrega.get(d.id_entrega);
                  const donacion = lote ? store.por.donacion.get(lote.id_donacion) : null;
                  return (
                    <tr key={d.id_detalle}>
                      <td className="mono">{d.id_detalle}</td>
                      <td><IdTrazable valor={donacion?.numero_acta} /></td>
                      <td><IdTrazable valor={d.id_lote} /></td>
                      <td>{lote?.producto ?? '—'}</td>
                      <td>{fechaCorta(lote?.fecha_recepcion)}</td>
                      <td><IdTrazable valor={entrega?.numero_comprobante} /></td>
                      <td>{fechaCorta(d.fecha_entrega)}</td>
                      <td>
                        <Link to={`/organizaciones/${d.id_organizacion}`}>
                          {store.por.organizacion.get(d.id_organizacion)?.nombre_organizacion ?? d.id_organizacion}
                        </Link>
                      </td>
                      <td className="num"><Valor v={d.kg_entregados} tipo="kg" /></td>
                      <td className="num"><Valor v={d.raciones_estimadas} tipo="entero" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {ambito.detalles.length > 200 ? (
            <div className="tabla-pie">
              <span>Se muestran 200 de {num(ambito.detalles.length)} líneas. Exporte la cadena para verlas todas.</span>
            </div>
          ) : null}
        </Tarjeta>
      </div>

      <CajonProcedencia {...proc.props} />
    </>
  );
}
