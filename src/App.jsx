import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell.jsx';
import { PantallaCarga } from './components/PantallaCarga.jsx';
import { useDatos } from './state/DatosProvider.jsx';
import { useSesion } from './state/SesionProvider.jsx';
import { puedeAbrir, esAdministracion } from './lib/scope/modulos.js';

import { AccesoPage } from './pages/AccesoPage.jsx';
import { SeleccionModuloPage } from './pages/SeleccionModuloPage.jsx';
import { GestionUsuariosPage } from './pages/GestionUsuariosPage.jsx';
import { MiImpactoPage } from './pages/MiImpactoPage.jsx';
import { PanelPage } from './pages/PanelPage.jsx';
import { IngestaPage } from './pages/IngestaPage.jsx';
import { RegistroIngresoPage } from './pages/RegistroIngresoPage.jsx';
import { RegistroEntregaPage } from './pages/RegistroEntregaPage.jsx';
import { ReportesPage } from './pages/ReportesPage.jsx';
import { ReporteDocPage } from './pages/ReporteDocPage.jsx';
import { AuditoriaPage } from './pages/AuditoriaPage.jsx';
import { TrazabilidadPage } from './pages/TrazabilidadPage.jsx';
import { CadenaPage } from './pages/CadenaPage.jsx';
import { BenefactoresPage } from './pages/BenefactoresPage.jsx';
import { BenefactorDetallePage } from './pages/BenefactorDetallePage.jsx';
import { OrganizacionesPage } from './pages/OrganizacionesPage.jsx';
import { OrganizacionDetallePage } from './pages/OrganizacionDetallePage.jsx';
import { RegistrosPage } from './pages/RegistrosPage.jsx';
import { IncidenciasPage } from './pages/IncidenciasPage.jsx';
import { ProductosPage } from './pages/ProductosPage.jsx';
import { AlcancePage } from './pages/AlcancePage.jsx';
import { DiccionarioPage } from './pages/DiccionarioPage.jsx';
import { AcercaPage } from './pages/AcercaPage.jsx';
import { PortalPage } from './pages/PortalPage.jsx';
import { EscanearPage } from './pages/EscanearPage.jsx';
import { LoteCampoPage } from './pages/LoteCampoPage.jsx';
import { NoEncontradaPage } from './pages/NoEncontradaPage.jsx';
import { enviarIngreso, enviarEntrega } from './lib/api.js';

/**
 * Guarda de acceso.
 *
 * Tres comprobaciones en cadena: identificarse, elegir módulo y que el módulo
 * permita la ruta. La tercera es la que importa: sin ella, ocultar un enlace en
 * el menú no serviría de nada porque bastaría escribir la dirección a mano.
 */
function RutaDeModulo() {
  const { store } = useDatos();
  const { autenticado, modulo } = useSesion();
  const { pathname } = useLocation();

  if (!autenticado) return <Navigate to="/acceso" replace state={{ desde: pathname }} />;
  if (!modulo) return <Navigate to="/seleccionar" replace />;
  if (!store) return <PantallaCarga />;
  if (!puedeAbrir(modulo, pathname)) return <Navigate to={modulo.inicio} replace />;

  return <AppShell />;
}

/** El inicio depende del módulo: la operación completa o el alcance propio. */
function Inicio() {
  const { modulo } = useSesion();
  return esAdministracion(modulo) ? <PanelPage /> : <MiImpactoPage />;
}

export default function App() {
  return (
    <Routes>
      {/* Fuera del shell: acceso, selección de módulo y el portal público. */}
      <Route path="/acceso" element={<AccesoPage />} />
      <Route path="/seleccionar" element={<SeleccionModuloPage />} />
      <Route path="/portal/:idDonante" element={<PortalPage />} />

      {/* Modo bodega: pantalla completa para el teléfono, sin la barra lateral.
          Quien escanea está de pie junto a una caja, no en un escritorio. */}
      <Route path="/escanear" element={<EscanearPage />} />
      <Route path="/escanear/:idLote" element={<LoteCampoPage />} />

      <Route element={<RutaDeModulo />}>
        <Route index element={<Inicio />} />
        <Route path="ingesta" element={<IngestaPage />} />
        <Route path="ingesta/nuevo" element={<RegistroIngresoPage onSubmit={enviarIngreso} />} />
        <Route path="entregas/nueva" element={<RegistroEntregaPage onSubmit={enviarEntrega} />} />
        <Route path="reportes" element={<ReportesPage />} />
        <Route path="reportes/:folio" element={<ReporteDocPage />} />
        <Route path="auditoria" element={<AuditoriaPage />} />
        <Route path="usuarios" element={<GestionUsuariosPage />} />
        <Route path="trazabilidad" element={<TrazabilidadPage />} />
        <Route path="trazabilidad/:id" element={<CadenaPage />} />
        <Route path="benefactores" element={<BenefactoresPage />} />
        <Route path="benefactores/:id" element={<BenefactorDetallePage />} />
        <Route path="organizaciones" element={<OrganizacionesPage />} />
        <Route path="organizaciones/:id" element={<OrganizacionDetallePage />} />
        <Route path="donaciones" element={<RegistrosPage tabla="Donaciones" />} />
        <Route path="lotes" element={<RegistrosPage tabla="Lotes" />} />
        <Route path="entregas" element={<RegistrosPage tabla="Entregas" />} />
        <Route path="incidencias" element={<IncidenciasPage />} />
        <Route path="productos" element={<ProductosPage />} />
        <Route path="productos/:id" element={<ProductosPage />} />
        <Route path="alcance" element={<AlcancePage />} />
        <Route path="diccionario" element={<DiccionarioPage />} />
        <Route path="acerca" element={<AcercaPage />} />
        <Route path="404" element={<NoEncontradaPage />} />
        <Route path="*" element={<Navigate to="/404" replace />} />
      </Route>
    </Routes>
  );
}
