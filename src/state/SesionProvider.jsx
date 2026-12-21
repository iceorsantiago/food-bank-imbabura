/**
 * Sesión: quién entró y con qué módulo.
 *
 * Login real contra backend/api (/api/login, token opaco en sessionStorage).
 * El rol del usuario fija el módulo y el sujeto: las cuentas acotadas no
 * eligen sujeto, viene de su cuenta.
 *
 * Se guarda en `sessionStorage` a propósito: muere al cerrar la pestaña.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MODULOS, politicaDe } from '../lib/scope/modulos.js';
import { cerrarSesion, comprobarSalud, iniciarSesion } from '../lib/api.js';

const CLAVE = 'kernel-nutritivo-sesion';
const Ctx = createContext(null);

const MODULO_DE_ROL = { fundacion: 'administracion', benefactor: 'benefactor', organizacion: 'organizacion' };

function leerGuardada() {
  try {
    const crudo = sessionStorage.getItem(CLAVE);
    if (!crudo) return null;
    const s = JSON.parse(crudo);
    // Sesión con módulo inexistente se descarta en vez de arrastrar un estado imposible.
    if (s?.moduloId && !MODULOS[s.moduloId]) return null;
    return s?.usuario ? s : null;
  } catch {
    return null;
  }
}

export function SesionProvider({ children }) {
  const [sesion, setSesion] = useState(leerGuardada);

  useEffect(() => {
    try {
      if (sesion) sessionStorage.setItem(CLAVE, JSON.stringify(sesion));
      else sessionStorage.removeItem(CLAVE);
    } catch {
      // Navegación privada: la sesión sigue viva en memoria esta carga de página.
    }
  }, [sesion]);

  /** Paso 1: identificarse con correo + clave (la clave sí se comprueba). */
  const entrar = useCallback(async ({ correo, clave }) => {
    if (!(await comprobarSalud())) {
      throw new Error('El backend está apagado. Enciéndelo para entrar.');
    }
    const { usuario } = await iniciarSesion(String(correo ?? '').trim(), clave ?? '');
    const moduloId = MODULO_DE_ROL[usuario.rol] ?? null;
    setSesion({
      usuario: { nombre: usuario.nombre, correo: usuario.correo, rol: usuario.rol },
      // Fundación elige módulo; acotados entran directo a lo suyo.
      moduloId: usuario.rol === 'fundacion' ? null : moduloId,
      sujetoId: usuario.sujeto_id ?? null,
      desde: new Date().toISOString(),
    });
    return { ok: true };
  }, []);

  /** Paso 2: elegir con qué sombrero se trabaja (fundación; acotados ya lo traen). */
  const elegirModulo = useCallback((moduloId, sujetoId = null) => {
    setSesion((s) => (s ? { ...s, moduloId, sujetoId } : s));
  }, []);

  /** Volver al selector sin perder la identificación (solo fundación). */
  const cambiarModulo = useCallback(() => {
    setSesion((s) => {
      if (!s || s.usuario?.rol !== 'fundacion') return s;
      return { ...s, moduloId: null };
    });
  }, []);

  const salir = useCallback(async () => {
    try { await cerrarSesion(); } catch { /* logout local siempre vale */ }
    setSesion(null);
  }, []);

  const valor = useMemo(() => {
    const modulo = sesion?.moduloId ? MODULOS[sesion.moduloId] : null;
    return {
      sesion,
      usuario: sesion?.usuario ?? null,
      modulo,
      sujetoId: sesion?.sujetoId ?? null,
      politica: politicaDe(modulo),
      autenticado: Boolean(sesion?.usuario),
      listo: Boolean(sesion?.usuario && modulo),
      entrar,
      elegirModulo,
      cambiarModulo,
      salir,
    };
  }, [sesion, entrar, elegirModulo, cambiarModulo, salir]);

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useSesion() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSesion debe usarse dentro de <SesionProvider>.');
  return ctx;
}
