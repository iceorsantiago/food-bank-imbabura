/**
 * Salida a CSV y JSON.
 *
 * Formato neutro para lo que no sea Excel ni Power BI: cargar a una base,
 * pasarlo a Python o abrirlo con cualquier herramienta. Se escribe con BOM
 * UTF-8 y separador coma, y las fechas en ISO, que es lo que espera cualquier
 * parser serio.
 */

import { descargarCsv, descargarJson, descargarBlob } from './descargar.js';
import { iso, nombreArchivo } from '../format.js';
import { TABLAS } from '../ingest/schema.js';

/** Escapa un valor según RFC 4180. */
function celda(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : iso(v);
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Convierte filas a texto CSV. Las columnas se toman del esquema o de la primera fila. */
export function aCsv(filas, columnas) {
  if (!filas.length) return '';
  const cols = columnas ?? Object.keys(filas[0]);
  const cabecera = cols.map((c) => celda(c.label ?? c.clave ?? c)).join(',');
  const cuerpo = filas.map((f) => cols.map((c) => celda(f[c.clave ?? c])).join(','));
  return [cabecera, ...cuerpo].join('\r\n');
}

/** Descarga una tabla suelta como CSV. */
export function descargarTablaCsv(filas, nombre, columnas) {
  descargarCsv(aCsv(filas, columnas), `${nombreArchivo(nombre)}.csv`);
}

/**
 * Descarga el conjunto completo como varios CSV.
 *
 * Sin dependencia de compresión: se emite un archivo por tabla, separados por
 * un pequeño retardo para que el navegador no descarte las descargas en lote.
 */
export async function descargarPaqueteCsv(store, vista = null) {
  const fecha = iso(new Date());
  const sufijo = vista?.sujeto ? nombreArchivo(vista.sujeto.nombre_organizacion) : 'completo';

  const conjuntos = vista
    ? {
        Detalle_entregas: vista.detalles,
        Lotes: [...new Map([...vista.lotes, ...vista.lotesRecibidos].map((l) => [l.id_lote, l])).values()],
        Donaciones: vista.donaciones,
        Entregas: vista.entregas,
        Organizaciones: vista.organizaciones,
        Donantes: vista.donantes,
        Incidencias: vista.incidencias,
      }
    : store.tablas;

  const emitidos = [];
  for (const [tabla, filas] of Object.entries(conjuntos)) {
    if (!filas?.length) continue;
    const columnas = TABLAS[tabla]?.campos
      .map((c) => c.campo)
      .filter((campo) => !vista || vista.campoVisible(campo));
    const nombre = `${nombreArchivo(tabla)}-${sufijo}-${fecha}.csv`;
    descargarCsv(aCsv(filas, columnas), nombre);
    emitidos.push(nombre);
    // Los navegadores bloquean descargas múltiples disparadas en el mismo tick
    await new Promise((r) => setTimeout(r, 220));
  }
  return emitidos;
}

/** Exporta el reporte completo como JSON, con su sello. Útil para integrar. */
export function descargarReporteJson(reporte) {
  const limpio = {
    folio: reporte.folio,
    hash: reporte.hash,
    huella: reporte.huella,
    emitidoEn: reporte.emitidoEn.toISOString(),
    versionReglas: reporte.versionReglas,
    plantilla: reporte.plantilla.id,
    destinatario: reporte.destinatario,
    periodo: {
      desde: reporte.periodo.desde ? iso(reporte.periodo.desde) : null,
      hasta: reporte.periodo.hasta ? iso(reporte.periodo.hasta) : null,
      etiqueta: reporte.periodo.etiqueta,
    },
    titular: reporte.titular,
    narrativa: reporte.narrativa.map((p) => p.replace(/\*\*/g, '')),
    totales: reporte.vista.totales,
    alcanceExcluido: reporte.vista.excluido,
    sello: {
      ...reporte.sello,
      cargadoEn: reporte.sello.cargadoEn?.toISOString?.() ?? null,
    },
    secciones: reporte.secciones.map((s) => ({
      id: s.id,
      titulo: s.titulo,
      bloques: s.bloques.map((b) => {
        if (b.tipo === 'tabla') {
          return {
            tipo: 'tabla',
            subtitulo: b.subtitulo ?? null,
            columnas: b.columnas.map((c) => ({ clave: c.clave, label: c.label, tipo: c.tipo })),
            filas: b.filas.map((f) => {
              const fila = {};
              for (const c of b.columnas) {
                const v = f[c.clave];
                fila[c.clave] = v instanceof Date ? iso(v) : v ?? null;
              }
              return fila;
            }),
          };
        }
        if (b.tipo === 'serie') {
          return {
            tipo: 'serie',
            medidas: b.medidas,
            puntos: b.puntos.map(({ _filas, ...p }) => p),
          };
        }
        return b;
      }),
    })),
  };
  descargarJson(limpio, `reporte-${reporte.folio}.json`);
}

/**
 * Exporta el acta de validación como texto plano.
 * Sirve como evidencia adjunta cuando un informe se emite con avisos.
 */
export function descargarActaValidacion(store) {
  const acta = store.meta.acta;
  const lineas = [
    'ACTA DE VALIDACIÓN — KERNEL NUTRITIVO',
    '='.repeat(72),
    `Archivo:        ${store.meta.archivo.nombre}`,
    `Procesado:      ${store.meta.construidoEn.toISOString()}`,
    `Filas leídas:   ${Object.values(store.tablas).reduce((s, t) => s + t.length, 0)}`,
    `Hojas:          ${store.meta.hojasReconocidas.map((h) => `${h.hoja} (${h.filas})`).join(', ')}`,
    `Comprobaciones: ${acta.comprobaciones.length}`,
    `Errores:        ${acta.errores}`,
    `Avisos:         ${acta.avisos}`,
    `Resultado:      ${acta.ok ? 'APROBADA' : 'CON ERRORES BLOQUEANTES'}`,
    '',
  ];

  for (const c of acta.comprobaciones) {
    const estado = c.estado === 'ok' ? 'OK    ' : c.estado === 'aviso' ? 'AVISO ' : 'ERROR ';
    lineas.push(`[${estado}] ${c.familia} · ${c.titulo}`);
    lineas.push(`          ${c.descripcion}`);
    if (c.total > 0) {
      lineas.push(`          ${c.total} fila(s) afectada(s):`);
      for (const a of c.afectadas.slice(0, 20)) {
        lineas.push(`            · ${a.hoja}${a.filaHoja ? `:${a.filaHoja}` : ''} — ${a.id} — ${a.detalle}`);
      }
      if (c.total > c.afectadas.length) {
        lineas.push(`            … y ${c.total - c.afectadas.length} más.`);
      }
    }
    lineas.push('');
  }

  descargarBlob(
    new Blob(['﻿', lineas.join('\r\n')], { type: 'text/plain;charset=utf-8' }),
    `acta-validacion-${iso(new Date())}.txt`,
  );
}
