import { useEffect, useRef } from 'react';
import { Icono } from './Icono.jsx';
import { Valor, Vacio } from './ui.jsx';
import { num } from '../lib/format.js';
import { TABLAS } from '../lib/ingest/schema.js';
import { descargarTablaCsv } from '../lib/export/toCsv.js';

/**
 * Cajón de procedencia.
 *
 * Responde la pregunta que sostiene todo el sistema: "¿de dónde salió este
 * número?". Muestra las filas exactas que componen una cifra, cada una con la
 * hoja y el número de fila del archivo cargado, para que cualquiera pueda
 * abrir el Excel original y encontrarlas.
 *
 * Es el criterio 6 del brief —correspondencia entre el dato ingresado y el
 * dato presentado— hecho visible en lugar de prometido.
 */
export function CajonProcedencia({ abierto, onCerrar, titulo, formula, filas, tabla }) {
  const ref = useRef(null);

  useEffect(() => {
    if (!abierto) return undefined;
    const onTecla = (e) => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', onTecla);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', onTecla);
  }, [abierto, onCerrar]);

  if (!abierto) return null;

  const meta = tabla ? TABLAS[tabla] : null;
  // Se muestran los campos del esquema que traen algún valor: enseñar treinta
  // columnas vacías escondería las que sí importan.
  const campos = meta
    ? meta.campos.map((c) => c.campo).filter((campo) => filas.some((f) => f[campo] !== null && f[campo] !== undefined))
    : [...new Set(filas.flatMap((f) => Object.keys(f)))].filter((k) => !k.startsWith('_'));

  const tipoDe = (campo) => {
    const t = meta?.campos.find((c) => c.campo === campo)?.tipo;
    if (t === 'fecha') return 'fecha';
    if (t === 'numero') return campo.startsWith('kg_') ? 'kg'
      : campo.includes('usd') ? 'usd'
      : campo.includes('temperatura') ? 'temp'
      : 'entero';
    return campo.startsWith('id_') || campo.startsWith('numero_') ? 'id' : 'texto';
  };

  const hojas = [...new Set(filas.map((f) => f._origen?.hoja).filter(Boolean))];
  // La procedencia apunta al sistema de registro: la base cuando los datos vienen
  // del backend, la hoja del libro cuando se cargó un archivo. El aviso tiene que
  // decir cuál de los dos, porque «fila 418» y «LOT-00715» no se verifican igual.
  const deBase = filas.length > 0 && filas.every((f) => f._origen?.fuente === 'db');

  return (
    <>
      <div className="cajon-backdrop" role="presentation" onClick={onCerrar} />
      <aside
        className="cajon"
        role="dialog"
        aria-modal="true"
        aria-label={`Procedencia de ${titulo}`}
        ref={ref}
        tabIndex={-1}
      >
        <header className="cajon-head">
          <div style={{ minWidth: 0 }}>
            <p className="eyebrow">Procedencia del dato</p>
            <h2 className="card-title" style={{ marginTop: 3 }}>{titulo}</h2>
            {formula ? (
              <p className="card-sub">
                Fórmula: <code>{formula}</code>
              </p>
            ) : null}
          </div>
          <button type="button" className="icon-btn" onClick={onCerrar} aria-label="Cerrar procedencia">
            <Icono nombre="cerrar" />
          </button>
        </header>

        <div className="cajon-cuerpo">
          <div style={{ padding: '14px 18px' }}>
            <div className="aviso aviso-info">
              <Icono nombre="info" />
              <div className="aviso-cuerpo">
                <p>
                  Esta cifra se compone de <strong>{num(filas.length)}</strong>{' '}
                  {filas.length === 1 ? 'fila' : 'filas'}
                  {hojas.length ? (
                    <> de {hojas.length === 1 ? (deBase ? 'la tabla' : 'la hoja') : (deBase ? 'las tablas' : 'las hojas')}{' '}
                      <strong>{hojas.join(', ')}</strong></>
                  ) : null}
                  {deBase
                    ? ' de la base de datos. La columna «Origen» indica la tabla y la clave primaria de cada registro.'
                    : ' del archivo cargado. La columna «Origen» indica la fila exacta del libro.'}
                </p>
              </div>
            </div>
          </div>

          {filas.length === 0 ? (
            <Vacio titulo="Sin filas de respaldo" texto="Esta cifra no tiene registros asociados en el período seleccionado." />
          ) : (
            <div className="tabla-wrap">
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Origen</th>
                    {campos.map((c) => (
                      <th key={c} className={['kg', 'usd', 'entero', 'temp'].includes(tipoDe(c)) ? 'num' : ''}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filas.slice(0, 300).map((f, i) => (
                    <tr key={f._origen ? `${f._origen.hoja}:${f._origen.fila}` : i}>
                      <td className="mono" style={{ whiteSpace: 'nowrap', color: 'var(--info)' }}>
                        {f._origen ? `${f._origen.hoja}:${f._origen.fila}` : '—'}
                      </td>
                      {campos.map((c) => (
                        <td key={c} className={`${['kg', 'usd', 'entero', 'temp'].includes(tipoDe(c)) ? 'num' : ''} ${tipoDe(c) === 'id' ? 'mono' : ''}`}>
                          <Valor v={f[c]} tipo={tipoDe(c)} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {filas.length > 300 ? (
            <p className="txt-xs txt-faint" style={{ padding: '12px 18px' }}>
              Se muestran las primeras 300 filas de {num(filas.length)}. Exporte a CSV para verlas todas.
            </p>
          ) : null}
        </div>

        <footer className="modal-pie">
          <button
            type="button"
            className="btn btn-sec"
            onClick={() => descargarTablaCsv(
              filas.map((f) => ({
                origen_hoja: f._origen?.hoja ?? '',
                origen_fila: f._origen?.fila ?? '',
                ...Object.fromEntries(campos.map((c) => [c, f[c]])),
              })),
              `procedencia-${titulo}`,
            )}
            disabled={!filas.length}
          >
            <Icono nombre="descargar" />
            Exportar respaldo
          </button>
          <button type="button" className="btn btn-primario" onClick={onCerrar}>Cerrar</button>
        </footer>
      </aside>
    </>
  );
}
