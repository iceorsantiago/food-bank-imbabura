import { useCallback, useEffect, useState } from 'react';

const CLAVE = 'kernel-nutritivo-tema';

function temaInicial() {
  try {
    const guardado = localStorage.getItem(CLAVE);
    if (guardado === 'dark' || guardado === 'light') return guardado;
  } catch {
    // Navegación privada o almacenamiento bloqueado: se sigue con la preferencia del sistema
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Tema claro/oscuro persistido. Por defecto sigue la preferencia del sistema. */
export function useTema() {
  const [tema, setTema] = useState(temaInicial);

  useEffect(() => {
    document.documentElement.dataset.theme = tema;
    try {
      localStorage.setItem(CLAVE, tema);
    } catch {
      // Sin persistencia el tema sigue funcionando durante la sesión
    }
  }, [tema]);

  const alternar = useCallback(() => setTema((t) => (t === 'dark' ? 'light' : 'dark')), []);
  return { tema, alternar };
}
