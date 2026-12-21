import { NavLink, useLocation } from 'react-router-dom';
import { Icono } from './Icono.jsx';
import { Espiga } from './Logo.jsx';
import { FirmaEquipo } from './MarcaEquipo.jsx';
import { useDatos } from '../state/DatosProvider.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { puedeAbrir, esAdministracion } from '../lib/scope/modulos.js';
import { num } from '../lib/format.js';

/**
 * Navegación.
 *
 * El menú se filtra por el módulo activo con la misma función que guarda las
 * rutas, así que no puede desincronizarse: si un enlace aparece, la ruta se
 * abre; si la ruta está vetada, el enlace no existe.
 *
 * El orden de los grupos cuenta una historia: primero el flujo que el reto pide
 * demostrar, después las vistas de consulta y, al final, lo que hace el sistema
 * verificable.
 */
const GRUPOS = [
  { titulo: 'Operación y seguimiento', enlaces: [
    { a: '/trazabilidad', icono: 'traza', label: 'Trazabilidad y QR' },
    { a: '/reportes', icono: 'reporte', label: 'Informes de impacto', soloAdmin: true },
    { a: '/reportes', icono: 'reporte', label: 'Mis informes', soloAcotado: true },
    { a: '/', icono: 'panel', label: 'Resumen de operación', exacto: true, soloAdmin: true },
    { a: '/', icono: 'panel', label: 'Mi impacto', exacto: true, soloAcotado: true },
  ] },
  { titulo: 'Registrar movimientos', enlaces: [
    { a: '/ingesta/nuevo', icono: 'mas', label: 'Registrar ingreso' },
    { a: '/entregas/nueva', icono: 'entrega', label: 'Registrar entrega' },
    { a: '/ingesta', icono: 'ingesta', label: 'Importar Excel', exacto: true },
    { a: '/incidencias', icono: 'incidencia', label: 'Incidencias', conteo: 'Incidencias' },
  ] },
  { titulo: 'Nuestra red', plegable: true, enlaces: [
    { a: '/benefactores', icono: 'donacion', label: 'Benefactores', conteo: 'Donantes' },
    { a: '/organizaciones', icono: 'organizacion', label: 'Org. receptoras', conteo: 'Organizaciones' },
  ] },
  { titulo: 'Consultar registros', plegable: true, enlaces: [
    { a: '/donaciones', icono: 'archivo', label: 'Donaciones', conteo: 'Donaciones' },
    { a: '/lotes', icono: 'lote', label: 'Lotes', conteo: 'Lotes' },
    { a: '/entregas', icono: 'entrega', label: 'Entregas', conteo: 'Entregas', exacto: true },
    { a: '/productos', icono: 'producto', label: 'Productos', conteo: 'Productos' },
  ] },
  { titulo: 'Administración y ayuda', plegable: true, enlaces: [
    { a: '/usuarios', icono: 'personas', label: 'Cuentas y roles', soloAdmin: true },
    { a: '/alcance', icono: 'alcance', label: 'Qué puedo ver' },
    { a: '/diccionario', icono: 'diccionario', label: 'Diccionario de datos' },
    { a: '/acerca', icono: 'info', label: 'Metodología' },
    { a: '/auditoria', icono: 'auditoria', label: 'Historial de actividad' },
  ] },
];

export function Sidebar({ abierta, onNavegar }) {
  const { store } = useDatos();
  const { modulo } = useSesion();
  const { pathname } = useLocation();
  const admin = esAdministracion(modulo);

  /** Un enlace se muestra si el módulo puede abrirlo y encaja con su rol. */
  const visible = (e) => {
    if (e.soloAdmin && !admin) return false;
    if (e.soloAcotado && admin) return false;
    return puedeAbrir(modulo, e.a);
  };

  const grupos = GRUPOS
    .map((g) => ({ ...g, enlaces: g.enlaces.filter(visible) }))
    .filter((g) => g.enlaces.length > 0);

  const renderEnlaces = (grupo) => grupo.enlaces.map((e) => (
    <NavLink
      key={`${e.a}-${e.label}`}
      to={e.a}
      end={e.exacto}
      onClick={onNavegar}
      className={({ isActive }) => `sidebar-link ${isActive ? 'activo' : ''}`}
    >
      <Icono nombre={e.icono} />
      <span className="sidebar-link-label">{e.label}</span>
      {e.conteo && store ? <span className="sidebar-link-count">{num(store.tablas[e.conteo]?.length ?? 0)}</span> : null}
    </NavLink>
  ));

  return (
    <nav id="navegacion-principal" className={`sidebar ${abierta ? 'abierta' : ''}`} aria-label="Navegación principal">
      <div className="sidebar-brand">
        <span className="sidebar-mark">
          <Espiga tam={21} />
        </span>
        <span className="sidebar-brand-text">
          <span className="sidebar-brand-name">Kernel Nutritivo</span>
          <span className="sidebar-brand-sub">Banco de Alimentos Imbabura</span>
        </span>
      </div>

      {grupos.map((grupo) => (grupo.plegable ? (
        <details
          key={`${grupo.titulo}-${pathname}`}
          className="sidebar-details"
          open={grupo.enlaces.some((e) => pathname.startsWith(e.a))}
        >
          <summary className="sidebar-group eyebrow">{grupo.titulo}<Icono nombre="abajo" tam={13} /></summary>
          {renderEnlaces(grupo)}
        </details>
      ) : (
        <div key={grupo.titulo}>
          <p className="sidebar-group eyebrow">{grupo.titulo}</p>
          {renderEnlaces(grupo)}
        </div>
      )))}

      <div className="sidebar-pie">
        {!admin ? (
          <p className="txt-xs txt-faint">
            Estás viendo únicamente los datos de tu organización. El resto del sistema no es accesible desde este módulo.
          </p>
        ) : null}
        <p className="txt-xs txt-faint">
          {store?.meta.origen?.startsWith('base de datos')
            ? 'Datos de la base de datos (Postgres).'
            : 'Archivo del usuario. Los datos se procesan localmente en esta sesión.'}
        </p>
        <FirmaEquipo />
      </div>
    </nav>
  );
}
