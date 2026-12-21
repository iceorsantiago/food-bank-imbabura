/**
 * Descarga de archivos generados en el navegador.
 *
 * Todo se produce en el cliente: el archivo nunca viaja a un servidor, lo que
 * además de ser más rápido evita que datos de la Fundación salgan del equipo
 * de quien genera el informe.
 */

/**
 * Dispara la descarga de un Blob con el nombre indicado.
 *
 * El anclaje y la URL del blob se mantienen vivos un rato largo a propósito.
 * Un libro de Excel de varios cientos de kilobytes tarda en escribirse a disco,
 * y si se revoca la URL o se quita el enlace antes de que el navegador termine,
 * la descarga se cancela a medio camino: empieza con el nombre correcto y no
 * llega ningún archivo. Se vio en Chrome sin interfaz, pero es una carrera
 * real que también puede darse en un equipo lento.
 */
export function descargarBlob(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();

  const limpiar = () => {
    URL.revokeObjectURL(url);
    a.remove();
  };
  // 60 s cubre de sobra el archivo más grande que genera la aplicación.
  const temporizador = setTimeout(limpiar, 60_000);
  // Si la pestaña se cierra antes, no se deja el objeto colgando en memoria.
  window.addEventListener('pagehide', () => {
    clearTimeout(temporizador);
    limpiar();
  }, { once: true });
}

export function descargarTexto(texto, nombre, tipo = 'text/plain;charset=utf-8') {
  descargarBlob(new Blob([texto], { type: tipo }), nombre);
}

/**
 * CSV con BOM UTF-8. Sin el BOM, Excel en Windows abre el archivo en la
 * codificación del sistema y destroza todas las tildes y las eñes.
 */
export function descargarCsv(texto, nombre) {
  descargarBlob(new Blob(['﻿', texto], { type: 'text/csv;charset=utf-8' }), nombre);
}

export function descargarJson(datos, nombre) {
  descargarTexto(JSON.stringify(datos, null, 2), nombre, 'application/json;charset=utf-8');
}

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function descargarXlsx(buffer, nombre) {
  descargarBlob(new Blob([buffer], { type: MIME_XLSX }), nombre);
}
