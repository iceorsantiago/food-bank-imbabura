import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDatos } from '../state/DatosProvider.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { enviarCheckpoint } from '../lib/api.js';
import { codigoLote, loteDesdeCodigo } from '../lib/trace/qr.js';
import { fechaHora } from '../lib/format.js';
import { LectorQR } from './LectorQR.jsx';
import { Aviso, Tarjeta } from './ui.jsx';

const TIPOS = { Recepcion: 'Recepción', Control_calidad: 'Control de calidad', Almacenamiento: 'Almacenamiento', Salida_bodega: 'Despacho', Entrega: 'Entrega' };

export function CheckpointLote({ lote, eventos, entregas, codigoInicial = '' }) {
  const { recargar } = useDatos();
  const { usuario, modulo } = useSesion();
  const admin = modulo?.rol === 'fundacion' && usuario?.rol === 'fundacion';
  const [qr, setQr] = useState('');
  const [codigo, setCodigo] = useState(codigoInicial);
  const [tipo, setTipo] = useState('Almacenamiento');
  const [ubicacion, setUbicacion] = useState('');
  const [entrega, setEntrega] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const coincide = loteDesdeCodigo(codigo) === lote.id_lote;
  useEffect(() => {
    let vivo = true;
    import('qrcode').then(({ default: QRCode }) => QRCode.toDataURL(codigoLote(lote.id_lote), { width: 240, margin: 3, errorCorrectionLevel: 'M' }))
      .then((url) => { if (vivo) setQr(url); }).catch(() => { if (vivo) setAviso({ tono: 'warn', texto: 'No se pudo crear la etiqueta QR.' }); });
    return () => { vivo = false; };
  }, [lote.id_lote]);
  async function guardar(e) {
    e.preventDefault();
    if (!coincide || guardando) return;
    setGuardando(true); setAviso(null);
    try {
      await enviarCheckpoint({ id_lote: lote.id_lote, codigo_qr: codigo.trim(), tipo_evento: tipo, ubicacion, id_entrega: tipo === 'Entrega' ? entrega : null, observaciones });
      setCodigo(''); setObservaciones('');
      const resultado = await recargar();
      setAviso(resultado.ok
        ? { tono: 'ok', texto: 'Punto de control guardado. El recorrido y los informes se actualizaron automáticamente.' }
        : { tono: 'warn', texto: 'El punto de control se guardó, pero no se pudo actualizar la vista. Recarga los datos; no repitas el registro.' });
    } catch (error) { setAviso({ tono: 'danger', texto: error.message }); }
    finally { setGuardando(false); }
  }
  return <section id="checkpoint" className="checkpoint-section">
    <Tarjeta titulo="Puntos de control del lote" sub="Cada confirmación guarda un evento con fecha y responsable. El QR identifica el lote; no cambia los kilos ni sustituye un comprobante de entrega.">
      {aviso && <div role="status"><Aviso tono={aviso.tono}>{aviso.texto}</Aviso></div>}
      {admin && <details className="checkpoint-register" open={Boolean(codigoInicial) || undefined}><summary>Registrar un punto de control con QR</summary><div className="checkpoint-layout">
        <div className="qr-label">{qr && <img src={qr} alt={`Etiqueta QR del lote ${lote.id_lote}`} width="180" height="180" />}<strong>{lote.id_lote}</strong><span>{lote.producto}</span>{qr && <a className="btn btn-sec" href={qr} download={`QR-${lote.id_lote}.png`}>Descargar etiqueta QR</a>}</div>
        <form onSubmit={guardar} className="pila-12">
          <LectorQR onLeer={setCodigo} />
          <label className="campo"><span className="campo-label">1. Código leído del lote</span><input className="input" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder={`KN:${lote.id_lote}`} required autoComplete="off" aria-describedby="qr-ayuda" /></label>
          <p id="qr-ayuda" className="txt-xs txt-dim">Cámara, lector USB o entrada manual. Confirma siempre la etiqueta física.</p>
          {codigo && <p className={`txt-sm ${coincide ? 'txt-dim' : ''}`} role="status">{coincide ? `Lote identificado: ${lote.producto}.` : 'Ese código no corresponde a este lote.'}</p>}
          <div className="grid-2"><label className="campo"><span className="campo-label">2. Punto de control</span><select className="select" value={tipo} onChange={(e) => setTipo(e.target.value)}>{Object.entries(TIPOS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label><label className="campo"><span className="campo-label">Ubicación</span><input className="input" value={ubicacion} onChange={(e) => setUbicacion(e.target.value)} required maxLength={160} placeholder="Ej. Bodega A · cámara fría" /></label></div>
          {tipo === 'Entrega' && <label className="campo"><span className="campo-label">Comprobante relacionado</span><select className="select" required value={entrega} onChange={(e) => setEntrega(e.target.value)}><option value="">Selecciona una entrega</option>{entregas.map((e) => <option key={e.id_entrega} value={e.id_entrega}>{e.numero_comprobante || e.id_entrega}</option>)}</select>{!entregas.length && <Link to="/entregas/nueva">Primero registra la entrega y sus kilos</Link>}</label>}
          <label className="campo"><span className="campo-label">Observación (opcional)</span><input className="input" maxLength={1000} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} /></label>
          <div className="entre"><span className="txt-xs txt-dim">Responsable: {usuario.nombre || usuario.correo}</span><button className="btn btn-primario" disabled={!coincide || guardando}>{guardando ? 'Guardando…' : 'Confirmar punto de control'}</button></div>
        </form>
      </div></details>}
      <h3 className="checkpoint-history-title">Historial registrado · {eventos.length} eventos</h3>
      {!eventos.length ? <p className="txt-sm txt-dim">Aún no hay confirmaciones QR para este lote. El recorrido inferior se reconstruye con los registros disponibles.</p> : <ol className="checkpoint-history">{[...eventos].reverse().map((e) => <li key={e.id_evento}><strong>{TIPOS[e.tipo_evento] ?? e.tipo_evento}</strong><span>{fechaHora(e.escaneado_en)}{e.ubicacion ? ` · ${e.ubicacion}` : ''}</span>{admin && <small>{e.responsable}{e.observaciones ? ` · ${e.observaciones}` : ''}</small>}</li>)}</ol>}
    </Tarjeta>
  </section>;
}
