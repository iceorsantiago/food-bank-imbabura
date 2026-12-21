import { useDeferredValue, useMemo, useState } from 'react';
import { Icono } from './Icono.jsx';
import { Valor, Vacio } from './ui.jsx';
import { normaliza, num } from '../lib/format.js';
import { descargarTablaCsv } from '../lib/export/toCsv.js';

/**
 * Tabla de registros.
 *
 * Un solo componente para las nueve pantallas de consulta: ordenación,
 * búsqueda, filtros por columna, paginación, totales y exportación. Dos cosas
 * la separan de una tabla cualquiera:
 *
 *   · cada fila puede abrir su procedencia —la hoja y la fila exactas del
 *     archivo de origen—, que es lo que hace auditable cualquier cifra;
 *   · la exportación respeta el filtro activo, para que lo que se descarga sea
 *     exactamente lo que se está viendo y no el conjunto completo.
 */

const NUMERICOS = new Set(['kg', 'usd', 'entero', 'num', 'pct', 'decimal', 'temp']);
const POR_PAGINA = [25, 50, 100, 250];

function comparar(a, b) {
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (a instanceof Date && b instanceof Date) return a - b;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'es', { numeric: true });
}

export function Tabla({
  columnas,
  filas,
  titulo,
  sub,
  filtros = [],
  buscarEn,
  totalizar = [],
  ordenInicial,
  onFila,
  onProcedencia,
  acciones,
  nombreExport = 'tabla',
  porPaginaInicial = 50,
  denso = false,
  vacio,
}) {
  const [consulta, setConsulta] = useState('');
  const [seleccion, setSeleccion] = useState({});
  const [orden, setOrden] = useState(ordenInicial ?? { clave: null, dir: 'asc' });
  const [pagina, setPagina] = useState(0);
  const [porPagina, setPorPagina] = useState(porPaginaInicial);

  // La búsqueda sobre 900 filas se nota al teclear; diferirla mantiene el
  // campo de texto respondiendo mientras la tabla se recalcula.
  const consultaDiferida = useDeferredValue(consulta);

  const camposBusqueda = buscarEn ?? columnas.map((c) => c.clave);

  const filtradas = useMemo(() => {
    let out = filas;

    for (const [campo, valor] of Object.entries(seleccion)) {
      if (!valor) continue;
      out = out.filter((f) => String(f[campo] ?? '') === valor);
    }

    const q = normaliza(consultaDiferida);
    if (q) {
      out = out.filter((f) =>
        camposBusqueda.some((c) => {
          const v = f[c];
          if (v === null || v === undefined) return false;
          if (v instanceof Date) return false;
          return normaliza(v).includes(q);
        }));
    }

    if (orden.clave) {
      out = [...out].sort((a, b) => {
        const r = comparar(a[orden.clave], b[orden.clave]);
        return orden.dir === 'asc' ? r : -r;
      });
    }
    return out;
  }, [filas, seleccion, consultaDiferida, orden, columnas, camposBusqueda]);

  const totales = useMemo(() => {
    if (!totalizar.length) return null;
    const acc = {};
    for (const clave of totalizar) {
      acc[clave] = filtradas.reduce((s, f) => {
        const v = f[clave];
        return s + (typeof v === 'number' && Number.isFinite(v) ? v : 0);
      }, 0);
    }
    return acc;
  }, [filtradas, totalizar]);

  const paginas = Math.max(1, Math.ceil(filtradas.length / porPagina));
  const paginaSegura = Math.min(pagina, paginas - 1);
  const visibles = filtradas.slice(paginaSegura * porPagina, (paginaSegura + 1) * porPagina);

  const ordenar = (clave) => {
    setOrden((o) => (o.clave === clave
      ? { clave, dir: o.dir === 'asc' ? 'desc' : 'asc' }
      : { clave, dir: NUMERICOS.has(columnas.find((c) => c.clave === clave)?.tipo) ? 'desc' : 'asc' }));
    setPagina(0);
  };

  const exportar = () => {
    descargarTablaCsv(
      filtradas,
      `${nombreExport}${filtradas.length !== filas.length ? '-filtrado' : ''}`,
      columnas.map((c) => ({ clave: c.clave, label: c.label })),
    );
  };

  const hayFiltro = consulta || Object.values(seleccion).some(Boolean);

  return (
    <section className="card">
      {titulo ? (
        <header className="card-head">
          <div>
            <h2 className="card-title">{titulo}</h2>
            {sub ? <p className="card-sub">{sub}</p> : null}
          </div>
          {acciones ? <div className="fila">{acciones}</div> : null}
        </header>
      ) : null}

      <div className="tabla-barra no-print">
        <div className="buscar-wrap">
          <Icono nombre="buscar" />
          <input
            className="input input-buscar"
            value={consulta}
            onChange={(e) => { setConsulta(e.target.value); setPagina(0); }}
            placeholder="Buscar…"
            aria-label="Buscar en la tabla"
            type="search"
          />
        </div>

        {filtros.map((f) => (
          <select
            key={f.campo}
            className="select"
            style={{ width: 'auto', minWidth: 132 }}
            value={seleccion[f.campo] ?? ''}
            onChange={(e) => { setSeleccion((s) => ({ ...s, [f.campo]: e.target.value })); setPagina(0); }}
            aria-label={f.label}
          >
            <option value="">{f.label}: todos</option>
            {f.opciones.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        ))}

        {hayFiltro ? (
          <button type="button" className="btn btn-fantasma btn-sm" onClick={() => { setConsulta(''); setSeleccion({}); setPagina(0); }}>
            <Icono nombre="cerrar" />
            Limpiar
          </button>
        ) : null}

        <span className="crece" />
        <span className="txt-xs txt-faint nowrap">
          {num(filtradas.length)}
          {filtradas.length !== filas.length ? ` de ${num(filas.length)}` : ''} registros
        </span>
        <button type="button" className="btn btn-sec btn-sm" onClick={exportar} title="Exporta exactamente lo que se está viendo">
          <Icono nombre="descargar" />
          CSV
        </button>
      </div>

      {filtradas.length === 0 ? (
        vacio ?? <Vacio titulo="Sin coincidencias" texto="Ningún registro cumple los filtros activos." />
      ) : (
        <>
          <div className="tabla-wrap">
            <table className="tabla">
              <thead>
                <tr>
                  {onProcedencia ? <th style={{ width: 34 }}><span className="sr-only">Procedencia</span></th> : null}
                  {columnas.map((c) => {
                    const esNum = NUMERICOS.has(c.tipo);
                    const activa = orden.clave === c.clave;
                    return (
                      <th
                        key={c.clave}
                        className={`${esNum ? 'num' : ''} ${c.orden === false ? '' : 'ordenable'}`}
                        onClick={c.orden === false ? undefined : () => ordenar(c.clave)}
                        aria-sort={activa ? (orden.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                        title={c.ayuda}
                      >
                        {c.label}
                        {activa ? <span className="orden-flecha" aria-hidden="true">{orden.dir === 'asc' ? '↑' : '↓'}</span> : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visibles.map((fila, i) => (
                  <tr
                    key={fila.__k ?? fila[columnas[0].clave] ?? i}
                    className={onFila ? 'clicable' : ''}
                    onClick={onFila ? () => onFila(fila) : undefined}
                  >
                    {onProcedencia ? (
                      <td>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 22, height: 22, border: 'none', background: 'none' }}
                          title={`Ver la procedencia de esta fila${fila._origen ? ` (${fila._origen.hoja}:${fila._origen.fila})` : ''}`}
                          onClick={(e) => { e.stopPropagation(); onProcedencia(fila); }}
                        >
                          <Icono nombre="ojo" tam={13} />
                        </button>
                      </td>
                    ) : null}
                    {columnas.map((c) => (
                      <td
                        key={c.clave}
                        className={`${NUMERICOS.has(c.tipo) ? 'num' : ''} ${c.tipo === 'id' ? 'mono' : ''}`}
                        style={denso ? { paddingTop: 5, paddingBottom: 5 } : undefined}
                      >
                        {c.render ? c.render(fila) : <Valor v={fila[c.clave]} tipo={c.tipo} sufijo={c.sufijo} />}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {totales ? (
                <tfoot>
                  <tr>
                    {onProcedencia ? <td /> : null}
                    {columnas.map((c, i) => (
                      <td key={c.clave} className={NUMERICOS.has(c.tipo) ? 'num' : ''}>
                        {i === 0 ? (hayFiltro ? 'Total filtrado' : 'Total')
                          : totalizar.includes(c.clave) ? <Valor v={totales[c.clave]} tipo={c.tipo} /> : null}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>

          {filtradas.length > POR_PAGINA[0] ? (
            <div className="tabla-pie no-print">
              <div className="fila">
                <label className="fila txt-xs">
                  Filas por página
                  <select
                    className="select"
                    style={{ width: 'auto', height: 26, fontSize: '0.75rem' }}
                    value={porPagina}
                    onChange={(e) => { setPorPagina(Number(e.target.value)); setPagina(0); }}
                  >
                    {POR_PAGINA.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              </div>
              <div className="fila">
                <span className="txt-xs">
                  {num(paginaSegura * porPagina + 1)}–{num(Math.min((paginaSegura + 1) * porPagina, filtradas.length))} de {num(filtradas.length)}
                </span>
                <button type="button" className="btn btn-sec btn-sm" disabled={paginaSegura === 0} onClick={() => setPagina(paginaSegura - 1)}>
                  Anterior
                </button>
                <button type="button" className="btn btn-sec btn-sm" disabled={paginaSegura >= paginas - 1} onClick={() => setPagina(paginaSegura + 1)}>
                  Siguiente
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
