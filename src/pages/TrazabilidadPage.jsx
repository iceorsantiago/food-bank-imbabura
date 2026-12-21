import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LectorQR } from '../components/LectorQR.jsx';
import { loteDesdeCodigo } from '../lib/trace/qr.js';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Aviso, IdTrazable, Valor } from '../components/ui.jsx';
import { LeyendaEvidencia } from '../components/Cadena.jsx';
import { useStore } from '../state/DatosProvider.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { buscarPorId } from '../lib/model/buildStore.js';
import { fechaCorta, num } from '../lib/format.js';

/**
 * Explorador de cadena.
 *
 * El punto de entrada pensado para el mundo real: nadie recuerda en qué
 * pantalla vive un dato, pero sí tiene en la mano el número del acta o del
 * comprobante. Se pega aquí y el sistema resuelve el recorrido completo.
 */

export function TrazabilidadPage() {
  const store = useStore();
  const navigate = useNavigate();
  const { modulo, sujetoId } = useSesion();
  const acotado = Boolean(modulo?.rol && modulo.rol !== 'fundacion' && sujetoId);

  // Con alcance acotado, el explorador solo ofrece y lista lo del sujeto: un
  // ejemplo ajeno sería una invitación a mirar donde no se debe.
  const misLotes = useMemo(() => {
    if (!acotado) return store.tablas.Lotes;
    if (modulo.rol === 'benefactor') return store.idx.lotesPorDonante.get(sujetoId) ?? [];
    const lineas = store.idx.detallesPorOrganizacion.get(sujetoId) ?? [];
    const ids = new Set(lineas.map((d) => d.id_lote));
    return store.tablas.Lotes.filter((l) => ids.has(l.id_lote));
  }, [store, acotado, modulo, sujetoId]);

  const ejemplos = acotado ? [
    { id: misLotes[0]?.id_lote, que: 'Uno de tus lotes', desc: 'Su recorrido completo, del ingreso a su destino.' },
  ].filter((e) => e.id) : [
    { id: store.tablas.Lotes[0]?.id_lote, que: 'Un lote', desc: 'Desde la recepción hasta las organizaciones que lo recibieron.' },
    { id: store.tablas.Donaciones.find((d) => d.numero_acta)?.numero_acta, que: 'Un acta de recepción', desc: 'Consulta por el número del documento de ingreso.' },
    { id: store.tablas.Entregas.find((e) => e.numero_comprobante)?.numero_comprobante, que: 'Un comprobante', desc: 'Comprueba el origen de los alimentos de una entrega.' },
    { id: store.tablas.Donantes[0]?.id_donante, que: 'Un benefactor', desc: 'Todos sus aportes y el destino de sus alimentos.' },
  ].filter((e) => e.id);
  const [consulta, setConsulta] = useState('');
  const [error, setError] = useState(null);

  const recientes = useMemo(
    () => [...misLotes]
      .filter((l) => l.fecha_recepcion)
      .sort((a, b) => b.fecha_recepcion - a.fecha_recepcion)
      .slice(0, 8),
    [misLotes],
  );

  const abrirRecorrido = (codigo, escaneado = false) => {
    const id = loteDesdeCodigo(codigo) ?? codigo.trim();
    if (!id) return;
    const encontrado = buscarPorId(store, id) ?? buscarPorId(store, id.toUpperCase());
    if (!encontrado) { setError('No encontramos ese código entre tus registros. Revisa la etiqueta o busca por acta o comprobante.'); return; }
    setError(null);
    const destino = buscarPorId(store, id) ? id : id.toUpperCase();
    navigate(`/trazabilidad/${encodeURIComponent(destino)}${escaneado ? '#checkpoint' : ''}`, { state: escaneado ? { codigoQR: codigo } : null });
  };
  const enviar = (e) => { e.preventDefault(); abrirRecorrido(consulta); };

  return (
    <>
      <Cabecera
        titulo="Trazabilidad de alimentos"
        sub="Escanea el QR o busca un lote para ver su origen, sus puntos de control y su destino."
      >{!acotado && <Link className="btn btn-sec" to="/reportes"><Icono nombre="reporte" />Informes de impacto</Link>}</Cabecera>

      <div className="pila-16">
        <div className="trace-overview" aria-label="Resumen de trazabilidad"><div><strong>{num(misLotes.length)}</strong><span>Lotes en tu alcance</span></div><div><strong>{num((store.eventos ?? []).length)}</strong><span>Confirmaciones registradas</span></div><div><strong>10</strong><span>Puntos por recorrido</span></div></div>
        <Tarjeta titulo="Encuentra un alimento" sub="El QR identifica el lote. Después puedes consultar su historial o confirmar un checkpoint.">
          <div className="trace-scan-action"><LectorQR onLeer={(codigo) => abrirRecorrido(codigo, true)} /><span className="txt-sm txt-dim">También puedes usar un lector USB en el campo de búsqueda.</span></div>
          <form onSubmit={enviar} className="pila-12">
            <div className="fila-wrap" style={{ gap: 10 }}>
              <div className="buscar-wrap" style={{ maxWidth: 'none', flex: 1, minWidth: 240 }}>
                <Icono nombre="buscar" />
                <input
                  className="input input-buscar"
                  style={{ height: 42, fontSize: '0.95rem' }}
                  value={consulta}
                  onChange={(e) => { setConsulta(e.target.value); setError(null); }}
                  placeholder="Código QR, lote, acta o comprobante"
                  aria-label="Identificador a rastrear"
                  autoComplete="off"
                  spellCheck="false"
                />
              </div>
              <button type="submit" className="btn btn-primario btn-lg" disabled={!consulta.trim()}>
                <Icono nombre="traza" />
                Ver recorrido
              </button>
            </div>
            {error ? <Aviso tono="warn">{error}</Aviso> : null}
          </form>
        </Tarjeta>

        <div className="grid-2">
          <Tarjeta titulo="Accesos de ejemplo" sub="Accesos tomados de los datos actuales.">
            <div className="pila-8">
              {ejemplos.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  className="link-card"
                  style={{ textAlign: 'left', cursor: 'pointer', width: '100%' }}
                  onClick={() => navigate(`/trazabilidad/${encodeURIComponent(e.id)}`)}
                >
                  <span className="link-card-icono"><Icono nombre="traza" /></span>
                  <span style={{ minWidth: 0 }}>
                    <span className="link-card-titulo">
                      {e.que} · <span className="mono" style={{ color: 'var(--accent)' }}>{e.id}</span>
                    </span>
                    <span className="link-card-sub">{e.desc}</span>
                  </span>
                  <Icono nombre="derecha" tam={15} style={{ color: 'var(--text-faint)', marginLeft: 'auto', flex: 'none' }} />
                </button>
              ))}
            </div>
          </Tarjeta>

          <Tarjeta
            titulo="Cómo se lee la cadena"
            sub="Diez puntos de control, cada uno con el nivel de evidencia que la base puede sostener."
          >
            <div className="pila-12">
              <LeyendaEvidencia />
              <p className="txt-sm txt-dim">
                Abre un punto para ver su respaldo. Las confirmaciones QR muestran cuándo y dónde se registró el paso; los datos históricos mantienen su nivel de evidencia.
              </p>
            </div>
          </Tarjeta>
        </div>

        <Tarjeta
          titulo="Últimos lotes recibidos"
          sub="Los ocho ingresos más recientes del centro de acopio."
          sinPadding
        >
          <div className="tabla-wrap">
            <table className="tabla">
              <thead>
                <tr>
                  <th>Lote</th>
                  <th>Producto</th>
                  <th>Benefactor</th>
                  <th>Recepción</th>
                  <th className="num">Kg aceptados</th>
                  <th className="num">Saldo</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {recientes.map((l) => (
                  <tr key={l.id_lote}>
                    <td><IdTrazable valor={l.id_lote} /></td>
                    <td>{l.producto}</td>
                    <td>{store.por.donante.get(l.id_donante)?.nombre_organizacion ?? l.id_donante}</td>
                    <td>{fechaCorta(l.fecha_recepcion)}</td>
                    <td className="num"><Valor v={l.kg_aceptados} tipo="kg" /></td>
                    <td className="num"><Valor v={l.kg_saldo} tipo="kg" /></td>
                    <td><Valor v={l.estado_lote} tipo="estado" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tarjeta>


      </div>
    </>
  );
}
