import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { Logo } from '../components/Logo.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { useDatos } from '../state/DatosProvider.jsx';
import { LISTA_MODULOS, esAdministracion } from '../lib/scope/modulos.js';

/**
 * Selección de módulo (solo fundación).
 *
 * El rol y el sujeto vienen de la cuenta: un benefactor no elige a qué
 * donante ver, entra directo a lo suyo. Fundación opera o previsualiza un
 * módulo acotado eligiendo el sujeto.
 */
export function SeleccionModuloPage() {
  const { usuario, autenticado, modulo, elegirModulo, salir } = useSesion();
  const { store } = useDatos();
  const navigate = useNavigate();
  const [sujetos, setSujetos] = useState({});

  if (!autenticado) return <Navigate to="/acceso" replace />;
  if (modulo) return <Navigate to={modulo.inicio} replace />;
  // Solo fundación llega aquí sin módulo (entrar() ya fija el de acotados).
  if (usuario?.rol !== 'fundacion') return <Navigate to="/" replace />;

  const opcionesDe = (m) => {
    if (!store || esAdministracion(m)) return [];
    return m.sujeto === 'Donantes'
      ? store.tablas.Donantes.map((d) => ({ id: d.id_donante, nombre: d.nombre_organizacion }))
      : store.tablas.Organizaciones.map((o) => ({ id: o.id_organizacion, nombre: o.nombre_organizacion }));
  };

  const entrar = (m) => {
    const opciones = opcionesDe(m);
    const sujeto = esAdministracion(m) ? null : (sujetos[m.id] ?? opciones[0]?.id ?? null);
    if (!esAdministracion(m) && !sujeto) return;
    elegirModulo(m.id, sujeto);
    navigate(m.inicio, { replace: true });
  };

  return (
    <div className="selector-pantalla">
      <div className="selector-centro">
        <header className="selector-cabecera">
          <Logo tam={38} />
          <h1 className="selector-titulo">¿Con qué módulo entras?</h1>
          <p className="selector-sub">
            Hola, {usuario?.nombre ?? 'de nuevo'}. Cada módulo ve un conjunto de datos distinto.
          </p>
        </header>

        <div className="selector-grid">
          {LISTA_MODULOS.map((m) => {
            const opciones = opcionesDe(m);
            return (
              <article key={m.id} className="modulo-card">
                <span className="modulo-card-icono"><Icono nombre={m.icono} tam={20} /></span>
                <h2 className="modulo-card-titulo">{m.label}</h2>
                <p className="modulo-card-desc">{m.resumen}</p>

                {opciones.length ? (
                  <label className="campo">
                    <span className="campo-label">
                      {m.sujeto === 'Donantes' ? 'Organización donante a previsualizar' : 'Organización a previsualizar'}
                    </span>
                    <select
                      className="select"
                      value={sujetos[m.id] ?? opciones[0]?.id ?? ''}
                      onChange={(e) => setSujetos((s) => ({ ...s, [m.id]: e.target.value }))}
                    >
                      {opciones.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
                    </select>
                  </label>
                ) : null}

                <button type="button" className="btn btn-sec modulo-card-btn" onClick={() => entrar(m)}>
                  Entrar
                  <Icono nombre="derecha" />
                </button>
              </article>
            );
          })}
        </div>

        <div className="selector-pie">
          <button type="button" className="btn btn-fantasma btn-sm" onClick={salir}>
            Salir e identificarse con otra cuenta
          </button>
        </div>
      </div>
    </div>
  );
}
