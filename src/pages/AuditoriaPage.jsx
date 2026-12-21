import { useState } from 'react';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Aviso, Vacio, Etiqueta } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { useDatos, useStore } from '../state/DatosProvider.jsx';
import { huellaCorta } from '../lib/bitacora.js';
import { fechaHora, num } from '../lib/format.js';

/**
 * Bitácora.
 *
 * Registro encadenado de lo que pasó en la sesión: qué se cargó, qué se emitió
 * y con qué huella. Cada entrada guarda el hash de la anterior, como un libro
 * de actas foliado: alterar un registro pasado invalida todos los siguientes y
 * la verificación lo detecta.
 *
 * Es lo que permite responder a un auditor "este informe salió de esta carga,
 * y esta carga no se ha tocado".
 */

const ICONO_TIPO = { carga: 'ingesta', emision: 'reporte', 'emision-lote': 'capas' };
const TONO_TIPO = { carga: 'info', emision: 'ok', 'emision-lote': 'accent' };

export function AuditoriaPage() {
  const { entradasBitacora, verificarBitacora } = useDatos();
  const store = useStore();
  const [verificacion, setVerificacion] = useState(null);
  const [comprobando, setComprobando] = useState(false);

  const verificar = async () => {
    setComprobando(true);
    const r = await verificarBitacora();
    setVerificacion(r);
    setComprobando(false);
  };

  const cargas = entradasBitacora.filter((e) => e.tipo === 'carga').length;
  const emisiones = entradasBitacora.filter((e) => e.tipo.startsWith('emision')).length;

  return (
    <>
      <Cabecera
        titulo="Bitácora"
        sub="Todo lo que ocurrió en esta sesión, encadenado por hash. Ninguna entrada se puede modificar sin romper la cadena."
      >
        <button type="button" className="btn btn-primario" onClick={verificar} disabled={comprobando || !entradasBitacora.length}>
          {comprobando ? <span className="spinner" /> : <Icono nombre="alcance" />}
          Verificar integridad
        </button>
      </Cabecera>

      <div className="pila-16">
        <div className="grid-kpi">
          <Kpi label="Entradas" valor={entradasBitacora.length} tipo="entero" />
          <Kpi label="Cargas de datos" valor={cargas} tipo="entero" />
          <Kpi label="Reportes emitidos" valor={emisiones} tipo="entero" />
          <Kpi
            label="Origen actual"
            valor={store.meta.hojasReconocidas.length}
            tipo="entero"
            unidad="hojas"
            nota={store.meta.archivo.nombre}
          />
        </div>

        {verificacion ? (
          verificacion.intacta ? (
            <Aviso tono="ok" titulo="Cadena íntegra">
              Se recalcularon los {entradasBitacora.length} hashes y todos coinciden con los almacenados.
              Ninguna entrada fue alterada después de escribirse.
            </Aviso>
          ) : (
            <Aviso tono="danger" titulo={`Cadena rota en la entrada ${verificacion.rota}`}>
              El hash recalculado no coincide con el almacenado. A partir de ese punto, el registro no es confiable.
            </Aviso>
          )
        ) : null}

        <Tarjeta
          titulo="Registro de la sesión"
          sub="Cada entrada enlaza con la anterior mediante su hash, en orden de ocurrencia."
        >
          {entradasBitacora.length === 0 ? (
            <Vacio icono="auditoria" titulo="Sin entradas todavía" texto="Carga un archivo o emite un reporte para ver el registro." />
          ) : (
            <ol className="cadena" style={{ listStyle: 'none' }}>
              {[...entradasBitacora].reverse().map((e, i, arr) => (
                <li key={e.n} className="cadena-eslabon">
                  <div className="cadena-riel">
                    <span className={`cadena-nodo ${e.tipo === 'carga' ? '' : 'fin'}`}>
                      <Icono nombre={ICONO_TIPO[e.tipo] ?? 'archivo'} />
                    </span>
                    {i < arr.length - 1 ? <span className="cadena-hilo" /> : null}
                  </div>
                  <div className="cadena-cuerpo">
                    <div className="entre" style={{ alignItems: 'flex-start', gap: 10 }}>
                      <div style={{ minWidth: 0 }}>
                        <p className="cadena-etapa">
                          Entrada {String(e.n).padStart(3, '0')} · {fechaHora(e.momento)}
                        </p>
                        <p className="cadena-titulo">{e.titulo}</p>
                      </div>
                      <Etiqueta tono={TONO_TIPO[e.tipo] ?? 'neutral'} valor={e.tipo.replace('-', ' ')} />
                    </div>

                    {e.detalle ? <p className="txt-sm txt-dim" style={{ marginTop: 6 }}>{e.detalle}</p> : null}
                    {e.origen ? <p className="txt-xs txt-faint" style={{ marginTop: 4 }}>Origen: {e.origen}</p> : null}

                    <div className="cadena-meta" style={{ marginTop: 9 }}>
                      <span className="cadena-dato">
                        <span className="cadena-dato-label">Hash de esta entrada</span>
                        <span className="cadena-dato-valor mono" style={{ color: 'var(--accent)' }}>
                          {huellaCorta(e.hash)}
                        </span>
                      </span>
                      <span className="cadena-dato">
                        <span className="cadena-dato-label">Enlaza con</span>
                        <span className="cadena-dato-valor mono txt-faint">
                          {e.anterior === '0'.repeat(64) ? 'génesis' : huellaCorta(e.anterior)}
                        </span>
                      </span>
                      {e.datos?.duracionMs !== undefined ? (
                        <span className="cadena-dato">
                          <span className="cadena-dato-label">Duración</span>
                          <span className="cadena-dato-valor">{e.datos.duracionMs} ms</span>
                        </span>
                      ) : null}
                      {e.datos?.folio ? (
                        <span className="cadena-dato">
                          <span className="cadena-dato-label">Folio</span>
                          <span className="cadena-dato-valor mono">{e.datos.folio}</span>
                        </span>
                      ) : null}
                      {e.datos?.emitidos !== undefined ? (
                        <span className="cadena-dato">
                          <span className="cadena-dato-label">Informes</span>
                          <span className="cadena-dato-valor">{num(e.datos.emitidos)}</span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Tarjeta>

        <Aviso tono="info" titulo="Alcance de esta bitácora">
          El registro vive en memoria durante la sesión y no sale del navegador. En una implantación real
          persistiría en la base de la Fundación con el mismo encadenamiento, que es lo que le daría valor
          probatorio frente a un benefactor o un auditor externo.
        </Aviso>
      </div>
    </>
  );
}
