import { Component } from 'react';
import { Icono } from './Icono.jsx';

/**
 * Límite de error.
 *
 * Una pantalla en blanco durante una demostración es peor que un fallo
 * explicado. Si algo revienta, esto muestra qué pasó, dónde, y deja la vía de
 * salida —volver al panel o recargar— en lugar de dejar la aplicación muerta.
 */
export class LimiteError extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    this.setState({ info });
    // El error queda en consola completo: el resumen en pantalla es para el
    // usuario, la traza es para quien lo va a corregir.
    console.error('[Kernel Nutritivo] Error no controlado en la interfaz:', error, info);
  }

  render() {
    const { error, info } = this.state;
    if (!error) return this.props.children;

    return (
      <div style={{ padding: '48px 24px', display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
        <div className="card" style={{ maxWidth: 640, width: '100%' }}>
          <div className="card-cuerpo pila-12">
            <div className="fila-12">
              <span className="dropzone-icono" style={{ background: 'var(--danger-bg)', color: 'var(--danger)', width: 38, height: 38 }}>
                <Icono nombre="alerta" tam={19} />
              </span>
              <div>
                <h1 style={{ fontSize: '1.1rem' }}>Esta pantalla no pudo dibujarse</h1>
                <p className="txt-sm txt-dim">El resto de la aplicación sigue funcionando.</p>
              </div>
            </div>

            <pre
              className="mono txt-xs"
              style={{
                padding: '11px 13px',
                borderRadius: 'var(--radius)',
                background: 'var(--bg3)',
                border: '1px solid var(--border)',
                overflowX: 'auto',
                whiteSpace: 'pre-wrap',
                color: 'var(--danger)',
              }}
            >
              {String(error?.message ?? error)}
            </pre>

            {info?.componentStack ? (
              <details>
                <summary className="txt-sm" style={{ cursor: 'pointer', color: 'var(--text-dim)' }}>
                  Ver dónde ocurrió
                </summary>
                <pre
                  className="mono txt-xs txt-faint"
                  style={{ marginTop: 8, overflowX: 'auto', whiteSpace: 'pre-wrap', maxHeight: 220 }}
                >
                  {info.componentStack.trim()}
                </pre>
              </details>
            ) : null}

            <div className="fila">
              <button type="button" className="btn btn-primario" onClick={() => window.location.assign('/')}>
                <Icono nombre="panel" />
                Volver al panel
              </button>
              <button type="button" className="btn btn-sec" onClick={() => window.location.reload()}>
                <Icono nombre="refrescar" />
                Recargar
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
