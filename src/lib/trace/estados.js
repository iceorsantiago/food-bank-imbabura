/**
 * El recorrido de un lote como una secuencia de estados.
 *
 * Los diez puntos de control de `chain.js` son lo que se le enseña a quien
 * audita: incluyen actores y documentos que nadie «confirma» —la organización
 * donante, la beneficiaria—. En bodega hace falta otra cosa: la lista corta de
 * lo que una persona puede confirmar con el teléfono en la mano, en orden.
 *
 * Son los cinco tipos que admite `eventos_trazabilidad`, y son los mismos
 * eventos: esto no es un modelo paralelo, es la vista operativa del que ya
 * existe. Confirmar aquí alimenta la cadena de diez puntos sin duplicar nada.
 */

/** Los cinco estados, en el orden en que ocurren. */
export const ESTADOS = [
  {
    id: 'Recepcion',
    label: 'Recibido',
    verbo: 'Confirmar recepción',
    descripcion: 'El lote llegó al centro de acopio y se pesó.',
    icono: 'entrega',
  },
  {
    id: 'Control_calidad',
    label: 'Revisado',
    verbo: 'Confirmar control de calidad',
    descripcion: 'Se revisó el estado del alimento y se apartó lo no apto.',
    icono: 'temperatura',
  },
  {
    id: 'Almacenamiento',
    label: 'Almacenado',
    verbo: 'Confirmar almacenamiento',
    descripcion: 'El lote quedó guardado en su ubicación de bodega.',
    icono: 'base',
  },
  {
    id: 'Salida_bodega',
    label: 'Despachado',
    verbo: 'Confirmar despacho',
    descripcion: 'El lote salió de bodega para su reparto.',
    icono: 'traza',
  },
  {
    id: 'Entrega',
    label: 'Entregado',
    verbo: 'Confirmar entrega',
    descripcion: 'La organización receptora firmó el comprobante.',
    icono: 'check',
  },
];

/** Índice por id, para no recorrer la lista en cada búsqueda. */
const POR_ID = new Map(ESTADOS.map((e) => [e.id, e]));

export const estadoPorId = (id) => POR_ID.get(id) ?? null;

/**
 * Resuelve en qué punto va un lote a partir de sus eventos.
 *
 * Devuelve los cinco estados anotados con su confirmación, cuál es el actual
 * y cuál el siguiente por confirmar.
 *
 * Un estado puede confirmarse aunque falte uno anterior: la realidad de una
 * bodega no siempre es ordenada, y bloquear el registro haría que el dato se
 * pierda en vez de capturarse tarde. Lo que sí se hace es no fingir que el
 * recorrido está completo: `pendientes` cuenta los huecos, vengan de donde
 * vengan.
 *
 * @param {Array}  eventos  filas de eventos_trazabilidad del lote
 * @returns {{pasos: Array, actual: object|null, siguiente: object|null, confirmados: number, pendientes: number}}
 */
export function recorridoDeLote(eventos = []) {
  const porTipo = new Map();
  for (const ev of eventos) {
    const previo = porTipo.get(ev.tipo_evento);
    // Si hay varias confirmaciones del mismo punto, manda la última.
    if (!previo || new Date(ev.escaneado_en) > new Date(previo.escaneado_en)) {
      porTipo.set(ev.tipo_evento, ev);
    }
  }

  const pasos = ESTADOS.map((estado) => {
    const evento = porTipo.get(estado.id) ?? null;
    return { ...estado, evento, confirmado: Boolean(evento) };
  });

  const confirmados = pasos.filter((p) => p.confirmado).length;
  const siguiente = pasos.find((p) => !p.confirmado) ?? null;
  // El actual es el último confirmado, no el primero: es lo que responde a
  // «¿dónde está este lote ahora?».
  const actual = [...pasos].reverse().find((p) => p.confirmado) ?? null;

  return { pasos, actual, siguiente, confirmados, pendientes: pasos.length - confirmados };
}
