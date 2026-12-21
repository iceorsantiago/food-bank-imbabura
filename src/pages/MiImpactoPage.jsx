import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Aviso, Medidor, Defs, Narrativa, Sello, Valor } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { SerieTemporal, colorSlot } from '../components/Graficos.jsx';
import { CajonProcedencia } from '../components/CajonProcedencia.jsx';
import { useProcedencia } from '../hooks/useProcedencia.js';
import { useStore, useDatos } from '../state/DatosProvider.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { construirVista } from '../lib/scope/policy.js';
import { generarReporte, periodoCompleto } from '../lib/report/generate.js';
import { serieMensual, MEDIDAS_DETALLE, INDICADORES } from '../lib/metrics/aggregate.js';
import { descargarInformeXlsx } from '../lib/export/toXlsx.js';
import { guardarReporte } from '../state/registroReportes.js';
import { etiquetaMes, fechaCorta, num } from '../lib/format.js';

/**
 * Inicio de los módulos con alcance acotado.
 *
 * Es la misma información que la Fundación ve de este actor, pasada por el
 * motor de alcance: lo que no entra en la vista no existe en esta pantalla ni
 * en nada que se descargue desde ella. Un benefactor ve el destino de lo que
 * donó; una organización receptora ve el origen de lo que recibió.
 */
export function MiImpactoPage() {
  const store = useStore();
  const { registrarEnBitacora } = useDatos();
  const { modulo, sujetoId, politica } = useSesion();
  const proc = useProcedencia();
  const [reporte, setReporte] = useState(null);
  const [descargando, setDescargando] = useState(false);
  const [aviso, setAviso] = useState(null);

  const rango = useMemo(() => periodoCompleto(store), [store]);
  const esBenefactor = modulo?.rol === 'benefactor';

  const vista = useMemo(() => {
    try {
      return construirVista(store, { rol: modulo.rol, id: sujetoId, ...rango });
    } catch {
      return null;
    }
  }, [store, modulo, sujetoId, rango]);

  const serie = useMemo(() => {
    if (!vista) return [];
    return serieMensual(vista.detalles, 'fecha_entrega', MEDIDAS_DETALLE, store.meses)
      .map((p) => ({ clave: p.clave, etiqueta: etiquetaMes(p.clave), kgEntregados: p.kgEntregados }));
  }, [vista, store.meses]);

  useEffect(() => {
    if (!vista) return;
    generarReporte(store, {
      plantilla: esBenefactor ? 'benefactor' : 'organizacion',
      id: sujetoId,
      ...rango,
    })
      .then((r) => { guardarReporte(r); setReporte(r); })
      .catch(() => setReporte(null));
  }, [store, vista, esBenefactor, sujetoId, rango]);

  if (!vista) {
    return (
      <>
        <Cabecera titulo="No se pudo construir tu vista" />
        <Tarjeta>
          <Aviso tono="danger">
            El identificador de sesión no corresponde a ningún actor del conjunto cargado.
            Vuelve al selector y elige de nuevo.
          </Aviso>
        </Tarjeta>
      </>
    );
  }

  const t = vista.totales;
  const sujeto = vista.sujeto;

  const descargar = async () => {
    if (!reporte) return;
    setDescargando(true);
    setAviso(null);
    try {
      const archivo = await descargarInformeXlsx(reporte);
      await registrarEnBitacora({
        tipo: 'emision',
        titulo: `Descarga desde el portal — ${reporte.destinatario.nombre}`,
        detalle: archivo,
        origen: `módulo ${modulo.label}`,
        datos: { folio: reporte.folio, hash: reporte.hash, formato: 'Excel' },
      });
      setAviso({ tono: 'ok', texto: `Descargado: ${archivo}` });
    } catch (e) {
      setAviso({ tono: 'danger', texto: `No se pudo descargar: ${e.message}` });
    } finally {
      setDescargando(false);
    }
  };

  const reparto = esBenefactor ? vista.desgloses.porOrganizacion : vista.desgloses.porProducto;
  const maxReparto = reparto[0]?.kgEntregados ?? 0;

  return (
    <>
      <Cabecera
        titulo={sujeto?.nombre_organizacion ?? 'Mi impacto'}
        sub={
          esBenefactor
            ? `${sujeto?.sector ?? ''} · ${sujeto?.canton ?? ''} · Tu aporte y a dónde llegó`
            : `${sujeto?.tipo_organizacion ?? ''} · ${sujeto?.canton ?? ''} · Lo que recibiste y de dónde vino`
        }
      >
        <button type="button" className="btn btn-primario" onClick={descargar} disabled={!reporte || descargando}>
          {descargando ? <span className="spinner" /> : <Icono nombre="excel" />}
          Descargar mi informe
        </button>
      </Cabecera>

      <div className="pila-16">
        {aviso ? <Aviso tono={aviso.tono}>{aviso.texto}</Aviso> : null}

        {vista.detalles.length === 0 ? (
          <Aviso tono="info" titulo="Todavía sin movimientos registrados">
            {esBenefactor
              ? 'Tus donaciones están en inventario o en proceso de distribución. En cuanto salgan hacia una organización aparecerán aquí con su comprobante.'
              : 'No hay entregas registradas a tu organización en el período cargado.'}
          </Aviso>
        ) : null}

        {reporte ? (
          <Tarjeta>
            <div className="pila-8">
              {reporte.narrativa.map((p, i) => <Narrativa key={i} texto={p} />)}
            </div>
          </Tarjeta>
        ) : null}

        <div className="grid-kpi">
          {esBenefactor ? (
            <>
              <Kpi label="Alimento que aportaste" valor={t.kgRecibidos} tipo="kg" unidad="kg"
                nota={`${num(t.nDonaciones)} recuperaciones`}
                formula={INDICADORES.kgRecibidos.formula}
                onOrigen={() => proc.abrir('Kg aportados', vista.lotesRecibidos, { formula: INDICADORES.kgRecibidos.formula, tabla: 'Lotes' })} />
              <Kpi label="Llegó a la comunidad" valor={t.kgEntregados} tipo="kg" unidad="kg"
                nota={`${num(t.nOrganizaciones)} organizaciones`}
                formula={INDICADORES.kgDistribuidos.formula}
                onOrigen={() => proc.abrir('Kg entregados', vista.detalles, { formula: INDICADORES.kgDistribuidos.formula, tabla: 'Detalle_entregas' })} />
              <Kpi label="Valor del alimento rescatado" valor={t.valorRecuperado} tipo="usd"
                nota="valor referencial de mercado" />
            </>
          ) : (
            <>
              <Kpi label="Kg recibidos" valor={t.kgEntregados} tipo="kg" unidad="kg"
                nota={`${num(t.nEntregas)} entregas con comprobante`}
                formula={INDICADORES.kgDistribuidos.formula}
                onOrigen={() => proc.abrir('Kg recibidos', vista.detalles, { formula: INDICADORES.kgDistribuidos.formula, tabla: 'Detalle_entregas' })} />
              <Kpi label="Personas de referencia" valor={sujeto?.beneficiarios_estimados} tipo="entero"
                nota={sujeto?.poblacion_prioritaria} />
              <Kpi label="Productos distintos" valor={vista.desgloses.porProducto.length} tipo="entero"
                nota={`${num(vista.desgloses.porCategoria.length)} categorías`} />
            </>
          )}
          <Kpi label="Raciones estimadas" valor={t.raciones} tipo="entero"
            nota={`a ${String(store.kgPorRacion).replace('.', ',')} kg por ración`}
            formula={INDICADORES.raciones.formula} />
        </div>

        {serie.some((p) => p.kgEntregados > 0) ? (
          <Tarjeta
            titulo={esBenefactor ? 'Tu aporte, mes a mes' : 'Lo que recibiste, mes a mes'}
            sub="Kilogramos con comprobante de entrega."
          >
            <SerieTemporal
              datos={serie}
              series={[{ clave: 'kgEntregados', label: 'Kg', color: colorSlot(0) }]}
              alto={220}
              tipo="kg"
            />
          </Tarjeta>
        ) : null}

        <div className="grid-2">
          {reparto.length ? (
            <Tarjeta
              titulo={esBenefactor ? 'A dónde llegó tu alimento' : 'Qué recibiste'}
              sub={esBenefactor
                ? 'Cada organización, con lo que recibió de tus donaciones.'
                : 'Kilogramos por alimento.'}
            >
              <div className="pila-8">
                {reparto.slice(0, 10).map((r) => (
                  <Medidor key={r.clave} nombre={r.etiqueta} valor={r.kgEntregados} maximo={maxReparto} />
                ))}
              </div>
            </Tarjeta>
          ) : null}

          <Tarjeta titulo="Tu ficha" sub="Los datos con los que figuras en el sistema.">
            <Defs
              columnas={1}
              items={esBenefactor ? [
                { label: 'Identificador', valor: sujeto?.id_donante },
                { label: 'Tipo de actor', valor: sujeto?.tipo_actor },
                { label: 'Sector', valor: sujeto?.sector },
                { label: 'Cantón', valor: sujeto?.canton },
                { label: 'Periodicidad del informe', valor: sujeto?.periodicidad_informe },
                { label: 'Formato preferido', valor: sujeto?.formato_preferido },
                { label: 'Relación', valor: sujeto?.estado_relacion, tipo: 'estado' },
              ] : [
                { label: 'Identificador', valor: sujeto?.id_organizacion },
                { label: 'Tipo', valor: sujeto?.tipo_organizacion },
                { label: 'Cantón', valor: sujeto?.canton },
                { label: 'Población atendida', valor: sujeto?.poblacion_prioritaria },
                { label: 'Personas de referencia', valor: sujeto?.beneficiarios_estimados, tipo: 'entero' },
                { label: 'Estado', valor: sujeto?.estado, tipo: 'estado' },
              ]}
            />
          </Tarjeta>
        </div>

        {/* ── Respaldo: lo que hace verificable todo lo anterior ──────────── */}
        <Tarjeta
          titulo="Tu respaldo de trazabilidad"
          sub={`${num(vista.detalles.length)} líneas. Cada una enlaza el lote de origen con el comprobante de entrega.`}
          sinPadding
        >
          <div className="tabla-wrap" style={{ maxHeight: 380 }}>
            <table className="tabla">
              <thead>
                <tr>
                  <th>Lote</th>
                  <th>Producto</th>
                  <th>Entrega</th>
                  {esBenefactor ? <th>Organización receptora</th> : <th>Comprobante</th>}
                  <th className="num">Kg</th>
                  <th className="num">Raciones</th>
                </tr>
              </thead>
              <tbody>
                {vista.detalles.slice(0, 120).map((d) => {
                  const lote = store.por.lote.get(d.id_lote);
                  const entrega = store.por.entrega.get(d.id_entrega);
                  return (
                    <tr key={d.id_detalle}>
                      <td>
                        <Link className="id-chip" to={`/trazabilidad/${encodeURIComponent(d.id_lote)}`}>
                          {d.id_lote}
                        </Link>
                      </td>
                      <td>{lote?.producto ?? '—'}</td>
                      <td>{fechaCorta(d.fecha_entrega)}</td>
                      {esBenefactor ? (
                        <td>{store.por.organizacion.get(d.id_organizacion)?.nombre_organizacion ?? d.id_organizacion}</td>
                      ) : (
                        <td className="mono">{entrega?.numero_comprobante ?? '—'}</td>
                      )}
                      <td className="num"><Valor v={d.kg_entregados} tipo="kg" /></td>
                      <td className="num"><Valor v={d.raciones_estimadas} tipo="entero" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {vista.detalles.length > 120 ? (
            <div className="tabla-pie">
              <span>Se muestran 120 de {num(vista.detalles.length)} líneas. Tu informe en Excel las incluye todas.</span>
            </div>
          ) : null}
        </Tarjeta>

        {/* ── Alcance declarado ──────────────────────────────────────────── */}
        <Tarjeta titulo="Qué puedes ver y qué no" sub="La política de alcance de tu módulo, publicada.">
          <div className="pila-12">
            <p className="txt-sm txt-dim">{politica?.descripcion}</p>
            {vista.excluido.length ? (
              <div>
                <p className="eyebrow" style={{ marginBottom: 6 }}>Fuera de tu alcance</p>
                <ul className="pila-4" style={{ paddingLeft: 17 }}>
                  {vista.excluido.map((x) => <li key={x} className="txt-xs txt-dim">{x}</li>)}
                </ul>
              </div>
            ) : null}
            {reporte ? (
              <Sello items={[
                { label: 'Folio', valor: reporte.folio },
                { label: 'Huella', valor: reporte.huella },
                { label: 'Origen', valor: reporte.sello.archivo },
                { label: 'Líneas de respaldo', valor: num(vista.detalles.length) },
              ]} />
            ) : null}
            <Link className="btn btn-sec btn-sm" to="/alcance">
              <Icono nombre="alcance" />
              Ver la matriz completa de alcance
            </Link>
          </div>
        </Tarjeta>
      </div>

      <CajonProcedencia {...proc.props} />
    </>
  );
}
