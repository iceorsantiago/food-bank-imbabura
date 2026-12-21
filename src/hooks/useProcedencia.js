import { useCallback, useMemo, useState } from 'react';

/**
 * Estado del cajón de procedencia.
 *
 * Cualquier pantalla que muestre cifras agregadas lo usa: `abrir` recibe el
 * título de la cifra y las filas que la componen, y devuelve las props listas
 * para <CajonProcedencia />. Tenerlo centralizado evita que cada pantalla
 * invente su propia forma de responder "¿de dónde sale esto?".
 */
export function useProcedencia() {
  const [estado, setEstado] = useState(null);

  const abrir = useCallback((titulo, filas, opciones = {}) => {
    setEstado({ titulo, filas: filas ?? [], formula: opciones.formula, tabla: opciones.tabla });
  }, []);

  const cerrar = useCallback(() => setEstado(null), []);

  const props = useMemo(() => ({
    abierto: Boolean(estado),
    onCerrar: cerrar,
    titulo: estado?.titulo ?? '',
    formula: estado?.formula,
    filas: estado?.filas ?? [],
    tabla: estado?.tabla,
  }), [estado, cerrar]);

  return { abrir, cerrar, props };
}
