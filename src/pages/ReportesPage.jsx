import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FlujoTrabajo } from '../components/FlujoTrabajo.jsx';
import { InformesPreparados } from '../components/InformesPreparados.jsx';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Aviso, Sello, Etiqueta, Narrativa } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { useDatos, useStore } from '../state/DatosProvider.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { guardarReporte, listarReportes } from '../state/registroReportes.js';
import { PLANTILLAS, generarReporte, periodoSugerido } from '../lib/report/generate.js';
import { descargarInformeXlsx, descargarModeloPowerBI } from '../lib/export/toXlsx.js';
import { descargarPaqueteCsv, descargarReporteJson } from '../lib/export/toCsv.js';
import { claveMes, etiquetaMes, fechaHora, num } from '../lib/format.js';

/**
 * Generador de reportes.
 *
 * Es la pantalla que responde al criterio central del reto: cargados los datos,
 * el informe se produce solo. Aquí solo se elige destinatario y período; todo
 * lo demás —secciones, narrativa, tablas, alcance, folio y huella— lo decide
 * el sistema. El panel de la derecha muestra el resultado en vivo, así que lo
 * que se descarga es exactamente lo que ya se está viendo.
 */

const FORMATOS = [
  {
    id: 'xlsx',
    titulo: 'Informe en Excel',
    desc: 'El libro que abre el destinatario: portada con sello, resumen, evolución, composición, destino y respaldo línea a línea.',
    icono: 'excel',
    principal: true,
  },
  {
    id: 'powerbi',
    titulo: 'Modelo para Power BI',
    desc: 'Esquema en estrella con tablas con nombre, tabla de fechas y medidas DAX. Se carga sin transformar nada.',
    icono: 'grafico',
    principal: true,
  },
  {
    id: 'csv',
    titulo: 'Paquete CSV',
    desc: 'Un archivo por tabla, UTF-8 con BOM para que Excel respete tildes y eñes.',
    icono: 'tabla',
  },
  {
    id: 'pdf',
    titulo: 'Documento imprimible',
    desc: 'Vista de documento lista para imprimir o guardar como PDF desde el navegador.',
    icono: 'imprimir',
  },
  {
    id: 'json',
    titulo: 'JSON del reporte',
    desc: 'El reporte completo con su sello, para integrarlo con otro sistema.',
    icono: 'archivo',
  },
];

export function ReportesPage() {
  const store = useStore();
  const { registrarEnBitacora, reportesAutomaticos } = useDatos();
  const navigate = useNavigate();

  const [plantillaId, setPlantillaId] = useState('benefactor');
  const [sujetoId, setSujetoId] = useState(store.tablas.Donantes[0]?.id_donante ?? '');
  const [desdeMes, setDesdeMes] = useState(store.meses[0] ?? '');
  const [hastaMes, setHastaMes] = useState(store.meses.at(-1) ?? '');
  const [revelarOrigen, setRevelarOrigen] = useState(false);
  const [reporte, setReporte] = useState(null);
  const [trabajando, setTrabajando] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [lote, setLote] = useState(null);

  const { modulo, sujetoId: sujetoSesion } = useSesion();
  /* Con alcance acotado no hay nada que elegir: la plantilla y el destinatario
     los fija la sesión. Antes esta pantalla dejaba a un benefactor generar el
     informe de cualquier otro —y hasta el consolidado interno—, que es
     exactamente lo que el motor de alcance existe para impedir. */
  const acotado = Boolean(modulo?.rol && modulo.rol !== 'fundacion' && sujetoSesion);
  const plantillaFijada = acotado
    ? (modulo.rol === 'benefactor' ? 'benefactor' : 'organizacion')
    : null;

  const plantilla = PLANTILLAS[plantillaFijada ?? plantillaId];
  const esInterno = plantilla.rol === 'fundacion';
  const sujetoEfectivo = acotado ? sujetoSesion : sujetoId;

  const sujetos = useMemo(() => {
    if (plantilla.rol === 'benefactor') {
      return store.tablas.Donantes.map((d) => ({
        id: d.id_donante, nombre: d.nombre_organizacion, extra: `${d.periodicidad_informe} · ${d.formato_preferido}`, fila: d,
      }));
    }
    if (plantilla.rol === 'organizacion') {
      return store.tablas.Organizaciones.map((o) => ({
        id: o.id_organizacion, nombre: o.nombre_organizacion, extra: `${o.tipo_organizacion} · ${o.canton}`, fila: o,
      }));
    }
    return [];
  }, [plantilla.rol, store])
    // Defensa en profundidad: aunque la interfaz se oculte, la lista de la que
    // se puede elegir tampoco contiene a nadie más.
    .filter((s) => !acotado || s.id === sujetoSesion);

  // Al cambiar de plantilla se elige un sujeto válido y su período acordado
  useEffect(() => {
    if (esInterno || acotado) return;
    const valido = sujetos.some((s) => s.id === sujetoId);
    const elegido = valido ? sujetoId : sujetos[0]?.id;
    if (elegido !== sujetoId) setSujetoId(elegido ?? '');
  }, [esInterno, acotado, sujetos, sujetoId]);

  /** Aplica el período que la Fundación acordó con ese destinatario. */
  const aplicarPeriodoAcordado = useCallback(() => {
    const sujeto = sujetos.find((s) => s.id === sujetoEfectivo)?.fila;
    const p = periodoSugerido(store, sujeto, plantilla.rol);
    if (p.desde) setDesdeMes(claveMes(p.desde));
    if (p.hasta) setHastaMes(claveMes(p.hasta));
  }, [store, sujetos, sujetoEfectivo, plantilla.rol]);

  const rango = useMemo(() => {
    const [aD, mD] = (desdeMes || store.meses[0]).split('-').map(Number);
    const [aH, mH] = (hastaMes || store.meses.at(-1)).split('-').map(Number);
    return { desde: new Date(aD, mD - 1, 1), hasta: new Date(aH, mH, 0, 23, 59, 59) };
  }, [desdeMes, hastaMes, store.meses]);

  // Previsualización en vivo: generar cuesta milisegundos, así que no hace
  // falta un botón de "vista previa" separado del de generar.
  useEffect(() => {
    let cancelado = false;
    if (!esInterno && !sujetoEfectivo) { setReporte(null); return undefined; }
    setReporte(null);
    setAviso(null);
    if (rango.desde > rango.hasta) { setAviso({ tono: 'danger', texto: 'El mes inicial debe ser anterior o igual al mes final.' }); return undefined; }
    generarReporte(store, {
      plantilla: plantillaFijada ?? plantillaId,
      id: esInterno ? null : sujetoEfectivo,
      desde: rango.desde,
      hasta: rango.hasta,
      revelarOrigen,
    })
      .then((r) => { if (!cancelado) { setReporte(r); guardarReporte(r); } })
      .catch((e) => { if (!cancelado) { setReporte(null); setAviso({ tono: 'danger', texto: e.message }); } });
    return () => { cancelado = true; };
  }, [store, plantillaId, plantillaFijada, sujetoEfectivo, rango, revelarOrigen, esInterno]);

  const anotar = (formato, nombre) => registrarEnBitacora({
    tipo: 'emision',
    titulo: `Reporte emitido — ${reporte.folio}`,
    detalle: `${plantilla.label} para ${reporte.destinatario.nombre}. Formato ${formato}. Archivo: ${nombre}.`,
    origen: `folio ${reporte.folio} · huella ${reporte.huella}`,
    datos: {
      folio: reporte.folio, hash: reporte.hash, formato,
      destinatario: reporte.destinatario.nombre,
      periodo: reporte.periodo.etiqueta,
      kg: Math.round(reporte.vista.totales.kgEntregados * 100) / 100,
    },
  });

  const descargar = async (formatoId) => {
    if (!reporte) return;
    setTrabajando(formatoId);
    setAviso(null);
    try {
      if (formatoId === 'xlsx') {
        const nombre = await descargarInformeXlsx(reporte);
        await anotar('Excel', nombre);
        setAviso({ tono: 'ok', texto: `Informe generado: ${nombre}` });
      } else if (formatoId === 'powerbi') {
        const vista = esInterno ? null : reporte.vista;
        const nombre = await descargarModeloPowerBI(store, vista);
        await anotar('Power BI', nombre);
        setAviso({ tono: 'ok', texto: `Modelo generado: ${nombre}. Ábrelo desde Power BI con «Obtener datos → Libro de Excel».` });
      } else if (formatoId === 'csv') {
        const vista = esInterno ? null : reporte.vista;
        const nombres = await descargarPaqueteCsv(store, vista);
        await anotar('CSV', `${nombres.length} archivos`);
        setAviso({ tono: 'ok', texto: `${nombres.length} archivos CSV generados.` });
      } else if (formatoId === 'json') {
        descargarReporteJson(reporte);
        await anotar('JSON', `reporte-${reporte.folio}.json`);
        setAviso({ tono: 'ok', texto: 'JSON del reporte descargado.' });
      } else if (formatoId === 'pdf') {
        navigate(`/reportes/${encodeURIComponent(reporte.folio)}`);
        return;
      }
    } catch (e) {
      setAviso({ tono: 'danger', texto: `No se pudo generar: ${e.message}` });
    } finally {
      setTrabajando(null);
    }
  };

  /**
   * Emisión por lote: el argumento más fuerte frente al proceso manual.
   * Genera el informe de cada benefactor en su período acordado, de una vez.
   */
  const emitirTodos = async () => {
    setLote({ hechos: 0, total: store.tablas.Donantes.length, activo: true });
    const t0 = performance.now();
    let emitidos = 0;
    try {
      for (const [i, r] of reportesAutomaticos.entries()) {
        await descargarInformeXlsx(r);
        emitidos++;
        await new Promise((res) => setTimeout(res, 260));
        setLote({ hechos: i + 1, total: reportesAutomaticos.length, activo: true });
      }
      const ms = Math.round(performance.now() - t0);
      await registrarEnBitacora({
        tipo: 'emision-lote',
        titulo: `Emisión masiva — ${emitidos} informes de benefactor`,
        detalle: `Un informe por benefactor, cada uno en su período acordado. Tiempo total: ${(ms / 1000).toFixed(1)} s.`,
        origen: 'generador de reportes',
        datos: { emitidos, evaluados: store.tablas.Donantes.length, ms },
      });
      setLote({ hechos: reportesAutomaticos.length, total: reportesAutomaticos.length, activo: false, emitidos, ms });
    } catch (e) {
      setLote({ activo: false, error: `La descarga se interrumpió después de ${emitidos} informes: ${e.message}. Puedes descargar los restantes individualmente.` });
    }
  };

  const historial = listarReportes();
  const sujetoActual = sujetos.find((s) => s.id === sujetoId)?.fila;

  return (
    <>
      <Cabecera
        titulo="Informes de impacto"
        sub="Tus informes se generan al cargar los datos. Revisa el resultado de cada benefactor o personaliza un informe para otro destinatario."
      >
        {acotado ? null : (
        <button type="button" className="btn btn-sec" onClick={emitirTodos} disabled={lote?.activo}>
          <Icono nombre="capas" />
          {lote?.activo ? `Descargando ${lote.hechos}/${lote.total}…` : 'Descargar todos en Excel'}
        </button>
        )}
      </Cabecera>

      <FlujoTrabajo actual="reportes" />
      <InformesPreparados />

      {lote ? (
        <div style={{ marginBottom: 16 }}>
          {lote.error ? <Aviso tono="danger">{lote.error}</Aviso> : lote.activo ? (
            <Tarjeta>
              <div className="pila-8">
                <div className="entre">
                  <span className="txt-sm">Preparando las descargas de los informes disponibles…</span>
                  <span className="txt-num">{lote.hechos} / {lote.total}</span>
                </div>
                <div className="barra">
                  <div className="barra-relleno" style={{ transform: `scaleX(${lote.hechos / lote.total})` }} />
                </div>
              </div>
            </Tarjeta>
          ) : (
            <Aviso tono="ok" titulo={`${lote.emitidos} descargas preparadas en ${(lote.ms / 1000).toFixed(1)} segundos`}>
              Uno por cada benefactor, cada uno acotado a sus datos y con su propia huella. El navegador puede solicitar permiso para descargar varios archivos.
              Hacer esto a mano supondría abrir el libro, filtrar por donante, recalcular y maquetar
              {' '}{lote.emitidos} veces.
            </Aviso>
          )}
        </div>
      ) : null}

      <details className="disclosure report-custom"><summary>Personalizar destinatario, período o formato</summary>
      {aviso && !reporte ? <Aviso tono={aviso.tono}>{aviso.texto}</Aviso> : null}
      <div className="grid-detalle report-layout">
        {/* ── Configuración ─────────────────────────────────────────────── */}
        <div className="pila-16">
          {acotado ? (
            <Tarjeta titulo="Tu informe">
              <div className="pila-12">
                <p className="txt-sm txt-dim">{plantilla.descripcion}</p>
                <Aviso tono="info" titulo={`Destinatario: ${sujetos[0]?.nombre ?? sujetoSesion}`}>
                  Desde este módulo solo puedes emitir tu propio informe. El tipo y el
                  destinatario los fija tu sesión, no se eligen aquí.
                </Aviso>
              </div>
            </Tarjeta>
          ) : (
          <Tarjeta titulo="1 · Tipo de informe">
            <div className="pila-8">
              {Object.values(PLANTILLAS).map((p) => (
                <label
                  key={p.id}
                  className="link-card"
                  style={{
                    cursor: 'pointer',
                    borderColor: plantillaId === p.id ? 'var(--accent)' : undefined,
                    background: plantillaId === p.id ? 'var(--accent-bg)' : undefined,
                  }}
                >
                  <input
                    type="radio"
                    name="plantilla"
                    className="sr-only"
                    checked={plantillaId === p.id}
                    onChange={() => setPlantillaId(p.id)}
                  />
                  <span className="link-card-icono">
                    <Icono nombre={p.rol === 'benefactor' ? 'donacion' : p.rol === 'organizacion' ? 'organizacion' : 'panel'} />
                  </span>
                  <span>
                    <span className="link-card-titulo">{p.label}</span>
                    <span className="link-card-sub">{p.descripcion}</span>
                  </span>
                </label>
              ))}
            </div>
          </Tarjeta>

          )}

          {!esInterno && !acotado ? (
            <Tarjeta titulo="2 · Destinatario">
              <div className="pila-12">
                <div className="campo">
                  <label className="campo-label" htmlFor="sujeto">
                    {plantilla.rol === 'benefactor' ? 'Benefactor o aliado' : 'Organización receptora'}
                  </label>
                  <select id="sujeto" className="select" value={sujetoId} onChange={(e) => setSujetoId(e.target.value)}>
                    {sujetos.map((s) => (
                      <option key={s.id} value={s.id}>{s.nombre} — {s.extra}</option>
                    ))}
                  </select>
                </div>

                {sujetoActual?.periodicidad_informe ? (
                  <Aviso tono="info">
                    Periodicidad acordada: <strong>{sujetoActual.periodicidad_informe}</strong>.
                    Formato preferido: <strong>{sujetoActual.formato_preferido}</strong>.{' '}
                    <button type="button" className="btn btn-sm btn-fantasma" onClick={aplicarPeriodoAcordado}>
                      Aplicar su período
                    </button>
                  </Aviso>
                ) : null}

                {plantilla.rol === 'organizacion' ? (
                  <label className="check">
                    <input type="checkbox" checked={revelarOrigen} onChange={(e) => setRevelarOrigen(e.target.checked)} />
                    Revelar qué benefactor donó cada entrega
                  </label>
                ) : null}
              </div>
            </Tarjeta>
          ) : null}

          <Tarjeta titulo={acotado ? 'Período' : `${esInterno ? '2' : '3'} · Período`}>
            <div className="pila-12">
              <div className="fila-wrap">
                <div className="campo crece">
                  <label className="campo-label" htmlFor="desde">Desde</label>
                  <select id="desde" className="select" value={desdeMes} onChange={(e) => setDesdeMes(e.target.value)}>
                    {store.meses.map((m) => <option key={m} value={m}>{etiquetaMes(m)}</option>)}
                  </select>
                </div>
                <div className="campo crece">
                  <label className="campo-label" htmlFor="hasta">Hasta</label>
                  <select id="hasta" className="select" value={hastaMes} onChange={(e) => setHastaMes(e.target.value)}>
                    {store.meses.map((m) => <option key={m} value={m}>{etiquetaMes(m)}</option>)}
                  </select>
                </div>
              </div>
              <div className="fila-wrap">
                <button type="button" className="btn btn-sec btn-sm"
                  onClick={() => { setDesdeMes(store.meses[0]); setHastaMes(store.meses.at(-1)); }}>
                  Todo el período
                </button>
                <button type="button" className="btn btn-sec btn-sm"
                  onClick={() => { setDesdeMes(store.meses.at(-1)); setHastaMes(store.meses.at(-1)); }}>
                  Último mes
                </button>
                <button type="button" className="btn btn-sec btn-sm"
                  onClick={() => { setDesdeMes(store.meses.at(-3) ?? store.meses[0]); setHastaMes(store.meses.at(-1)); }}>
                  Último trimestre
                </button>
              </div>
              <p className="txt-xs txt-faint">
                Los datos cubren de {etiquetaMes(store.meses[0])} a {etiquetaMes(store.meses.at(-1))}.
                La contribución se imputa por fecha de recepción y el impacto por fecha de entrega; el informe declara ambas.
              </p>
            </div>
          </Tarjeta>
        </div>

        {/* ── Vista previa y salidas ────────────────────────────────────── */}
        <div className="pila-16">
          {reporte ? (
            <>
              <Tarjeta
                titulo="Vista previa"
                sub="Generada en vivo. Lo que se descargue será exactamente esto."
                acciones={<Etiqueta tono="accent" valor={`${reporte.duracionMs} ms`} punto={false} />}
              >
                <div className="pila-12">
                  <div>
                    <p className="eyebrow">{reporte.plantilla.label}</p>
                    <h3 style={{ fontSize: '1.05rem', marginTop: 3 }}>{reporte.destinatario.nombre}</h3>
                    <p className="txt-sm txt-dim">{reporte.periodo.etiqueta}</p>
                  </div>

                  <div className="grid-kpi" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))', gap: 9 }}>
                    <Kpi label="Kg" valor={reporte.vista.totales.kgEntregados} tipo="kg" />
                    <Kpi label="Raciones" valor={reporte.vista.totales.raciones} tipo="entero" />
                    <Kpi label="Organizaciones" valor={reporte.vista.totales.nOrganizaciones} tipo="entero" />
                    <Kpi label="Líneas trazadas" valor={reporte.vista.totales.nLineas} tipo="entero" />
                  </div>

                  {reporte.vista.detalles.length === 0 ? (
                    <Aviso tono="warn" titulo="Sin movimientos en este período">
                      No hay entregas de este destinatario en el rango elegido. El informe se generará igual,
                      pero saldrá en blanco. Prueba con «Aplicar su período» o amplía el rango.
                    </Aviso>
                  ) : (
                    <div className="pila-8">
                      {reporte.narrativa.slice(0, 2).map((p, i) => (
                        <Narrativa key={i} texto={p} className="txt-sm" />
                      ))}
                    </div>
                  )}

                  <div>
                    <p className="eyebrow" style={{ marginBottom: 6 }}>Secciones que incluye</p>
                    <div className="fila-wrap">
                      {reporte.secciones.map((s) => (
                        <span key={s.id} className="badge badge-neutral">{s.titulo}</span>
                      ))}
                    </div>
                  </div>

                  <Sello items={[
                    { label: 'Folio', valor: reporte.folio },
                    { label: 'Huella', valor: reporte.huella },
                    { label: 'Emitido', valor: fechaHora(reporte.emitidoEn) },
                    { label: 'Origen', valor: reporte.sello.archivo },
                  ]} />

                  {reporte.vista.excluido.length ? (
                    <div>
                      <p className="eyebrow" style={{ marginBottom: 6 }}>Lo que este destinatario no verá</p>
                      <ul className="pila-4" style={{ paddingLeft: 17 }}>
                        {reporte.vista.excluido.map((x) => (
                          <li key={x} className="txt-xs txt-dim">{x}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </Tarjeta>

              <Tarjeta titulo="Descargar" sub="El mismo reporte, en el formato que necesite quien lo recibe.">
                <div className="pila-8">
                  {aviso ? <Aviso tono={aviso.tono}>{aviso.texto}</Aviso> : null}
                  {FORMATOS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className="link-card"
                      style={{
                        cursor: 'pointer', textAlign: 'left', width: '100%',
                        borderColor: f.principal ? 'var(--accent-bd)' : undefined,
                      }}
                      onClick={() => descargar(f.id)}
                      disabled={trabajando !== null}
                    >
                      <span className="link-card-icono">
                        {trabajando === f.id ? <span className="spinner" /> : <Icono nombre={f.icono} />}
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <span className="link-card-titulo">
                          {f.titulo}
                          {f.principal ? <span className="badge badge-accent" style={{ marginLeft: 8 }}>principal</span> : null}
                        </span>
                        <span className="link-card-sub">{f.desc}</span>
                      </span>
                      <Icono nombre="descargar" tam={15} style={{ color: 'var(--text-faint)', marginLeft: 'auto', flex: 'none' }} />
                    </button>
                  ))}
                  <Link className="btn btn-sec" to={`/reportes/${encodeURIComponent(reporte.folio)}`}>
                    <Icono nombre="ojo" />
                    Abrir el documento completo
                  </Link>
                </div>
              </Tarjeta>
            </>
          ) : (
            <Tarjeta><p className="txt-sm txt-dim">Selecciona un destinatario para ver la previsualización.</p></Tarjeta>
          )}

          {historial.length > 1 ? (
            <Tarjeta titulo="Preparados en esta sesión" sub={`${num(historial.length)} reportes con folio y huella. No implica que se hayan enviado.`}>
              <div className="pila-8">
                {historial.slice(0, 8).map((r) => (
                  <Link key={r.folio} to={`/reportes/${encodeURIComponent(r.folio)}`} className="entre txt-sm"
                    style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', color: 'inherit' }}>
                    <span style={{ minWidth: 0 }}>
                      <span className="mono txt-xs" style={{ color: 'var(--accent)' }}>{r.folio}</span>
                      <br />
                      <span className="txt-xs txt-faint">{r.destinatario.nombre} · {r.periodo.etiqueta}</span>
                    </span>
                    <span className="mono txt-xs txt-faint nowrap">{r.huella}</span>
                  </Link>
                ))}
              </div>
            </Tarjeta>
          ) : null}
        </div>
      </div>
      </details>
    </>
  );
}
