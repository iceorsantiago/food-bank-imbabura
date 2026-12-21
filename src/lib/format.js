/**
 * Formato de presentación. Todo número, fecha o texto que llega al ojo del
 * usuario pasa por aquí, para que el dashboard, la tabla y el PDF impreso
 * digan exactamente lo mismo con los mismos separadores.
 *
 * Locale es-EC: separador de miles ".", decimal ",", moneda USD.
 */

const LOCALE = 'es-EC';

const nf = (min, max) =>
  new Intl.NumberFormat(LOCALE, { minimumFractionDigits: min, maximumFractionDigits: max });

const fmtEntero = nf(0, 0);
const fmtKg = nf(2, 2);
const fmtKgCorto = nf(0, 0);
const fmt1 = nf(1, 1);

const fmtUsd = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const fmtUsdCorto = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const esNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Entero con separador de miles. 129859 → "129.859" */
export const num = (v) => (esNum(v) ? fmtEntero.format(v) : '—');

/** Kilogramos con dos decimales. 65534.98 → "65.534,98" */
export const kg = (v) => (esNum(v) ? fmtKg.format(v) : '—');

/** Kilogramos redondeados, para titulares y ejes. 65534.98 → "65.535" */
export const kgCorto = (v) => (esNum(v) ? fmtKgCorto.format(v) : '—');

/** Dólares. 96323.01 → "$96.323,01" */
export const usd = (v) => (esNum(v) ? fmtUsd.format(v) : '—');

/** Dólares sin centavos, para KPIs. 96323.01 → "$96.323" */
export const usdCorto = (v) => (esNum(v) ? fmtUsdCorto.format(v) : '—');

/** Porcentaje a partir de una fracción 0–1. 0.892 → "89,2 %" */
export const pct = (v, decimales = 1) =>
  esNum(v) ? `${nf(decimales, decimales).format(v * 100)} %` : '—';

/** Porcentaje a partir de un valor ya en escala 0–100. */
export const pctDirecto = (v, decimales = 1) =>
  esNum(v) ? `${nf(decimales, decimales).format(v)} %` : '—';

/** Un decimal, para temperaturas y promedios. */
export const dec1 = (v) => (esNum(v) ? fmt1.format(v) : '—');

/**
 * Abrevia magnitudes en ejes de gráfico, donde el espacio manda.
 * 1250 → "1,3 k" · 65535 → "66 k" · 1250000 → "1,3 M"
 */
export function compacto(v) {
  if (!esNum(v)) return '—';
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${fmt1.format(v / 1_000_000)} M`;
  if (abs >= 10_000) return `${fmtEntero.format(Math.round(v / 1000))} k`;
  if (abs >= 1_000) return `${fmt1.format(v / 1000)} k`;
  return fmtEntero.format(Math.round(v));
}

/* ── Fechas ────────────────────────────────────────────────────────────────
   Toda fecha del sistema vive como Date. Estas funciones nunca inventan una
   zona horaria: trabajan sobre los componentes locales del Date que SheetJS
   construyó, que es como venían escritas en la hoja.                        */

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGO = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const esFecha = (d) => d instanceof Date && !Number.isNaN(d.getTime());

/** 2026-08-10 → "10/08/2026" */
export function fecha(d) {
  if (!esFecha(d)) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}

/** 2026-08-10 → "10 ago 2026" */
export function fechaCorta(d) {
  if (!esFecha(d)) return '—';
  return `${d.getDate()} ${MESES[d.getMonth()].toLowerCase()} ${d.getFullYear()}`;
}

/** 2026-08-10 → "10 de agosto de 2026" — para el cuerpo del reporte */
export function fechaLarga(d) {
  if (!esFecha(d)) return '—';
  return `${d.getDate()} de ${MESES_LARGO[d.getMonth()]} de ${d.getFullYear()}`;
}

/** 2026-08-10T14:32 → "10/08/2026 14:32" — para la bitácora */
export function fechaHora(d) {
  if (!esFecha(d)) return '—';
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${fecha(d)} ${hh}:${mi}`;
}

/** Clave de agrupación mensual estable y ordenable: "2026-08" */
export function claveMes(d) {
  if (!esFecha(d)) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** "2026-08" → "Ago 2026" */
export function etiquetaMes(clave) {
  if (!clave) return '—';
  const [a, m] = clave.split('-');
  return `${MESES[Number(m) - 1]} ${a}`;
}

/** "2026-08" → "agosto de 2026" */
export function etiquetaMesLargo(clave) {
  if (!clave) return '—';
  const [a, m] = clave.split('-');
  return `${MESES_LARGO[Number(m) - 1]} de ${a}`;
}

/** Clave trimestral: "2026-T3" */
export function claveTrimestre(d) {
  if (!esFecha(d)) return null;
  return `${d.getFullYear()}-T${Math.floor(d.getMonth() / 3) + 1}`;
}

/** Días naturales entre dos fechas (b − a). Null si alguna falta. */
export function diasEntre(a, b) {
  if (!esFecha(a) || !esFecha(b)) return null;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** Fecha en formato ISO corto, para nombres de archivo: "2026-08-10" */
export function iso(d) {
  if (!esFecha(d)) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ── Texto ─────────────────────────────────────────────────────────────── */

/** Recorta sin partir palabras a la mitad. */
export function recorta(texto, largo = 44) {
  const s = String(texto ?? '');
  if (s.length <= largo) return s;
  const corte = s.slice(0, largo);
  const esp = corte.lastIndexOf(' ');
  return `${(esp > largo * 0.6 ? corte.slice(0, esp) : corte).trimEnd()}…`;
}

/** Normaliza para comparar: sin tildes, sin mayúsculas, sin espacios extra. */
export function normaliza(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/** "1 lote" / "3 lotes" — evita el "(s)" que afea los reportes. */
export function plural(n, singular, pluralForma) {
  const forma = n === 1 ? singular : (pluralForma ?? `${singular}s`);
  return `${num(n)} ${forma}`;
}

/** Nombre de archivo seguro en Windows y POSIX. */
export function nombreArchivo(texto) {
  return normaliza(texto).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70);
}
