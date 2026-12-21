/**
 * Módulos de acceso.
 *
 * Un módulo es "con qué sombrero entro al sistema". No es una capa nueva de
 * permisos: es la cara visible del motor de alcance que ya existe en
 * `policy.js`. Cada módulo declara su rol, y de ahí salen tanto las pantallas
 * que se ven como los datos que el reporte puede contener.
 *
 * Tenerlo en un solo archivo evita el fallo clásico de esconder un enlace en
 * el menú pero dejar la ruta accesible escribiéndola a mano.
 */

import { ROLES } from './policy.js';

/** Rutas que cualquier módulo puede abrir: metodología y política de alcance. */
const RUTAS_COMUNES = ['/acerca', '/alcance', '/404'];

export const MODULOS = {
  administracion: {
    id: 'administracion',
    rol: 'fundacion',
    label: 'Administración',
    titulo: 'Equipo de la Fundación',
    resumen: 'La operación completa: cargar datos, seguir la cadena y emitir todos los informes.',
    descripcion: 'Carga los datos, sigue la operación completa y emite los informes de todos los destinatarios.',
    icono: 'panel',
    sujeto: null,
    inicio: '/',
    // Acceso total: es la operación propia de la Fundación.
    rutas: '*',
    puede: [
      'Cargar el libro de trazabilidad y registrar ingresos y entregas',
      'Ver la operación completa: donaciones, lotes, entregas e incidencias',
      'Emitir el informe de cualquier benefactor u organización',
      'Consultar la bitácora y el diccionario de datos',
    ],
  },

  benefactor: {
    id: 'benefactor',
    rol: 'benefactor',
    label: 'Benefactor o aliado',
    titulo: 'Organización que dona',
    resumen: 'El recorrido y el impacto de lo que tu organización donó.',
    descripcion: 'Consulta el recorrido y el impacto de lo que tu organización aportó, y descarga tu informe.',
    icono: 'donacion',
    sujeto: 'Donantes',
    inicio: '/',
    rutas: ['/', '/trazabilidad', '/reportes', ...RUTAS_COMUNES],
    puede: [
      'Ver tus aportes, su control de calidad y su destino',
      'Seguir la cadena de cualquiera de tus lotes',
      'Descargar tu informe en Excel y verlo como documento',
    ],
    noPuede: [
      'Datos de otros benefactores',
      'Entregas que no provienen de tus donaciones',
      'La operación interna de la Fundación',
    ],
  },

  organizacion: {
    id: 'organizacion',
    rol: 'organizacion',
    label: 'Organización receptora',
    titulo: 'Comedor, fundación o centro comunitario',
    resumen: 'Lo que tu organización recibió, con su comprobante y su origen.',
    descripcion: 'Consulta lo que tu organización recibió, con su comprobante, y descarga tu constancia.',
    icono: 'organizacion',
    sujeto: 'Organizaciones',
    inicio: '/',
    rutas: ['/', '/trazabilidad', '/reportes', ...RUTAS_COMUNES],
    puede: [
      'Ver todo lo que recibiste, entrega por entrega',
      'Comprobar el origen de cada alimento que llegó',
      'Descargar tu constancia de entregas',
    ],
    noPuede: [
      'Entregas dirigidas a otras organizaciones',
      'El valor en dólares de lo recibido',
      'La merma y las incidencias del control de calidad',
    ],
  },
};

export const LISTA_MODULOS = Object.values(MODULOS);

/** El módulo con acceso total; el resto trabaja siempre sobre un sujeto. */
export const esAdministracion = (modulo) => modulo?.id === 'administracion';

/**
 * ¿Este módulo puede abrir esta ruta?
 *
 * Se comprueba por prefijo para que `/trazabilidad/LOT-00001` herede el
 * permiso de `/trazabilidad`, pero `/` solo coincide de forma exacta: si no,
 * autorizaría la aplicación entera.
 */
export function puedeAbrir(modulo, ruta) {
  if (!modulo) return false;
  if (modulo.rutas === '*') return true;
  const limpia = ruta.replace(/\/+$/, '') || '/';
  return modulo.rutas.some((permitida) => (
    permitida === '/' ? limpia === '/' : limpia === permitida || limpia.startsWith(`${permitida}/`)
  ));
}

/** Política de alcance que corresponde al módulo, para no duplicar reglas. */
export const politicaDe = (modulo) => ROLES[modulo?.rol] ?? null;
