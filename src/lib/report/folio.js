/**
 * Folio y huella de un reporte.
 *
 * El folio es para las personas: identifica el documento en una conversación
 * o en un correo. La huella es para las máquinas: es el SHA-256 de las cifras
 * del reporte, de modo que regenerar el mismo informe sobre los mismos datos
 * produce exactamente la misma huella. Si cambia un kilo, cambia la huella.
 *
 * Esa reproducibilidad es lo que permite a la Fundación responder a un
 * benefactor: "el informe que recibió usted en marzo sigue siendo este".
 */

import { sha256, huellaCorta } from '../bitacora.js';
import { iso } from '../format.js';

const ABREV_ROL = { fundacion: 'INT', benefactor: 'BEN', organizacion: 'ORG' };

/**
 * Número de folio legible.
 * Formato: KN-2026-BEN-DON021-0912  (sistema, año, rol, sujeto, período)
 */
export function construirFolio({ rol, id, desde, hasta, emitidoEn = new Date() }) {
  const anio = (hasta ?? emitidoEn).getFullYear();
  const sujeto = id ? String(id).replace(/[^A-Za-z0-9]/g, '').toUpperCase() : 'GENERAL';
  const mesDesde = desde ? String(desde.getMonth() + 1).padStart(2, '0') : '01';
  const mesHasta = hasta ? String(hasta.getMonth() + 1).padStart(2, '0') : '12';
  return `KN-${anio}-${ABREV_ROL[rol] ?? 'GEN'}-${sujeto}-${mesDesde}${mesHasta}`;
}

/**
 * Serialización canónica de un reporte: solo las cifras y los identificadores,
 * en orden estable. Deliberadamente excluye la fecha de emisión, para que
 * reemitir el mismo informe mañana dé la misma huella que hoy.
 */
function serializar(reporte) {
  const { destinatario, periodo, vista } = reporte;
  const redondear = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);

  return JSON.stringify({
    v: reporte.versionReglas,
    rol: destinatario.rol,
    id: destinatario.id ?? null,
    desde: periodo.desde ? iso(periodo.desde) : null,
    hasta: periodo.hasta ? iso(periodo.hasta) : null,
    totales: Object.fromEntries(
      Object.entries(vista.totales).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, redondear(v)]),
    ),
    // Los identificadores de las líneas que respaldan el informe, ordenados:
    // dos informes con las mismas cifras pero distinto respaldo no son iguales.
    lineas: vista.detalles.map((d) => d.id_detalle).sort(),
    origen: reporte.sello.archivo,
    checkpoints: reporte.secciones.find((s) => s.id === 'checkpoints')?.bloques[0]?.filas ?? [],
  });
}

/** Calcula folio, hash y huella corta de un reporte ya construido. */
export async function sellarReporte(reporte) {
  const hash = await sha256(serializar(reporte));
  return {
    ...reporte,
    hash,
    huella: huellaCorta(hash),
  };
}

export { huellaCorta };
