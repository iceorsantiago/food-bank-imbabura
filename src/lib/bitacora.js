/**
 * Bitácora encadenada.
 *
 * Cada entrada guarda el hash de la anterior, igual que un libro de actas
 * foliado: alterar un registro pasado invalida todos los posteriores y la
 * comprobación lo detecta. Para el reto, esto es lo que permite responder a un
 * auditor "este reporte salió de esta carga, y esta carga no se ha tocado".
 *
 * Vive en memoria durante la sesión. No sale del navegador.
 */

/** SHA-256 en hexadecimal usando la API del navegador. */
export async function sha256(texto) {
  const datos = new TextEncoder().encode(texto);
  const buffer = await crypto.subtle.digest('SHA-256', datos);
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Huella corta y legible para mostrar en pantalla: "a3f9-21c4-8b07". */
export function huellaCorta(hash) {
  if (!hash) return '—';
  return `${hash.slice(0, 4)}-${hash.slice(4, 8)}-${hash.slice(8, 12)}`.toUpperCase();
}

const GENESIS = '0'.repeat(64);

export function crearBitacora() {
  const entradas = [];

  return {
    entradas,

    /**
     * Añade una entrada al final de la cadena.
     * @param {{tipo: string, titulo: string, detalle?: string, origen?: string, datos?: object}} entrada
     */
    async registrar(entrada) {
      const anterior = entradas.length ? entradas[entradas.length - 1].hash : GENESIS;
      const momento = new Date();
      const cuerpo = JSON.stringify({
        n: entradas.length + 1,
        tipo: entrada.tipo,
        titulo: entrada.titulo,
        detalle: entrada.detalle ?? '',
        origen: entrada.origen ?? '',
        datos: entrada.datos ?? {},
        momento: momento.toISOString(),
        anterior,
      });
      const hash = await sha256(cuerpo);
      const registro = {
        n: entradas.length + 1,
        ...entrada,
        momento,
        anterior,
        hash,
      };
      entradas.push(registro);
      return registro;
    },

    /** Recalcula la cadena y devuelve la primera entrada alterada, si la hay. */
    async verificar() {
      let anterior = GENESIS;
      for (const e of entradas) {
        const cuerpo = JSON.stringify({
          n: e.n,
          tipo: e.tipo,
          titulo: e.titulo,
          detalle: e.detalle ?? '',
          origen: e.origen ?? '',
          datos: e.datos ?? {},
          momento: e.momento.toISOString(),
          anterior,
        });
        const esperado = await sha256(cuerpo);
        if (esperado !== e.hash || e.anterior !== anterior) {
          return { intacta: false, rota: e.n };
        }
        anterior = e.hash;
      }
      return { intacta: true, rota: null };
    },
  };
}
