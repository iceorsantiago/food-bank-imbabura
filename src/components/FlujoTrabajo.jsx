import { Link } from 'react-router-dom';
import { Icono } from './Icono.jsx';
import { useDatos } from '../state/DatosProvider.jsx';

export function FlujoTrabajo({ actual }) {
  const { store, reportesAutomaticos } = useDatos();
  const pasos = [
    { id: 'carga', titulo: 'Ingresar información', texto: 'Importación o registro de movimientos', ruta: '/ingesta', icono: 'ingesta' },
    { id: 'trazabilidad', titulo: 'Seguir y confirmar', texto: `${(store.eventos ?? []).length} checkpoints registrados`, ruta: '/trazabilidad', icono: 'traza' },
    { id: 'reportes', titulo: 'Informes preparados', texto: `${reportesAutomaticos.length} por destinatario`, ruta: '/reportes', icono: 'reporte' },
  ];
  return <nav className="workflow" aria-label="Del archivo al informe">
    {pasos.map((p, i) => <Link key={p.id} to={p.ruta} className={`workflow-step ${actual === p.id ? 'actual' : ''}`} aria-current={actual === p.id ? 'step' : undefined}>
      <span className="workflow-number">0{i + 1}</span>
      <span><strong>{p.titulo}</strong><small>{p.texto}</small></span>
      <Icono nombre={p.icono} tam={20} />
    </Link>)}
  </nav>;
}
