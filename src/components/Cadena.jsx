import { Link } from 'react-router-dom';
import { Icono } from './Icono.jsx';
import { Valor, Etiqueta } from './ui.jsx';
import { EVIDENCIA } from '../lib/trace/chain.js';
import { fechaCorta, num } from '../lib/format.js';

/**
 * Cadena de trazabilidad.
 *
 * Dibuja los diez puntos de control que la Fundación reconoce como su proceso
 * —de la organización donante a la organización beneficiaria— y, en cada uno,
 * declara con qué nivel de evidencia puede sostenerlo:
 *
 *   ✓ evidenciado  tiene fecha y documento propios en la base
 *   ◐ derivado     se deduce de columnas existentes, sin evento propio
 *   ○ sin evidencia requiere una captura que hoy no se hace
 *
 * Declarar los huecos es deliberado. Una cadena con diez flechas idénticas
 * sugiere diez hechos probados; esta distingue lo que consta de lo que se
 * infiere, que es lo que un auditor necesita ver.
 */

const TONO_CLASE = { ok: 'ok', info: 'info', warn: 'warn' };

function marcaValor(dato) {
  if (dato.pct) return 'pct';
  if (dato.kg) return 'kg';
  if (dato.usd) return 'usd';
  if (dato.num) return 'entero';
  if (dato.fecha) return 'fecha';
  if (dato.temp) return 'temp';
  if (dato.estado) return 'estado';
  if (dato.mono) return 'id';
  return 'texto';
}

export function Cadena({ cadena, mostrarInternos = true }) {
  const { puntos, cobertura } = cadena;

  return (
    <div>
      <div className="entre" style={{ marginBottom: 16, flexWrap: 'wrap' }}>
        <div className="fila-wrap" aria-label="Cobertura de evidencia de la cadena">
          <span className="badge badge-ok">
            <span aria-hidden="true">✓</span> {cobertura.evidenciados} evidenciados
          </span>
          {cobertura.derivados ? (
            <span className="badge badge-info">
              <span aria-hidden="true">◐</span> {cobertura.derivados} derivado{cobertura.derivados > 1 ? 's' : ''}
            </span>
          ) : null}
          {cobertura.ausentes ? (
            <span className="badge badge-warn">
              <span aria-hidden="true">○</span> {cobertura.ausentes} sin evidencia directa
            </span>
          ) : null}
          <span className="txt-xs txt-faint">de {cobertura.total} puntos de control</span>
        </div>
      </div>

      <ol className="cadena" style={{ listStyle: 'none' }}>
        {puntos.map((p, i) => {
          const ev = EVIDENCIA[p.evidencia];
          const tono = TONO_CLASE[ev.tono];
          const ultimo = i === puntos.length - 1;
          const datos = p.datos.filter((d) => {
            if (d.valor === null || d.valor === undefined || d.valor === '') return false;
            return mostrarInternos || !d.interno;
          });

          return (
            <li
              key={p.id}
              className="cadena-eslabon"
              style={p.esAncla ? { background: 'var(--accent-bg)', borderRadius: 'var(--radius)', margin: '0 -10px', padding: '8px 10px 0' } : undefined}
            >
              <div className="cadena-riel">
                <span
                  className={`cadena-nodo ${p.alerta ? 'alerta' : ''} ${p.fin ? 'fin' : ''}`}
                  style={p.evidencia !== 'evidenciado' ? {
                    borderColor: `var(--${tono}-bd)`,
                    background: `var(--${tono}-bg)`,
                    color: `var(--${tono})`,
                    borderStyle: p.evidencia === 'ausente' ? 'dashed' : 'solid',
                  } : undefined}
                  title={`${p.n}. ${p.etapa} — ${ev.label}`}
                >
                  <Icono nombre={p.icono} />
                </span>
                {!ultimo ? (
                  <span
                    className="cadena-hilo"
                    style={puntos[i + 1].evidencia === 'ausente'
                      ? { background: 'transparent', borderLeft: '1.5px dashed var(--warn-bd)', width: 0 }
                      : undefined}
                  />
                ) : null}
              </div>

              <details className="cadena-cuerpo checkpoint-detail" open={p.esAncla || undefined}>
                <summary className="entre" style={{ alignItems: 'flex-start', gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <p className="cadena-etapa">
                      {String(p.n).padStart(2, '0')} · {p.etapa}
                    </p>
                    <p className="cadena-titulo">{p.titulo}</p>
                  </div>
                  <div className="fila" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {p.fecha ? (
                      <span className="badge badge-neutral" title={p.fechaLabel}>
                        <Icono nombre="calendario" tam={11} />
                        {fechaCorta(p.fecha)}
                      </span>
                    ) : null}
                    <span className={`badge badge-${tono}`} title={ev.descripcion}>
                      <span aria-hidden="true">{ev.marca}</span>
                      {ev.label}
                    </span>
                  </div>
                </summary>

                {p.documento ? (
                  <p className="fila" style={{ marginTop: 8, gap: 7 }}>
                    <Icono nombre="archivo" tam={13} style={{ color: 'var(--accent)' }} />
                    <span className="txt-xs txt-faint">{p.documento.label}:</span>
                    <span className="id-chip">{p.documento.valor}</span>
                  </p>
                ) : null}

                {datos.length ? (
                  <div className="cadena-meta">
                    {datos.map((d) => (
                      <span className="cadena-dato" key={d.label}>
                        <span className="cadena-dato-label">{d.label}</span>
                        <span
                          className="cadena-dato-valor"
                          style={d.alerta ? { color: 'var(--warn)' } : undefined}
                        >
                          <Valor v={d.valor} tipo={marcaValor(d)} sufijo={d.sufijo} signo={d.signo} />
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}

                {p.nota ? (
                  <p
                    className="txt-xs"
                    style={{
                      marginTop: 9,
                      padding: '7px 10px',
                      borderRadius: 'var(--radius)',
                      background: `var(--${tono}-bg)`,
                      border: `1px solid var(--${tono}-bd)`,
                      color: 'var(--text-dim)',
                      maxWidth: '72ch',
                    }}
                  >
                    <strong style={{ color: `var(--${tono})` }}>{ev.label}. </strong>
                    {p.nota}
                  </p>
                ) : null}

                <p className="txt-xs txt-faint" style={{ marginTop: 7 }}>
                  <span className="eyebrow" style={{ fontSize: '0.6rem' }}>Origen del dato</span>{' '}
                  <code style={{ fontSize: '0.72rem' }}>{p.fuente}</code>
                </p>

                {p.ruta && mostrarInternos ? (
                  <p style={{ marginTop: 7 }}>
                    <Link to={p.ruta} className="txt-xs fila" style={{ gap: 5, display: 'inline-flex' }}>
                      Ver registros
                      <Icono nombre="derecha" tam={11} />
                    </Link>
                  </p>
                ) : null}
              </details>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Versión compacta para la ficha de un actor o un listado. */
export function CadenaResumen({ cadena }) {
  const { puntos, cobertura, totales } = cadena;
  return (
    <div className="pila-8">
      <div className="fila-wrap" style={{ gap: 3 }}>
        {puntos.map((p) => {
          const ev = EVIDENCIA[p.evidencia];
          const tono = TONO_CLASE[ev.tono];
          return (
            <span
              key={p.id}
              title={`${p.n}. ${p.etapa} — ${ev.label}`}
              style={{
                width: 22, height: 22,
                display: 'grid', placeItems: 'center',
                borderRadius: 'var(--radius-sm)',
                background: `var(--${tono}-bg)`,
                border: `1px solid var(--${tono}-bd)`,
                color: `var(--${tono})`,
                fontSize: '0.62rem', fontWeight: 800,
              }}
            >
              {p.n}
            </span>
          );
        })}
      </div>
      <p className="txt-xs txt-faint">
        {cobertura.evidenciados} de {cobertura.total} puntos con evidencia documental ·{' '}
        {num(totales.nLineas)} líneas trazadas
      </p>
    </div>
  );
}

/** Leyenda de los niveles de evidencia, para pantallas que muestran la cadena. */
export function LeyendaEvidencia() {
  return (
    <div className="pila-8">
      {Object.values(EVIDENCIA).map((e) => (
        <div key={e.id} className="fila" style={{ alignItems: 'flex-start', gap: 9 }}>
          <Etiqueta tono={TONO_CLASE[e.tono]} valor={e.label} punto={false}>
            <span aria-hidden="true">{e.marca}</span> {e.label}
          </Etiqueta>
          <span className="txt-xs txt-dim" style={{ maxWidth: '52ch' }}>{e.descripcion}</span>
        </div>
      ))}
    </div>
  );
}
