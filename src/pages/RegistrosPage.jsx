import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Cabecera, IdTrazable, Etiqueta, Valor } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { Tabla } from '../components/Tabla.jsx';
import { CajonProcedencia } from '../components/CajonProcedencia.jsx';
import { useProcedencia } from '../hooks/useProcedencia.js';
import { useStore } from '../state/DatosProvider.jsx';
import { valoresDe } from '../lib/metrics/aggregate.js';
import { TABLAS } from '../lib/ingest/schema.js';
import { kg, num } from '../lib/format.js';

/**
 * Registros de donaciones, lotes y entregas.
 *
 * Una sola pantalla con tres configuraciones: las tres son tablas densas sobre
 * el mismo motor, y lo que cambia es qué columnas importan en cada una. Mantener
 * un único componente evita que tres pantallas parecidas deriven en tres
 * comportamientos distintos de orden, filtro y exportación.
 */

const CONFIG = {
  Donaciones: {
    icono: 'archivo',
    sub: 'Cada acto de recuperación, con el acta que lo respalda y lo que realmente entró frente a lo que se declaró.',
    orden: { clave: 'fecha_recepcion', dir: 'desc' },
    filtros: ['canal', 'motivo_recuperacion', 'centro_recepcion', 'estado_donacion'],
    buscar: ['id_donacion', 'numero_acta', 'id_donante', 'centro_recepcion', 'canal', 'motivo_recuperacion'],
    totalizar: ['kg_declarados', 'kgRecibidos', 'kgAceptados', 'valorRecuperado'],
  },
  Lotes: {
    icono: 'lote',
    sub: 'El eslabón físico: control de calidad, temperatura, ubicación en bodega y saldo sin distribuir.',
    orden: { clave: 'fecha_recepcion', dir: 'desc' },
    filtros: ['categoria', 'resultado_control_calidad', 'estado_lote', 'ubicacion_almacenamiento'],
    buscar: ['id_lote', 'lote_origen', 'producto', 'categoria', 'id_donacion', 'id_donante'],
    totalizar: ['kg_recibidos', 'kg_aceptados', 'kg_descartados', 'kg_distribuidos', 'kg_saldo', 'valor_recuperado_usd'],
  },
  Entregas: {
    icono: 'entrega',
    sub: 'La salida hacia la comunidad, con el comprobante firmado por quien recibió.',
    orden: { clave: 'fecha_entrega', dir: 'desc' },
    filtros: ['canton', 'ruta', 'estado_entrega'],
    buscar: ['id_entrega', 'numero_comprobante', 'ruta', 'canton', 'id_organizacion'],
    totalizar: ['kg_entregados', 'raciones_estimadas', 'valor_entregado_usd'],
  },
};

export function RegistrosPage({ tabla }) {
  const store = useStore();
  const proc = useProcedencia();
  const meta = TABLAS[tabla];
  const cfg = CONFIG[tabla];
  const filas = store.tablas[tabla];

  const columnas = useMemo(() => {
    if (tabla === 'Donaciones') {
      return [
        { clave: 'id_donacion', label: 'Donación', tipo: 'id', render: (f) => <IdTrazable valor={f.id_donacion} /> },
        { clave: 'numero_acta', label: 'Acta', tipo: 'id', render: (f) => <IdTrazable valor={f.numero_acta} /> },
        { clave: 'fecha_recepcion', label: 'Recepción', tipo: 'fecha' },
        {
          clave: 'id_donante', label: 'Benefactor', tipo: 'texto',
          render: (f) => (
            <Link to={`/benefactores/${f.id_donante}`}>
              {store.por.donante.get(f.id_donante)?.nombre_organizacion ?? f.id_donante}
            </Link>
          ),
        },
        { clave: 'canal', label: 'Canal', tipo: 'texto' },
        { clave: 'motivo_recuperacion', label: 'Motivo', tipo: 'texto' },
        { clave: 'centro_recepcion', label: 'Centro', tipo: 'texto' },
        { clave: 'kg_declarados', label: 'Kg declarados', tipo: 'kg' },
        { clave: 'kgRecibidos', label: 'Kg recibidos', tipo: 'kg' },
        { clave: 'kgAceptados', label: 'Kg aceptados', tipo: 'kg' },
        {
          clave: 'desvio', label: 'Desvío', tipo: 'kg',
          ayuda: 'Diferencia entre lo que entró en balanza y lo que el donante anunció',
          render: (f) => (
            <span style={{ color: Math.abs(f.desvio ?? 0) > 1 ? 'var(--warn)' : undefined }}>
              <Valor v={f.desvio} tipo="kg" signo />
            </span>
          ),
        },
        { clave: 'nLotes', label: 'Lotes', tipo: 'entero' },
        { clave: 'valorRecuperado', label: 'Valor USD', tipo: 'usd' },
        { clave: 'estado_donacion', label: 'Estado', tipo: 'estado' },
      ];
    }

    if (tabla === 'Lotes') {
      return [
        { clave: 'id_lote', label: 'Lote', tipo: 'id', render: (f) => <IdTrazable valor={f.id_lote} /> },
        { clave: 'producto', label: 'Producto', tipo: 'texto' },
        { clave: 'categoria', label: 'Categoría', tipo: 'texto' },
        { clave: 'fecha_recepcion', label: 'Recepción', tipo: 'fecha' },
        { clave: 'kg_recibidos', label: 'Recibidos', tipo: 'kg' },
        { clave: 'kg_aceptados', label: 'Aceptados', tipo: 'kg' },
        { clave: 'kg_descartados', label: 'Descartados', tipo: 'kg' },
        {
          clave: 'merma', label: 'Merma', tipo: 'pct',
          render: (f) => (
            <span style={{ color: (f.merma ?? 0) > 0.1 ? 'var(--warn)' : undefined }}>
              <Valor v={f.merma} tipo="pct" />
            </span>
          ),
        },
        { clave: 'kg_distribuidos', label: 'Distribuidos', tipo: 'kg' },
        { clave: 'kg_saldo', label: 'Saldo', tipo: 'kg' },
        { clave: 'diasBodega', label: 'Días bodega', tipo: 'entero' },
        { clave: 'temperatura_recepcion_c', label: 'Temp.', tipo: 'temp' },
        { clave: 'resultado_control_calidad', label: 'Control', tipo: 'estado' },
        { clave: 'ubicacion_almacenamiento', label: 'Ubicación', tipo: 'texto' },
        {
          clave: 'riesgo', label: 'Fecha preferente', tipo: 'texto',
          ayuda: 'Solo tiene sentido cuando queda saldo por distribuir',
          render: (f) => {
            const t = { vencido: 'danger', critico: 'danger', proximo: 'warn', ninguno: null }[f.riesgo];
            if (!t) return <span className="txt-faint">en fecha</span>;
            return <Etiqueta tono={t} valor={f.riesgo === 'vencido' ? 'fuera de fecha' : `quedan ${f.diasACaducar} días`} />;
          },
        },
        { clave: 'estado_lote', label: 'Estado', tipo: 'estado' },
        { clave: 'valor_recuperado_usd', label: 'Valor USD', tipo: 'usd' },
      ];
    }

    return [
      { clave: 'id_entrega', label: 'Entrega', tipo: 'id', render: (f) => <IdTrazable valor={f.id_entrega} /> },
      { clave: 'numero_comprobante', label: 'Comprobante', tipo: 'id', render: (f) => <IdTrazable valor={f.numero_comprobante} /> },
      { clave: 'fecha_entrega', label: 'Fecha', tipo: 'fecha' },
      {
        clave: 'id_organizacion', label: 'Organización', tipo: 'texto',
        render: (f) => (
          <Link to={`/organizaciones/${f.id_organizacion}`}>
            {store.por.organizacion.get(f.id_organizacion)?.nombre_organizacion ?? f.id_organizacion}
          </Link>
        ),
      },
      { clave: 'canton', label: 'Cantón', tipo: 'texto' },
      { clave: 'ruta', label: 'Ruta', tipo: 'texto' },
      { clave: 'nLineas', label: 'Líneas', tipo: 'entero' },
      { clave: 'kg_entregados', label: 'Kg', tipo: 'kg' },
      { clave: 'raciones_estimadas', label: 'Raciones', tipo: 'entero' },
      { clave: 'personas_alcanzadas_estimadas', label: 'Personas', tipo: 'entero' },
      { clave: 'valor_entregado_usd', label: 'Valor USD', tipo: 'usd' },
      { clave: 'estado_entrega', label: 'Estado', tipo: 'estado' },
    ];
  }, [tabla, store]);

  // Los campos derivados se aplanan sobre la fila para que la tabla pueda
  // ordenarlos y exportarlos como cualquier otra columna.
  const datos = useMemo(() => filas.map((f) => {
    const d = f._d ?? {};
    const plano = { ...f, ...(tabla === 'Donaciones'
      ? { nLotes: d.nLotes, kgRecibidos: d.kgRecibidos, kgAceptados: d.kgAceptados, valorRecuperado: d.valorRecuperado, desvio: d.desvioDeclarado }
      : tabla === 'Lotes'
        ? { merma: d.merma, diasBodega: d.diasBodega, riesgo: d.riesgo, diasACaducar: d.diasACaducar }
        : { nLineas: d.nLineas }) };
    Object.defineProperty(plano, '_origen', { value: f._origen, enumerable: false });
    return plano;
  }), [filas, tabla]);

  const filtros = useMemo(
    () => cfg.filtros.map((campo) => ({
      campo,
      label: campo.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()),
      opciones: valoresDe(filas, campo),
    })),
    [cfg.filtros, filas],
  );

  const resumen = useMemo(() => {
    if (tabla === 'Lotes') {
      const g = store.global;
      return [
        { label: 'Lotes', valor: filas.length, tipo: 'entero' },
        { label: 'Kg aceptados', valor: g.kgAceptados, tipo: 'kg', unidad: 'kg' },
        { label: 'Merma', valor: g.merma, tipo: 'pct' },
        { label: 'Saldo en bodega', valor: g.kgSaldo, tipo: 'kg', unidad: 'kg', nota: `${num(g.lotesSaldoVencido)} lotes fuera de fecha` },
      ];
    }
    if (tabla === 'Donaciones') {
      const g = store.global;
      return [
        { label: 'Donaciones', valor: filas.length, tipo: 'entero' },
        { label: 'Benefactores', valor: g.benefactores, tipo: 'entero' },
        { label: 'Kg recibidos', valor: g.kgRecibidos, tipo: 'kg', unidad: 'kg' },
        { label: 'Valor recuperado', valor: g.valorRecuperado, tipo: 'usd' },
      ];
    }
    const g = store.global;
    return [
      { label: 'Entregas', valor: filas.length, tipo: 'entero' },
      { label: 'Kg entregados', valor: g.kgEntregados, tipo: 'kg', unidad: 'kg' },
      { label: 'Raciones', valor: g.raciones, tipo: 'entero' },
      { label: 'Organizaciones', valor: g.organizaciones, tipo: 'entero' },
    ];
  }, [tabla, filas, store]);

  return (
    <>
      <Cabecera titulo={meta.etiqueta} sub={cfg.sub} />

      <div className="pila-16">
        <div className="grid-kpi">
          {resumen.map((k) => <Kpi key={k.label} {...k} />)}
        </div>

        <Tabla
          columnas={columnas}
          filas={datos}
          filtros={filtros}
          buscarEn={cfg.buscar}
          totalizar={cfg.totalizar}
          ordenInicial={cfg.orden}
          nombreExport={tabla.toLowerCase()}
          onProcedencia={(f) => proc.abrir(
            `${meta.singular} ${f[meta.pk]}`,
            [store.por[meta.pk.replace('id_', '')]?.get(f[meta.pk]) ?? f],
            { tabla },
          )}
          denso
          porPaginaInicial={tabla === 'Lotes' || tabla === 'Entregas' ? 50 : 25}
        />

        <p className="txt-xs txt-faint">
          {num(filas.length)} registros. El icono del ojo en cada fila abre la fila exacta del archivo de
          origen; la exportación a CSV respeta los filtros que estén activos.
          {tabla === 'Lotes' ? ` Saldo total sin distribuir: ${kg(store.global.kgSaldo)} kg.` : ''}
        </p>
      </div>

      <CajonProcedencia {...proc.props} />
    </>
  );
}
