/**
 * Estado global de datos.
 *
 * La única fuente es Postgres (GET /api/datos): al arrancar se lee la base,
 * se adapta a lectura, se valida y se construye el modelo con el mismo
 * pipeline que una subida de archivo. No hay datos "precocinados" en el
 * código. Los libros que sube fundación se guardan vía POST /api/carga y
 * después se relee lo guardado.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { leerArchivo } from '../lib/ingest/parseWorkbook.js';
import { adaptarDatosDB } from '../lib/ingest/desdeDB.js';
import { obtenerDatos, enviarCarga } from '../lib/api.js';
import { validar } from '../lib/validate/validate.js';
import { construirModelo } from '../lib/model/buildStore.js';
import { crearBitacora } from '../lib/bitacora.js';
import { generarReporte, periodoSugerido } from '../lib/report/generate.js';
import { reemplazarReportes } from './registroReportes.js';
import { useSesion } from './SesionProvider.jsx';

const Ctx = createContext(null);

/** Etapas del pipeline, en el orden en que se muestran al usuario. */
export const ETAPAS = [
  { id: 'leer', label: 'Leyendo el archivo' },
  { id: 'validar', label: 'Validando integridad' },
  { id: 'modelar', label: 'Construyendo el modelo' },
  { id: 'reportar', label: 'Preparando los informes de cada benefactor' },
  { id: 'listo', label: 'Listo' },
];

export function DatosProvider({ children }) {
  const { autenticado, usuario } = useSesion();
  const [estado, setEstado] = useState('cargando'); // cargando | listo | error
  const [etapa, setEtapa] = useState('leer');
  const [store, setStore] = useState(null);
  const [error, setError] = useState(null);
  const [reportesAutomaticos, setReportesAutomaticos] = useState([]);
  const enProceso = useRef(false);
  const revision = useRef(0);
  // La bitácora vive en un ref porque es un objeto con identidad estable, pero
  // sus entradas se publican como estado: leer `ref.current` durante el render
  // no garantizaría que React vuelva a pintar cuando se añade una entrada.
  const bitacora = useRef(crearBitacora());
  const [entradasBitacora, setEntradasBitacora] = useState([]);

  /** Corre el pipeline completo sobre un origen y publica el resultado. */
  const procesar = useCallback(async (obtenerLectura, origen, { lanzar = true } = {}) => {
    const solicitud = ++revision.current;
    const inicio = performance.now();
    enProceso.current = true;
    setEstado('cargando');
    setError(null);
    try {
      setEtapa('leer');
      const lectura = await obtenerLectura();

      // Cede el hilo para que la interfaz pueda pintar cada etapa
      setEtapa('validar');
      await new Promise((r) => setTimeout(r, 0));
      const acta = validar(lectura);
      // Vía archivo un error bloquea (se conserva lo último válido); vía DB el
      // acta se publica tal cual: la base manda y su salud queda a la vista.
      if (!acta.ok && lanzar) {
        const problemas = acta.comprobaciones.filter((c) => c.estado === 'error').map((c) => c.titulo).join('; ');
        throw new Error(`El archivo tiene ${acta.errores} errores de validación. ${problemas}. Corrige el libro y vuelve a cargarlo.`);
      }

      setEtapa('modelar');
      await new Promise((r) => setTimeout(r, 0));
      if (solicitud !== revision.current) return { ok: false, cancelado: true };
      const nuevo = construirModelo(lectura, acta);
      nuevo.meta.origen = origen;
      setEtapa('reportar');
      await new Promise((r) => setTimeout(r, 0));
      const automaticos = [];
      for (const donante of acta.ok ? nuevo.tablas.Donantes : []) {
        const periodo = periodoSugerido(nuevo, donante, 'benefactor');
        automaticos.push(await generarReporte(nuevo, {
          plantilla: 'benefactor', id: donante.id_donante,
          desde: periodo.desde, hasta: periodo.hasta,
        }));
      }

      if (solicitud !== revision.current) return { ok: false, cancelado: true };
      nuevo.meta.automatizacion = { duracionMs: Math.round(performance.now() - inicio), informes: automaticos.length, validado: acta.ok };
      await bitacora.current.registrar({
        tipo: 'carga',
        titulo: `Carga de datos — ${lectura.archivo.nombre}`,
        detalle: `${Object.values(nuevo.tablas).reduce((s, t) => s + t.length, 0)} filas en ${lectura.hojasReconocidas.length} hojas. ${acta.errores} errores, ${acta.avisos} avisos.`,
        origen,
        datos: {
          archivo: lectura.archivo.nombre,
          bytes: lectura.archivo.bytes,
          hojas: lectura.hojasReconocidas.length,
          errores: acta.errores,
          avisos: acta.avisos,
          informesPreparados: automaticos.length,
          duracionMs: acta.duracionMs + nuevo.meta.duracionMs,
        },
      });

      if (solicitud !== revision.current) return { ok: false, cancelado: true };
      reemplazarReportes(automaticos);
      setReportesAutomaticos(automaticos);
      setStore(nuevo);
      setEtapa('listo');
      setEstado('listo');
      setEntradasBitacora([...bitacora.current.entradas]);
      return { ok: true, store: nuevo, acta };
    } catch (e) {
      if (solicitud !== revision.current) return { ok: false, cancelado: true };
      setError(e instanceof Error ? e : new Error(String(e)));
      setEstado('error');
      return { ok: false, error: e };
    } finally {
      if (solicitud === revision.current) enProceso.current = false;
    }
  }, []);

  /** Lee la base de datos y publica lo que hay en ella. Es la única fuente. */
  const cargarDesdeDB = useCallback(
    () => procesar(
      async () => adaptarDatosDB(await obtenerDatos()),
      'base de datos',
      { lanzar: false },
    ),
    [procesar],
  );

  /**
   * Carga al entrar, y solo al entrar.
   *
   * La API devuelve filas distintas según el rol de quien pregunta, así que
   * pedirlas antes del login devolvía 401 y dejaba la pantalla en error para
   * siempre. Y al salir hay que soltarlas: si la siguiente cuenta de la misma
   * pestaña es de otro rol, los datos del anterior seguirían en memoria.
   */
  useEffect(() => {
    revision.current++;
    enProceso.current = false;
    setStore(null);
    if (!autenticado) {
      setStore(null);
      setReportesAutomaticos([]);
      reemplazarReportes([]);
      setError(null);
      setEstado('cargando');
      setEtapa('leer');
      return;
    }
    cargarDesdeDB();
    // El correo en las dependencias: cambiar de cuenta en la misma pestaña
    // tiene que releer, aunque `autenticado` no llegue a pasar por false.
  }, [autenticado, usuario?.correo, cargarDesdeDB]);

  /**
   * Sube el libro del usuario a la base (validación local con nº de fila
   * primero; el servidor re-valida al importar) y relee lo guardado.
   */
  const cargarArchivo = useCallback(
    async (file) => {
      if (enProceso.current) return { ok: false, error: new Error('Hay una actualización en curso.') };
      return procesar(async () => {
        const lectura = await leerArchivo(file);
        const acta = validar(lectura);
        if (!acta.ok) throw new Error(`El archivo tiene ${acta.errores} errores. ${acta.comprobaciones.filter((c) => c.estado === 'error').map((c) => c.titulo).join('; ')}`);
        await enviarCarga(file);
        // Solo se publica el conjunto confirmado por el servidor.
        return adaptarDatosDB(await obtenerDatos());
      }, 'base de datos', { lanzar: false });
    },
    [procesar],
  );

  /** Relee la base de datos. */
  const restablecer = useCallback(() => cargarDesdeDB(), [cargarDesdeDB]);

  const registrarEnBitacora = useCallback(async (entrada) => {
    await bitacora.current.registrar(entrada);
    setEntradasBitacora([...bitacora.current.entradas]);
  }, []);

  /** Recalcula la cadena de hashes y dice si algún registro fue alterado. */
  const verificarBitacora = useCallback(() => bitacora.current.verificar(), []);

  const valor = useMemo(
    () => ({
      estado,
      etapa,
      store,
      error,
      reportesAutomaticos,
      cargarArchivo,
      restablecer,
      recargar: cargarDesdeDB,
      registrarEnBitacora,
      verificarBitacora,
      entradasBitacora,
    }),
    [estado, etapa, store, error, reportesAutomaticos, cargarArchivo, restablecer, cargarDesdeDB,
      registrarEnBitacora, verificarBitacora, entradasBitacora],
  );

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useDatos() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useDatos debe usarse dentro de <DatosProvider>.');
  return ctx;
}

/** Acceso directo al modelo. Solo válido dentro de rutas ya cargadas. */
export function useStore() {
  const { store } = useDatos();
  if (!store) throw new Error('El modelo aún no está disponible.');
  return store;
}
