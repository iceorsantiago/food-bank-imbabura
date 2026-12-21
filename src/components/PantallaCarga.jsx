import { Icono } from './Icono.jsx';
import { Espiga } from './Logo.jsx';
import { ETAPAS, useDatos } from '../state/DatosProvider.jsx';

/**
 * Pantalla de arranque.
 *
 * Muestra las etapas reales del pipeline mientras corren, no una animación
 * decorativa: quien mira la demo ve que el sistema está leyendo, validando y
 * modelando un archivo de verdad.
 */
export function PantallaCarga() {
  const { etapa, estado, error, restablecer } = useDatos();
  const iActual = ETAPAS.findIndex((e) => e.id === etapa);

  if (estado === 'error') {
    return (
      <div className="pantalla-carga">
        <div className="carga-caja" style={{ maxWidth: '46ch', textAlign: 'center' }}>
          <span className="dropzone-icono" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
            <Icono nombre="alerta" tam={22} />
          </span>
          <h1 style={{ fontSize: '1.15rem' }}>No se pudo preparar la base</h1>
          <p className="txt-sm txt-dim">{error?.message ?? 'Error desconocido al leer el libro de datos.'}</p>
          <button type="button" className="btn btn-primario" onClick={restablecer}>
            <Icono nombre="refrescar" />
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pantalla-carga">
      <div className="carga-caja">
        <span className="sidebar-mark" style={{ width: 44, height: 44 }}>
          <Espiga tam={26} />
        </span>
        <div style={{ textAlign: 'center' }}>
          <h1 style={{ fontSize: '1.2rem' }}>Kernel Nutritivo</h1>
          <p className="txt-sm txt-faint">Preparando la base de trazabilidad</p>
        </div>

        <ol className="pila-8" style={{ marginTop: 8, listStyle: 'none' }}>
          {ETAPAS.filter((e) => e.id !== 'listo').map((e, i) => {
            const hecha = i < iActual;
            const actual = i === iActual;
            return (
              <li key={e.id} className="fila carga-pasos" style={{ opacity: hecha || actual ? 1 : 0.4 }}>
                {hecha ? (
                  <Icono nombre="checkCirculo" tam={16} style={{ color: 'var(--accent)' }} />
                ) : actual ? (
                  <span className="spinner" style={{ width: 16, height: 16 }} />
                ) : (
                  <span
                    aria-hidden="true"
                    style={{
                      width: 16, height: 16, borderRadius: '50%',
                      border: '1.5px solid var(--border-hi)', flex: 'none',
                    }}
                  />
                )}
                <span>{e.label}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
