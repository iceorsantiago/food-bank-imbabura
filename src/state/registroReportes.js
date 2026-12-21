/**
 * Registro de reportes emitidos en la sesión.
 *
 * Un reporte generado es un objeto grande (incluye sus filas de respaldo), así
 * que no viaja por la URL ni por el estado de navegación: se guarda aquí bajo
 * su folio y la pantalla del documento lo recupera. Si alguien abre un folio
 * que no está en memoria —por ejemplo tras recargar—, esa pantalla lo dice y
 * ofrece volver a generarlo, en lugar de mostrar un documento a medias.
 */

const registro = new Map();

export function reemplazarReportes(reportes) {
  registro.clear();
  reportes.forEach(guardarReporte);
}

export function guardarReporte(reporte) {
  registro.set(reporte.folio, reporte);
  return reporte.folio;
}

export function obtenerReporte(folio) {
  return registro.get(folio) ?? null;
}

export function listarReportes() {
  return [...registro.values()].sort((a, b) => b.emitidoEn - a.emitidoEn);
}
