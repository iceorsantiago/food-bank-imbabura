import { useMemo, useState } from 'react';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Aviso, Segmentado } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { useStore } from '../state/DatosProvider.jsx';
import { ROLES, MATRIZ_ALCANCE, construirVista } from '../lib/scope/policy.js';
import { periodoCompleto } from '../lib/report/generate.js';
import { kg, num } from '../lib/format.js';

/**
 * Alcance por rol.
 *
 * Transparencia sobre la transparencia: publica la política de visibilidad y
 * deja comprobarla. El simulador de abajo construye la vista real de cada rol
 * sobre los datos cargados, así que lo que se ve aquí es exactamente lo que
 * saldría en el informe de ese destinatario, no una descripción de intenciones.
 */

function Celda({ valor }) {
  if (valor === true) {
    return (
      <span className="badge badge-ok">
        <Icono nombre="check" tam={11} /> Sí
      </span>
    );
  }
  if (valor === 'opcional') {
    return (
      <span className="badge badge-warn" title="Se activa expresamente al generar el informe">
        Configurable
      </span>
    );
  }
  return (
    <span className="badge badge-neutral">
      <Icono nombre="cerrar" tam={11} /> No
    </span>
  );
}

export function AlcancePage() {
  const store = useStore();
  const [rol, setRol] = useState('benefactor');
  const [sujeto, setSujeto] = useState(store.tablas.Donantes[0]?.id_donante ?? '');

  const rango = useMemo(() => periodoCompleto(store), [store]);

  const sujetos = rol === 'benefactor'
    ? store.tablas.Donantes.map((d) => ({ id: d.id_donante, nombre: d.nombre_organizacion }))
    : rol === 'organizacion'
      ? store.tablas.Organizaciones.map((o) => ({ id: o.id_organizacion, nombre: o.nombre_organizacion }))
      : [];

  const idActual = rol === 'fundacion'
    ? null
    : (sujetos.some((s) => s.id === sujeto) ? sujeto : sujetos[0]?.id);

  const vista = useMemo(() => {
    try {
      return construirVista(store, { rol, id: idActual, ...rango });
    } catch {
      return null;
    }
  }, [store, rol, idActual, rango]);

  const total = store.tablas.Detalle_entregas.length;
  const visibles = vista?.detalles.length ?? 0;

  return (
    <>
      <Cabecera
        titulo="Alcance por rol"
        sub="El mismo conjunto de datos produce tres verdades distintas según quién pregunte. La política se declara una vez y la respetan las tablas, los gráficos, el Excel y el portal público."
      />

      <div className="pila-16">
        <div className="grid-3">
          {Object.values(ROLES).map((r) => (
            <Tarjeta key={r.id} titulo={r.label}>
              <div className="pila-12">
                <p className="txt-sm txt-dim">{r.descripcion}</p>
                {r.oculta.length ? (
                  <div>
                    <p className="eyebrow" style={{ marginBottom: 6 }}>No puede ver</p>
                    <ul className="pila-4" style={{ paddingLeft: 17 }}>
                      {r.oculta.map((o) => <li key={o} className="txt-xs txt-dim">{o}</li>)}
                    </ul>
                  </div>
                ) : (
                  <p className="badge badge-accent" style={{ alignSelf: 'flex-start' }}>Sin restricciones</p>
                )}
              </div>
            </Tarjeta>
          ))}
        </div>

        <Tarjeta
          titulo="Matriz de visibilidad"
          sub="Cada capacidad y quién la tiene. Es la política completa, sin nada implícito."
          sinPadding
        >
          <div className="tabla-wrap">
            <table className="tabla">
              <thead>
                <tr>
                  <th>Capacidad</th>
                  <th>Fundación</th>
                  <th>Benefactor o aliado</th>
                  <th>Organización receptora</th>
                </tr>
              </thead>
              <tbody>
                {MATRIZ_ALCANCE.map((f) => (
                  <tr key={f.capacidad}>
                    <td>{f.capacidad}</td>
                    <td><Celda valor={f.fundacion} /></td>
                    <td><Celda valor={f.benefactor} /></td>
                    <td><Celda valor={f.organizacion} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tarjeta>

        <Tarjeta
          titulo="Compruébalo"
          sub="Construye la vista real de un destinatario sobre los datos cargados y observa cuánto se reduce."
        >
          <div className="pila-16">
            <div className="fila-wrap">
              <Segmentado
                etiqueta="Rol"
                valor={rol}
                onCambio={setRol}
                opciones={Object.values(ROLES).map((r) => ({ id: r.id, label: r.label }))}
              />
              {sujetos.length ? (
                <select
                  className="select"
                  style={{ width: 'auto', minWidth: 250 }}
                  value={idActual ?? ''}
                  onChange={(e) => setSujeto(e.target.value)}
                  aria-label="Destinatario a simular"
                >
                  {sujetos.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                </select>
              ) : null}
            </div>

            {vista ? (
              <>
                <div className="grid-kpi">
                  <Kpi
                    label="Líneas visibles"
                    valor={visibles}
                    tipo="entero"
                    nota={`de ${num(total)} en el sistema · ${((visibles / total) * 100).toFixed(1)} %`}
                  />
                  <Kpi label="Kg que puede ver" valor={vista.totales.kgEntregados} tipo="kg" unidad="kg" />
                  <Kpi label="Benefactores visibles" valor={vista.totales.nBenefactores} tipo="entero" />
                  <Kpi label="Organizaciones visibles" valor={vista.totales.nOrganizaciones} tipo="entero" />
                </div>

                <div className="barra" aria-label="Proporción de datos visibles para este rol">
                  <div className="barra-relleno" style={{ transform: `scaleX(${total ? visibles / total : 0})` }} />
                </div>
                <p className="txt-xs txt-faint">
                  {rol === 'fundacion'
                    ? 'La Fundación ve el conjunto completo: es su propia operación.'
                    : `Este destinatario ve ${((visibles / total) * 100).toFixed(1)} % de las líneas del sistema (${num(visibles)} de ${num(total)}), y ${kg(vista.totales.kgEntregados)} kg de los ${kg(store.global.kgEntregados)} kg distribuidos.`}
                </p>

                {vista.excluido.length ? (
                  <Aviso tono="info" titulo="Lo que este destinatario nunca verá">
                    <ul className="pila-4" style={{ paddingLeft: 17, marginTop: 4 }}>
                      {vista.excluido.map((x) => <li key={x}>{x}</li>)}
                    </ul>
                  </Aviso>
                ) : null}

                <div>
                  <p className="eyebrow" style={{ marginBottom: 7 }}>Campos ocultos a este rol</p>
                  <div className="fila-wrap">
                    {['observaciones', 'responsable_recepcion', 'responsable_entrega', 'cargo_receptor',
                      'area_contacto', 'email_ficticio', 'valor_entregado_usd', 'id_donante']
                      .map((campo) => {
                        const visible = vista.campoVisible(campo);
                        return (
                          <span key={campo} className={`badge badge-${visible ? 'ok' : 'neutral'}`}>
                            <Icono nombre={visible ? 'check' : 'cerrar'} tam={11} />
                            <code style={{ fontSize: '0.68rem' }}>{campo}</code>
                          </span>
                        );
                      })}
                  </div>
                </div>
              </>
            ) : (
              <p className="txt-sm txt-faint">No se pudo construir la vista para este destinatario.</p>
            )}
          </div>
        </Tarjeta>

        <Aviso tono="ok" titulo="El filtro se aplica en el origen, no en la vista">
          El error habitual es filtrar lo que se muestra pero exportar el conjunto completo. Aquí la vista
          acotada es la única fuente de la que beben el informe en Excel, el modelo de Power BI, los CSV,
          el PDF y el portal: lo que no entra en ella no existe aguas abajo.
        </Aviso>
      </div>
    </>
  );
}
