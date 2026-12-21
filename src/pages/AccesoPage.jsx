import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Logo } from '../components/Logo.jsx';
import { useSesion } from '../state/SesionProvider.jsx';

/**
 * Pantalla de acceso.
 *
 * Login real: correo + clave contra /api/login. La contraseña siempre se
 * comprueba en el backend; las cuentas las crea fundación en «Cuentas y roles».
 */
export function AccesoPage() {
  const { entrar, autenticado } = useSesion();
  const [correo, setCorreo] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  if (autenticado) return <Navigate to="/seleccionar" replace />;

  const enviar = async (e) => {
    e.preventDefault();
    setCargando(true);
    setError(null);
    try {
      await entrar({ correo, clave });
    } catch (err) {
      setError(err?.message ?? 'No se pudo entrar.');
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="acceso-pantalla">
      <div className="acceso-shell">
        {/* Panel de marca: nombre y una sola frase. Nada más. */}
        <aside className="acceso-marca">
          <Logo tam={40} tono="claro" />
          <p className="acceso-marca-frase">
            Cada kilo, desde quien lo dona hasta quien lo come.
          </p>
        </aside>

        <div className="acceso-card">
          <h1 className="acceso-titulo">Bienvenido</h1>
          <p className="acceso-sub">Entra y elige con qué módulo vas a trabajar.</p>

          <form className="acceso-form" onSubmit={enviar}>
            <label className="campo">
              <span className="campo-label">Correo</span>
              <input
                type="email"
                className="input"
                value={correo}
                onChange={(e) => { setCorreo(e.target.value); setError(null); }}
                placeholder="tu.correo@bancoalimentos.org"
                autoComplete="username"
                required
              />
            </label>

            <label className="campo">
              <span className="campo-label">Contraseña</span>
              <input
                type="password"
                className="input"
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>

            {error ? <p className="acceso-error" role="alert">{error}</p> : null}

            <button type="submit" className="btn btn-primario btn-lg" disabled={cargando}>
              {cargando ? 'Entrando…' : 'Entrar'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
