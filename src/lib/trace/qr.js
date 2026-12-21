/** Un QR identifica el lote; el operador confirma después el checkpoint. */
export const codigoLote = (id) => `KN:${id}`;
export function loteDesdeCodigo(texto) {
  const valor = String(texto ?? '').trim();
  const id = valor.startsWith('KN:') ? valor.slice(3) : valor;
  return /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : null;
}
