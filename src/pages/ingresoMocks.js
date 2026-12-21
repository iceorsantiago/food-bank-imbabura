/**
 * Catálogos libres del borrador visual de "Ingreso de datos".
 * Solo campos sin CHECK en la DB (canal, motivo, centro, responsables...).
 * Donantes, productos y listas cerradas (resultado, severidad...) salen del
 * store (`useStore()`), que es la única fuente de verdad compatible con la DB.
 * ponytail: datos locales hasta que exista endpoint; reemplazar por fetch aquí.
 */

export const CANALES = ['Entrega en bodega', 'Retiro programado', 'Convenio recurrente', 'Campaña puntual'];

export const MOTIVOS = ['Excedente de producción', 'Cercano a vencimiento', 'Error de etiquetado', 'Donación programada', 'Devolución de cliente'];

export const CENTROS = ['Bodega central Ibarra', 'Acopio Otavalo', 'Punto frío Atuntaqui'];

export const RESPONSABLES = ['M. Quishpe', 'J. Andrango', 'L. Morales', 'S. Paredes'];

/** Valores del CHECK de la DB (lotes.resultado_control_calidad). */
export const RESULTADOS = ['Apto', 'Rechazado'];

export const MOTIVOS_DESCARTE = [
  'Producto deteriorado',
  'Empaque dañado',
  'Vencimiento',
  'Temperatura inadecuada',
  'Contaminación',
  'Otro',
];

export const TIPOS_INCIDENCIA = [
  'Temperatura fuera de rango',
  'Diferencia de peso',
  'Producto no conforme',
  'Empaque deteriorado',
  'Retraso en retiro',
  'Documento incompleto',
  'Otro',
];

export const SEVERIDADES = ['Baja', 'Media', 'Alta'];
