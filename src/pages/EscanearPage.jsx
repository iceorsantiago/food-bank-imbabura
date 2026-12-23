import { useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { Espiga } from '../components/Logo.jsx';
import { LectorQR } from '../components/LectorQR.jsx';
import { PantallaCarga } from '../components/PantallaCarga.jsx';
import { useDatos } from '../state/DatosProvider.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { loteDesdeCodigo } from '../lib/trace/qr.js';
import { recorridoDeLote } from '../lib/trace/estados.js';
import { fechaCorta, kg } from '../lib/format.js';

/**
 * Escanear — la pantalla con la que se empieza en bodega.
 *
 * Fuera del shell a propósito: quien la usa tiene el teléfono en una mano y una
 * caja en la otra. No necesita la barra lateral ni la navegación de la
 * aplicación; necesita un botón grande y el resultado en un toque.
 *
 * Todo lo importante cabe sin desplazar en una pantalla de 390×844, y ningún
 * objetivo táctil baja de 48 px.
 */
export function EscanearPage() {
  const { store, estado } = useDatos();
  const { autenticado, modulo, sujetoId } = useSesion();
  const { pathname } = useLocation();
  const navegar = useNavigate();
  const [texto, setTexto] = useState('');
  const [error, setError] = useState(null);

  const acotado = Boolean(modulo?.rol && modulo.rol !== 'fundacion' && sujetoId);

  /** Los lotes que esta cuenta puede seguir. */
  const misLotes = useMemo(() => {
    if (!store) return [];
    if (!acotado) return store.tablas.Lotes;
    if (modulo.rol === 'benefactor') return store.idx.lotesPorDonante.get(sujetoId) ?? [];
    const lineas = store.idx.detallesPorOrganizacion.get(sujetoId) ?? [];
    const ids = new Set(lineas.map((d) => d.id_lote));
    return store.tablas.Lotes.filter((l) => ids.has(l.id_lote));
  }, [store, acotado, modulo, sujetoId]);

  /** Lo último que entró: en bodega casi siempre se escanea algo reciente. */
  const recientes = useMemo(
    () => [...misLotes]
      .filter((l) => l.fecha_recepcion)
      .sort((a, b) => b.fecha_recepcion - a.fecha_recepcion)
      .slice(0, 6),
    [misLotes],
  );

  if (!autenticado) return <Navigate to="/acceso" replace state={{ desde: pathname }} />;
  if (estado !== 'listo' || !store) return <PantallaCarga />;

  const abrir = (codigo) => {
    const id = loteDesdeCodigo(codigo) ?? String(codigo ?? '').trim();
    if (!id) return;
    const lote = store.por.lote.get(id) ?? store.por.lote.get(id.toUpperCase());
    if (!lote) {
      setError(`No encontramos «${id}» entre tus lotes. Revisa la etiqueta o escribe el código.`);
      return;
    }
    setError(null);
    navegar(`/escanear/${encodeURIComponent(lote.id_lote)}`);
  };

  return (
    <div className="modo-campo">
      <header className="campo-barra">
        <span className="campo-marca"><Espiga tam={20} /></span>
        <div className="campo-barra-texto">
          <strong>Escanear lote</strong>
          <span>{store.tablas.Lotes.length ? `${misLotes.length} lotes en tu alcance` : 'Sin lotes'}</span>
        </div>
        <Link to="/" className="campo-salir" aria-label="Salir del modo bodega">
          <Icono nombre="cerrar" tam={20} />
        </Link>
      </header>

      <main className="campo-cuerpo">
        <section className="campo-escaner">
          <LectorQR onLeer={abrir} />
          <p className="campo-pista">
            Apunta a la etiqueta de la caja. También puedes escribir el código.
          </p>
        </section>

        <form
          className="campo-manual"
          onSubmit={(e) => { e.preventDefault(); abrir(texto); }}
        >
          <label className="campo-etiqueta" htmlFor="codigo-lote">Código del lote</label>
          <div className="campo-fila">
            <input
              id="codigo-lote"
              className="input campo-input"
              value={texto}
              onChange={(e) => { setTexto(e.target.value); setError(null); }}
              placeholder="LOT-00001"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck="false"
              enterKeyHint="go"
            />
            <button type="submit" className="btn btn-primario campo-boton" disabled={!texto.trim()}>
              Abrir
            </button>
          </div>
          {error ? <p className="campo-error" role="alert">{error}</p> : null}
        </form>

        {recientes.length ? (
          <section className="campo-recientes">
            <h2 className="campo-titulo">Últimos lotes recibidos</h2>
            <ul className="campo-lista">
              {recientes.map((l) => {
                const { actual, confirmados } = recorridoDeLote(
                  (store.eventos ?? []).filter((e) => e.id_lote === l.id_lote),
                );
                return (
                  <li key={l.id_lote}>
                    <Link to={`/escanear/${encodeURIComponent(l.id_lote)}`} className="campo-item">
                      <span className="campo-item-icono"><Icono nombre="lote" tam={18} /></span>
                      <span className="campo-item-texto">
                        <strong>{l.producto ?? l.id_lote}</strong>
                        <span className="mono">{l.id_lote}</span>
                        <span>
                          {kg(l.kg_aceptados)} kg · {fechaCorta(l.fecha_recepcion)}
                        </span>
                      </span>
                      <span className={`campo-pastilla ${actual ? 'es-hecho' : 'es-pendiente'}`}>
                        {actual ? actual.label : 'Sin confirmar'}
                        <small>{confirmados}/5</small>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </main>
    </div>
  );
}
