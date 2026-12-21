/**
 * Agregación.
 *
 * Un solo motor de group-by declarativo para toda la aplicación: el panel, la
 * ficha de un benefactor, el gráfico y la hoja de Excel exportada calculan sus
 * cifras con esta misma función. Que compartan el código es lo que garantiza
 * que el número del dashboard y el número del reporte no puedan divergir.
 *
 * Toda agregación conserva las filas que la componen en `_filas`, para que
 * cualquier cifra pueda abrir su procedencia.
 */

import { claveMes, etiquetaMes } from '../format.js';

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/**
 * Agrupa filas y calcula medidas.
 *
 * @param {object[]} filas
 * @param {object} spec
 * @param {(fila:object)=>string|null} spec.clave   agrupador; null descarta la fila
 * @param {Record<string,string|Function>} [spec.sumas]   medida → campo o función
 * @param {Record<string,string|Function>} [spec.unicos]  medida → campo cuyos valores distintos se cuentan
 * @param {(fila:object)=>string} [spec.etiqueta]   texto legible del grupo
 * @param {boolean} [spec.guardarFilas=true]        conservar las filas de origen
 * @returns {Array<{clave:string, etiqueta:string, n:number, _filas:object[]}>}
 */
export function agregar(filas, spec) {
  const { clave, sumas = {}, unicos = {}, etiqueta, guardarFilas = true } = spec;
  const mapa = new Map();
  const nombresSuma = Object.keys(sumas);
  const nombresUnico = Object.keys(unicos);

  for (const fila of filas) {
    const k = clave(fila);
    if (k === null || k === undefined || k === '') continue;

    let grupo = mapa.get(k);
    if (!grupo) {
      grupo = { clave: k, etiqueta: etiqueta ? etiqueta(fila) : String(k), n: 0, _filas: [] };
      for (const nombre of nombresSuma) grupo[nombre] = 0;
      for (const nombre of nombresUnico) grupo[`_set_${nombre}`] = new Set();
      mapa.set(k, grupo);
    }

    grupo.n++;
    if (guardarFilas) grupo._filas.push(fila);

    for (const nombre of nombresSuma) {
      const acceso = sumas[nombre];
      grupo[nombre] += n(typeof acceso === 'function' ? acceso(fila) : fila[acceso]);
    }
    for (const nombre of nombresUnico) {
      const acceso = unicos[nombre];
      const v = typeof acceso === 'function' ? acceso(fila) : fila[acceso];
      if (v !== null && v !== undefined && v !== '') grupo[`_set_${nombre}`].add(v);
    }
  }

  const salida = [...mapa.values()];
  for (const g of salida) {
    for (const nombre of nombresUnico) {
      g[nombre] = g[`_set_${nombre}`].size;
      delete g[`_set_${nombre}`];
    }
  }
  return salida;
}

/** Ordena descendente por una medida y se queda con los primeros. */
export function top(grupos, medida, cuantos = 8) {
  return [...grupos].sort((a, b) => n(b[medida]) - n(a[medida])).slice(0, cuantos);
}

/**
 * Agrupa los sobrantes de un ranking en una fila "Otros", para que el total
 * del gráfico siga siendo el total real y no una muestra parcial.
 */
export function topConOtros(grupos, medida, cuantos = 7, etiquetaOtros = 'Otros') {
  const ordenados = [...grupos].sort((a, b) => n(b[medida]) - n(a[medida]));
  if (ordenados.length <= cuantos + 1) return ordenados;

  const cabeza = ordenados.slice(0, cuantos);
  const cola = ordenados.slice(cuantos);
  const otros = {
    clave: '__otros__',
    etiqueta: `${etiquetaOtros} (${cola.length})`,
    n: cola.reduce((s, g) => s + g.n, 0),
    _filas: cola.flatMap((g) => g._filas),
    esOtros: true,
  };
  for (const k of Object.keys(cabeza[0] ?? {})) {
    if (typeof cabeza[0][k] === 'number' && k !== 'n') {
      otros[k] = cola.reduce((s, g) => s + n(g[k]), 0);
    }
  }
  return [...cabeza, otros];
}

/**
 * Serie mensual sin huecos.
 *
 * Los meses sin actividad se rellenan con ceros: un gráfico de línea que salta
 * de julio a septiembre miente sobre la forma de la serie.
 */
export function serieMensual(filas, campoFecha, sumas, mesesCubiertos) {
  const grupos = agregar(filas, {
    clave: (f) => claveMes(f[campoFecha]),
    sumas,
    guardarFilas: true,
  });
  const porClave = new Map(grupos.map((g) => [g.clave, g]));

  const claves = mesesCubiertos?.length
    ? mesesCubiertos
    : [...porClave.keys()].sort();

  return claves.map((clave) => {
    const g = porClave.get(clave);
    const base = { clave, etiqueta: etiquetaMes(clave), n: 0, _filas: [] };
    for (const nombre of Object.keys(sumas)) base[nombre] = 0;
    return g ? { ...g, etiqueta: etiquetaMes(clave) } : base;
  });
}

/** Variación relativa entre el último punto de la serie y el anterior. */
export function variacion(serie, medida) {
  if (serie.length < 2) return null;
  const actual = n(serie[serie.length - 1][medida]);
  const previo = n(serie[serie.length - 2][medida]);
  if (previo === 0) return null;
  return (actual - previo) / previo;
}

/** Suma total de una medida en un conjunto de grupos o filas. */
export function sumar(filas, acceso) {
  let t = 0;
  for (const f of filas) t += n(typeof acceso === 'function' ? acceso(f) : f[acceso]);
  return t;
}

/** Valores distintos de un campo, ordenados, para poblar filtros. */
export function valoresDe(filas, campo) {
  const set = new Set();
  for (const f of filas) {
    const v = f[campo];
    if (v !== null && v !== undefined && v !== '') set.add(v);
  }
  return [...set].sort((a, b) => String(a).localeCompare(String(b), 'es'));
}

/* ── Medidas estándar ──────────────────────────────────────────────────────
   Se declaran una vez y se reutilizan. Cada medida lleva su fórmula, que la
   interfaz muestra junto al número y el Excel escribe en la hoja de
   metodología.                                                              */

export const MEDIDAS_LOTE = {
  kgRecibidos: 'kg_recibidos',
  kgAceptados: 'kg_aceptados',
  kgDescartados: 'kg_descartados',
  kgDistribuidos: 'kg_distribuidos',
  kgSaldo: 'kg_saldo',
  valorRecuperado: 'valor_recuperado_usd',
};

export const MEDIDAS_DETALLE = {
  kgEntregados: 'kg_entregados',
  raciones: 'raciones_estimadas',
  valorEntregado: 'valor_entregado_usd',
  unidades: 'unidades_equivalentes',
};

export const MEDIDAS_ENTREGA = {
  kgEntregados: 'kg_entregados',
  raciones: 'raciones_estimadas',
  personas: 'personas_alcanzadas_estimadas',
  valorEntregado: 'valor_entregado_usd',
};

/** Catálogo de indicadores: etiqueta, unidad, fórmula y cómo se lee. */
export const INDICADORES = {
  kgRecibidos: {
    label: 'Kg recibidos', unidad: 'kg', formula: 'suma de kg_recibidos de los lotes',
    ayuda: 'Peso verificado en balanza al ingresar al centro de acopio.',
  },
  kgAceptados: {
    label: 'Kg aceptados', unidad: 'kg', formula: 'suma de kg_aceptados de los lotes',
    ayuda: 'Peso que superó el control de calidad y entró al inventario.',
  },
  kgDescartados: {
    label: 'Kg descartados', unidad: 'kg', formula: 'suma de kg_descartados de los lotes',
    ayuda: 'Peso retirado en el control de calidad, con su motivo registrado.',
  },
  kgDistribuidos: {
    label: 'Kg distribuidos', unidad: 'kg', formula: 'suma de kg_entregados del detalle de entregas',
    ayuda: 'Peso que efectivamente salió hacia una organización receptora.',
  },
  kgSaldo: {
    label: 'Saldo en bodega', unidad: 'kg', formula: 'kg aceptados − kg distribuidos',
    ayuda: 'Alimento aceptado que todavía no se ha entregado.',
  },
  valorRecuperado: {
    label: 'Valor recuperado', unidad: 'USD', formula: 'kg aceptados × valor referencial USD/kg',
    ayuda: 'Valor de mercado referencial del alimento rescatado. No es un precio pagado.',
  },
  valorEntregado: {
    label: 'Valor entregado', unidad: 'USD', formula: 'kg entregados × valor referencial USD/kg',
    ayuda: 'Valor referencial de lo que llegó a las organizaciones.',
  },
  raciones: {
    label: 'Raciones estimadas', unidad: 'raciones', formula: 'kg entregados ÷ 0,45 kg por ración',
    ayuda: 'Supuesto declarado por la Fundación en la hoja Catálogos del libro de datos.',
  },
  merma: {
    label: 'Merma', unidad: '%', formula: 'kg descartados ÷ kg recibidos',
    ayuda: 'Proporción del alimento recibido que no pudo aprovecharse.',
  },
  aprovechamiento: {
    label: 'Aprovechamiento', unidad: '%', formula: 'kg distribuidos ÷ kg aceptados',
    ayuda: 'Proporción del inventario apto que ya llegó a destino.',
  },
  personas: {
    label: 'Población de referencia alcanzada', unidad: 'personas',
    formula: 'suma de la población que declara cada organización receptora alcanzada',
    ayuda: 'No es el número de personas que comieron: es la población que atienden las organizaciones a las que llegó el alimento. Una misma persona puede estar contada por una sola organización, pero el alimento recibido no cubre necesariamente a toda su población.',
  },
  co2Evitado: {
    label: 'CO₂e evitado', unidad: 'kg CO₂e', formula: 'kg distribuidos × 2,5 kg CO₂e por kg',
    ayuda: 'Estimación divulgativa con un factor promedio de literatura. No es una medición.',
  },
};
