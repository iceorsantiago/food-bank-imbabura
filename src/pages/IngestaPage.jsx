import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FlujoTrabajo } from '../components/FlujoTrabajo.jsx';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Aviso, Sello, Etiqueta } from '../components/ui.jsx';
import { useDatos, useStore } from '../state/DatosProvider.jsx';
import { porFamilia } from '../lib/validate/validate.js';
import { descargarActaValidacion } from '../lib/export/toCsv.js';
import { num, fechaHora } from '../lib/format.js';
import { TABLAS, HOJAS_OBLIGATORIAS } from '../lib/ingest/schema.js';

/**
 * Ingesta de datos.
 *
 * Primer paso del flujo que el reto pide demostrar. La pantalla enseña el acta
 * de validación completa —19 comprobaciones agrupadas en cuatro familias—
 * porque el valor de un reporte automático depende por completo de que los
 * datos de los que sale estén verificados.
 */

const ESTADO_PASO = { ok: 'ok', aviso: 'warn', error: 'danger' };

export function IngestaPage() {
  const { cargarArchivo, restablecer, estado } = useDatos();
  const store = useStore();
  const inputRef = useRef(null);
  const [encima, setEncima] = useState(false);
  const [expandida, setExpandida] = useState(null);
  const [resultado, setResultado] = useState(null);

  const acta = store.meta.acta;
  const familias = porFamilia(acta);
  const totalFilas = Object.values(store.tablas).reduce((s, t) => s + t.length, 0);

  const procesar = async (file) => {
    if (!file) return;
    if (estado === 'cargando') return;
    if (!/\.(xlsx|xlsm|xls)$/i.test(file.name)) {
      setResultado({ tono: 'danger', texto: 'Selecciona un libro de Excel (.xlsx, .xlsm o .xls) con todas las hojas del modelo. Un CSV aislado no contiene las relaciones necesarias.' });
      return;
    }
    setResultado(null);
    try {
      const r = await cargarArchivo(file);
      setResultado(r.ok
        ? { tono: 'ok', texto: `«${file.name}» validado, guardado en la DB y recargado.` }
        : { tono: 'danger', texto: `No se pudo cargar «${file.name}»: ${r.error?.message ?? 'error desconocido'}` });
    } catch (err) {
      setResultado({ tono: 'danger', texto: `No se pudo guardar «${file.name}» en la DB: ${err?.message ?? 'error desconocido'}` });
    }
  };

  const alSoltar = (e) => {
    e.preventDefault();
    setEncima(false);
    procesar(e.dataTransfer.files?.[0]);
  };

  return (
    <>
      <Cabecera
        titulo="Importar datos desde Excel"
        sub="Carga el libro de Excel del Banco de Alimentos. Validaremos la información y prepararemos un informe personalizado para cada benefactor."
      >
        <Link className="btn btn-sec" to="/ingesta/nuevo">Registrar un ingreso</Link>
        <button type="button" className="btn btn-sec" onClick={restablecer} disabled={estado === 'cargando'}>
          <Icono nombre="refrescar" />
          Recargar desde la base
        </button>
        <button type="button" className="btn btn-sec" onClick={() => descargarActaValidacion(store)}>
          <Icono nombre="descargar" />
          Descargar acta
        </button>
      </Cabecera>

      <div className="pila-16">
        <FlujoTrabajo actual="carga" />
        {/* ── Zona de carga ──────────────────────────────────────────────── */}
        <div className="grid-2">
          <div className="pila-12">
            <button
              type="button"
              className={`dropzone ${encima ? 'encima' : ''}`}
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setEncima(true); }}
              onDragLeave={() => setEncima(false)}
              onDrop={alSoltar}
              disabled={estado === 'cargando'}
            >
              <span className="dropzone-icono">
                {estado === 'cargando' ? <span className="spinner" /> : <Icono nombre="ingesta" />}
              </span>
              <span className="dropzone-titulo">
                {estado === 'cargando' ? 'Procesando…' : 'Suelta el archivo aquí'}
              </span>
              <span className="dropzone-texto">
                Formatos aceptados: .xlsm, .xlsx y .xls. Incluye las hojas del modelo en un solo libro. Se valida en tu navegador
                y luego se guarda en la base de datos.
              </span>
              <span className="btn btn-sec btn-sm" aria-hidden="true">Seleccionar archivo</span>
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsm,.xlsx,.xls"
              className="sr-only"
              onChange={(e) => { procesar(e.target.files?.[0]); e.target.value = ''; }}
            />
            {resultado ? <Aviso tono={resultado.tono}>{resultado.texto}</Aviso> : null}
          </div>

          <Tarjeta titulo="Datos disponibles" sub="Última lectura confirmada de la base de datos.">
            <div className="pila-12">
              <Sello items={[
                { label: 'Fuente', valor: store.meta.archivo.nombre },
                { label: 'Tamaño', valor: `${(store.meta.archivo.bytes / 1024).toFixed(0)} KB` },
                { label: 'Procesado', valor: fechaHora(store.meta.construidoEn) },
                { label: 'Filas', valor: num(totalFilas) },
                { label: 'Lectura', valor: `${acta.duracionMs} ms` },
                { label: 'Modelo', valor: `${store.meta.duracionMs} ms` },
              ]} />
              {store.meta.hojasDesconocidas.length ? (
                <Aviso tono="warn" titulo="Hojas ignoradas">
                  {store.meta.hojasDesconocidas.join(', ')} — no corresponden a ninguna tabla del modelo.
                </Aviso>
              ) : null}
            </div>
          </Tarjeta>
        </div>

        <div className="load-success" role="status"><span className="report-file-icon"><Icono nombre="checkCirculo" tam={24} /></span><div><h2>{acta.ok ? 'Datos validados. Informes preparados.' : 'Revisa la validación de los datos'}</h2><p>{num(totalFilas)} filas organizadas. {acta.avisos ? `${acta.avisos} avisos incluidos en los informes.` : 'Sin avisos de validación.'}</p></div><Link className="btn btn-primario" to="/reportes">Ver informes <Icono nombre="derecha" /></Link></div>
        <details className="disclosure"><summary>Ver las tablas de datos</summary>
        {/* ── Tablas disponibles ──────────────────────────────────────────── */}
        <Tarjeta
          titulo="Tablas disponibles"
          sub="El reconocimiento tolera diferencias de orden, mayúsculas y tildes en los nombres de columna."
          sinPadding
        >
          <div className="tabla-wrap">
            <table className="tabla">
              <thead>
                <tr>
                  <th>Tabla de origen</th>
                  <th>Tabla del modelo</th>
                  <th className="num">Filas</th>
                  <th>Papel en la cadena</th>
                  <th>Columnas no mapeadas</th>
                </tr>
              </thead>
              <tbody>
                {store.meta.hojasReconocidas.map((h) => (
                  <tr key={h.hoja}>
                    <td className="mono">{h.hoja}</td>
                    <td>
                      <span className="fila" style={{ gap: 7 }}>
                        {TABLAS[h.tabla].etiqueta}
                        {HOJAS_OBLIGATORIAS.includes(h.tabla)
                          ? <Etiqueta tono="accent" valor="indispensable" punto={false} />
                          : null}
                      </span>
                    </td>
                    <td className="num">{num(h.filas)}</td>
                    <td className="txt-sm txt-dim">{TABLAS[h.tabla].descripcion}</td>
                    <td className="txt-xs txt-faint">
                      {h.columnasIgnoradas.length ? h.columnasIgnoradas.join(', ') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tarjeta>

        </details>
        <details id="validacion" className="disclosure"><summary>Revisar controles de calidad y avisos ({acta.avisos})</summary>
        {/* ── Acta de validación ─────────────────────────────────────────── */}
        <Tarjeta
          titulo="Acta de validación"
          sub={`${acta.comprobaciones.length} comprobaciones sobre ${num(totalFilas)} filas, ejecutadas en ${acta.duracionMs} ms.`}
          acciones={
            <Etiqueta
              tono={acta.ok ? 'ok' : 'danger'}
              valor={acta.ok ? 'Sin errores bloqueantes' : `${acta.errores} errores`}
            />
          }
        >
          <div className="pila-16">
            {acta.ok ? (
              <Aviso tono="ok" titulo="Los datos cuadran">
                Se ejecutaron {acta.comprobaciones.length} comprobaciones sin errores bloqueantes; {acta.avisos} avisos quedan declarados en el informe. En particular, lo que cada lote declara
                haber distribuido coincide exactamente con la suma de sus líneas de entrega: es la verificación
                que sostiene la trazabilidad, y sin ella ninguna cifra del reporte sería defendible.
              </Aviso>
            ) : (
              <Aviso tono="danger" titulo="Hay incidencias bloqueantes">
                {acta.errores} filas con error y {acta.avisos} con aviso. Los errores impiden afirmar la
                correspondencia entre el dato de origen y el reporte; los avisos se cargan pero quedan
                declarados en el sello de todo informe que se emita.
              </Aviso>
            )}

            {familias.map((f) => (
              <div key={f.familia} className="pila-8">
                <div className="fila-wrap">
                  <h3 className="eyebrow">{f.familia}</h3>
                  <span className="txt-xs txt-faint">
                    {f.comprobaciones.length} comprobaciones
                    {f.errores ? ` · ${f.errores} con error` : ''}
                    {f.avisos ? ` · ${f.avisos} con aviso` : ''}
                  </span>
                </div>

                {f.comprobaciones.map((c) => {
                  const tono = ESTADO_PASO[c.estado];
                  const abierta = expandida === c.id;
                  return (
                    <div
                      key={c.id}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                        background: c.estado === 'ok' ? 'var(--bg2)' : `var(--${tono}-bg)`,
                        borderColor: c.estado === 'ok' ? 'var(--border)' : `var(--${tono}-bd)`,
                      }}
                    >
                      <button
                        type="button"
                        className="entre"
                        style={{
                          width: '100%', padding: '9px 12px', border: 'none',
                          background: 'none', font: 'inherit', textAlign: 'left',
                          cursor: c.total ? 'pointer' : 'default',
                        }}
                        onClick={() => c.total && setExpandida(abierta ? null : c.id)}
                        disabled={!c.total}
                      >
                        <span className="fila" style={{ gap: 9, minWidth: 0 }}>
                          <Icono
                            nombre={c.estado === 'ok' ? 'checkCirculo' : 'alerta'}
                            tam={15}
                            style={{ color: `var(--${tono})`, flex: 'none' }}
                          />
                          <span style={{ minWidth: 0 }}>
                            <span className="txt-sm" style={{ fontWeight: 700, display: 'block' }}>{c.titulo}</span>
                            <span className="txt-xs txt-dim">{c.descripcion}</span>
                          </span>
                        </span>
                        <span className="fila" style={{ gap: 8, flex: 'none' }}>
                          {c.total ? (
                            <>
                              <span className={`badge badge-${tono}`}>{num(c.total)} filas</span>
                              <Icono nombre={abierta ? 'arriba' : 'abajo'} tam={13} />
                            </>
                          ) : (
                            <span className="badge badge-ok">Correcto</span>
                          )}
                        </span>
                      </button>

                      {abierta ? (
                        <div className="tabla-wrap" style={{ borderTop: '1px solid var(--border)', maxHeight: 280 }}>
                          <table className="tabla">
                            <thead>
                              <tr>
                                <th>Origen</th>
                                <th>Registro</th>
                                <th>Qué se detectó</th>
                              </tr>
                            </thead>
                            <tbody>
                              {c.afectadas.map((a, i) => (
                                <tr key={`${a.hoja}-${a.filaHoja}-${i}`}>
                                  <td className="mono" style={{ color: 'var(--info)', whiteSpace: 'nowrap' }}>
                                    {a.hoja}{a.filaHoja ? `:${a.filaHoja}` : ''}
                                  </td>
                                  <td className="mono">{a.id}</td>
                                  <td className="txt-sm">{a.detalle}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {c.total > c.afectadas.length ? (
                            <p className="txt-xs txt-faint" style={{ padding: '9px 12px' }}>
                              Se muestran {c.afectadas.length} de {num(c.total)}. Descarga el acta para verlas todas.
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </Tarjeta>

        </details>
        <div className="grid-2">
          <Link className="link-card" to="/reportes">
            <span className="link-card-icono"><Icono nombre="reporte" /></span>
            <span>
              <span className="link-card-titulo">Tus informes ya están disponibles</span>
              <span className="link-card-sub">Revisa y descarga el resultado preparado para cada benefactor</span>
            </span>
          </Link>
          <Link className="link-card" to="/diccionario">
            <span className="link-card-icono"><Icono nombre="diccionario" /></span>
            <span>
              <span className="link-card-titulo">Diccionario de datos</span>
              <span className="link-card-sub">Las {num(store.tablas.Diccionario.length)} definiciones contra las que se valida</span>
            </span>
          </Link>
        </div>
      </div>
    </>
  );
}
