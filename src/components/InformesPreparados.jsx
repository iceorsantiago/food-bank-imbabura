import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useDatos } from '../state/DatosProvider.jsx';
import { Icono } from './Icono.jsx';
import { Aviso, Tarjeta } from './ui.jsx';
import { descargarInformeXlsx } from '../lib/export/toXlsx.js';
import { kg } from '../lib/format.js';

export function InformesPreparados() {
  const { reportesAutomaticos, registrarEnBitacora } = useDatos();
  const [busqueda, setBusqueda] = useState('');
  const [descargando, setDescargando] = useState(null);
  const [aviso, setAviso] = useState(null);
  const normalizar = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const visibles = reportesAutomaticos.filter((r) => normalizar(r.destinatario.nombre).includes(normalizar(busqueda)));
  async function descargar(reporte) {
    setDescargando(reporte.folio);
    setAviso(null);
    try {
      const archivo = await descargarInformeXlsx(reporte);
      await registrarEnBitacora({ tipo: 'emision', titulo: `Descarga de informe — ${reporte.destinatario.nombre}`, detalle: archivo, origen: reporte.sello.archivo, datos: { folio: reporte.folio, hash: reporte.hash, formato: 'Excel' } });
      setAviso({ tono: 'ok', texto: `Descarga preparada para ${reporte.destinatario.nombre}.` });
    } catch (e) {
      setAviso({ tono: 'danger', texto: `No se pudo descargar: ${e.message}` });
    } finally { setDescargando(null); }
  }
  return <Tarjeta titulo="Informes listos para revisar y descargar" sub="Se actualizan al leer los datos y registrar movimientos o checkpoints. Preparados por destinatario; todavía no enviados." sinPadding>
    <div className="report-ready-toolbar">
      <label className="buscar-wrap"><Icono nombre="buscar" /><input className="input input-buscar" aria-label="Buscar informe por benefactor" placeholder="Buscar benefactor o aliado…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} /></label>
      <span className="badge badge-accent">{visibles.length} informes</span>
    </div>
    {aviso && <div className="card-pad" role="status"><Aviso tono={aviso.tono}>{aviso.texto}</Aviso></div>}
    <div className="report-ready-list">
      {visibles.map((r) => <article key={r.folio} className="report-ready-row">
        <span className="report-file-icon"><Icono nombre="reporte" tam={20} /></span>
        <div className="report-ready-name"><h3>{r.destinatario.nombre}</h3><p>{r.periodo.etiqueta}</p><small>{r.vista.detalles.length ? `${kg(r.vista.totales.kgEntregados)} kg entregados · trazabilidad incluida` : 'Sin entregas en el período acordado'}</small></div>
        <div className="fila-wrap"><Link className="btn btn-sec" to={`/reportes/${encodeURIComponent(r.folio)}`}>Ver informe<Icono nombre="derecha" /></Link><button type="button" className="btn btn-primario" disabled={descargando !== null} onClick={() => descargar(r)}><Icono nombre="descargar" />{descargando === r.folio ? 'Descargando…' : 'Excel'}</button></div>
      </article>)}
      {!visibles.length && <p className="card-pad txt-dim">No hay informes para esa búsqueda. Prueba con otro nombre.</p>}
    </div>
  </Tarjeta>;
}
