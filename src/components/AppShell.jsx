import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar.jsx';
import { Icono } from './Icono.jsx';
import { PaletaComandos } from './PaletaComandos.jsx';
import { LimiteError } from './LimiteError.jsx';
import { useTema } from '../hooks/useTema.js';
import { ETAPAS, useDatos } from '../state/DatosProvider.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { esAdministracion } from '../lib/scope/modulos.js';
import { Aviso } from './ui.jsx';

export function AppShell() {
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [paletaAbierta, setPaletaAbierta] = useState(false);
  const [menuSesion, setMenuSesion] = useState(false);
  const { tema, alternar } = useTema();
  const { store, estado, etapa, error } = useDatos();
  const { usuario, modulo, sujetoId, cambiarModulo, salir } = useSesion();
  const ubicacion = useLocation();

  // El nombre del actor con el que se trabaja, no su identificador: en la barra
  // superior lo que importa es reconocerse, no el codigo interno.
  const nombreSujeto = sujetoId
    ? (store?.por.donante.get(sujetoId)?.nombre_organizacion
       ?? store?.por.organizacion.get(sujetoId)?.nombre_organizacion
       ?? sujetoId)
    : (usuario?.nombre ?? 'Fundación');

  // Cada navegación cierra el menú móvil y devuelve el foco al inicio del
  // contenido, para que el lector de pantalla no se quede en el enlace pulsado.
  useEffect(() => {
    setMenuAbierto(false);
    setMenuSesion(false);
    document.getElementById('contenido')?.scrollTo?.(0, 0);
    window.scrollTo(0, 0);
    if (ubicacion.hash) {
      const destino = document.getElementById(ubicacion.hash.slice(1));
      if (destino?.tagName === 'DETAILS') destino.open = true;
      destino?.scrollIntoView();
    } else document.getElementById('contenido')?.focus({ preventScroll: true });
  }, [ubicacion.pathname, ubicacion.hash]);

  // ⌘K / Ctrl+K abre el buscador universal desde cualquier pantalla
  useEffect(() => {
    const onTecla = (e) => {
      if (e.key === 'Escape') { setMenuAbierto(false); setMenuSesion(false); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletaAbierta((v) => !v);
      }
    };
    window.addEventListener('keydown', onTecla);
    return () => window.removeEventListener('keydown', onTecla);
  }, []);

  const esMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <>
      <a className="skip-link" href="#contenido">Saltar al contenido</a>

      <div className="shell">
        <Sidebar abierta={menuAbierto} onNavegar={() => setMenuAbierto(false)} />
        <button
          type="button"
          className={`shell-backdrop ${menuAbierto ? 'visible' : ''}`}
          aria-label="Cerrar menú"
          onClick={() => setMenuAbierto(false)}
        />

        <div className="shell-main">
          <header className="topbar">
            <button
              type="button"
              className="topbar-menu"
              onClick={() => setMenuAbierto(true)}
              aria-label="Abrir menú de navegación"
              aria-expanded={menuAbierto}
              aria-controls="navegacion-principal"
            >
              <Icono nombre="menu" tam={18} />
            </button>

            <button type="button" className="topbar-buscar" aria-label="Buscar lote, acta, comprobante o actor" onClick={() => setPaletaAbierta(true)}>
              <Icono nombre="buscar" />
              <span className="topbar-buscar-texto">Buscar un lote, acta, comprobante o actor…</span>
              <span className="kbd">{esMac ? '⌘' : 'Ctrl'} K</span>
            </button>

            <div className="topbar-hueco" />

            {store ? (
              <span className={`badge badge-${!store.meta.acta.ok ? 'danger' : store.meta.acta.avisos ? 'warn' : 'ok'} no-print`} title="Estado del archivo actual">
                <span className="badge-punto" />
                {!store.meta.acta.ok ? 'Revisar datos' : store.meta.acta.avisos ? `${store.meta.acta.avisos} avisos` : 'Datos validados'}
              </span>
            ) : null}

            {/* Con qué sombrero se está trabajando. Siempre visible: quien mira
                la pantalla debe saber por qué ve lo que ve. */}
            {modulo ? (
              <button
                type="button"
                className="modulo-activo no-print"
                onClick={() => setMenuSesion((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuSesion}
                title={`Módulo activo: ${modulo.label}`}
              >
                <Icono nombre={modulo.icono} />
                <span className="modulo-activo-texto">
                  <span className="modulo-activo-rol">{modulo.label}</span>
                  <span className="modulo-activo-nombre">{nombreSujeto}</span>
                </span>
                <Icono nombre="abajo" tam={13} />
              </button>
            ) : null}

            <button
              type="button"
              className="icon-btn"
              onClick={alternar}
              aria-label={tema === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              title={tema === 'dark' ? 'Tema claro' : 'Tema oscuro'}
            >
              <Icono nombre={tema === 'dark' ? 'sol' : 'luna'} />
            </button>
          </header>

          {menuSesion ? (
            <>
              <button
                type="button"
                className="sesion-backdrop"
                aria-label="Cerrar menú de sesión"
                onClick={() => setMenuSesion(false)}
              />
              <div className="sesion-menu" role="menu">
                <div className="sesion-menu-cabecera">
                  <p className="sesion-menu-nombre">{usuario?.nombre}</p>
                  <p className="sesion-menu-correo">{usuario?.correo}</p>
                </div>
                <div className="sesion-menu-modulo">
                  <span className="eyebrow">Módulo activo</span>
                  <p className="txt-sm" style={{ fontWeight: 700, marginTop: 3 }}>{modulo?.label}</p>
                  {!esAdministracion(modulo) ? (
                    <p className="txt-xs txt-dim" style={{ marginTop: 3 }}>
                      Solo se muestran los datos de {nombreSujeto}.
                    </p>
                  ) : null}
                </div>
                {usuario?.rol === 'fundacion' ? (
                  <button type="button" className="sesion-menu-item" role="menuitem" onClick={cambiarModulo}>
                    <Icono nombre="refrescar" tam={15} />
                    Cambiar de módulo
                  </button>
                ) : null}
                <button type="button" className="sesion-menu-item" role="menuitem" onClick={salir}>
                  <Icono nombre="cerrar" tam={15} />
                  Cerrar sesión
                </button>
              </div>
            </>
          ) : null}

          <main className="shell-content" id="contenido" tabIndex={-1}>
            <div className="workspace-context"><span>{esAdministracion(modulo) ? 'Fundación / Gestión de alimentos' : `${modulo?.label} / ${nombreSujeto}`}</span><span className="badge badge-neutral">{store.meta.origen?.startsWith('base de datos') ? 'Base de datos · Postgres' : 'Archivo cargado · sesión local'}</span></div>
            {estado === 'cargando' && <div className="session-notice" role="status"><Aviso tono="info" titulo={ETAPAS.find((e) => e.id === etapa)?.label}>Estamos procesando el nuevo archivo. Mientras tanto se muestra la última carga válida.</Aviso></div>}
            {estado === 'error' && <div className="session-notice" role="alert"><Aviso tono="danger" titulo="No se reemplazaron los datos">{error?.message} Se conserva el último archivo válido.</Aviso></div>}
            {/* La clave por ruta reinicia el límite al navegar: tras un fallo,
                cambiar de pantalla debe bastar para recuperarse. */}
            <LimiteError key={ubicacion.pathname}>
              <Outlet />
            </LimiteError>
          </main>
        </div>
      </div>

      {paletaAbierta ? <PaletaComandos onCerrar={() => setPaletaAbierta(false)} /> : null}
    </>
  );
}
