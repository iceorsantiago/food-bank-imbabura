import { useMemo } from 'react';
import { Cabecera, Tarjeta, Valor } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { Tabla } from '../components/Tabla.jsx';
import { Barras, colorSlot } from '../components/Graficos.jsx';
import { CajonProcedencia } from '../components/CajonProcedencia.jsx';
import { useProcedencia } from '../hooks/useProcedencia.js';
import { useStore } from '../state/DatosProvider.jsx';
import { agregar, valoresDe, top, MEDIDAS_LOTE } from '../lib/metrics/aggregate.js';
import { recorta, num } from '../lib/format.js';

/**
 * Catálogo de productos.
 *
 * Normaliza qué se recupera y a qué valor referencial. La columna de merma por
 * producto es la más accionable de la pantalla: señala qué alimentos se están
 * perdiendo y permite discutir con el donante cómo entregarlos mejor.
 */
export function ProductosPage() {
  const store = useStore();
  const proc = useProcedencia();

  const { filas, porCategoria, topMerma } = useMemo(() => {
    const planas = store.tablas.Productos.map((p) => {
      const d = p._d;
      const plano = {
        id_producto: p.id_producto,
        producto: p.producto,
        categoria: p.categoria,
        tipo_almacenamiento: p.tipo_almacenamiento,
        vida_util_referencial_dias: p.vida_util_referencial_dias,
        valor_referencial_usd_kg: p.valor_referencial_usd_kg,
        condicion_almacenamiento: p.condicion_almacenamiento,
        estado: p.estado,
        nLotes: d.nLotes,
        kgRecibidos: d.kgRecibidos,
        kgAceptados: d.kgAceptados,
        kgDescartados: d.kgDescartados,
        merma: d.merma,
        kgDistribuidos: d.kgDistribuidos,
        kgSaldo: d.kgSaldo,
        raciones: d.raciones,
        valorRecuperado: d.valorRecuperado,
        donantes: d.donantes,
      };
      Object.defineProperty(plano, '_origen', { value: p._origen, enumerable: false });
      return plano;
    });

    const cats = agregar(store.tablas.Lotes, { clave: (l) => l.categoria, sumas: MEDIDAS_LOTE })
      .map((c) => ({ ...c, etiqueta: recorta(c.clave, 14) }))
      .sort((a, b) => b.kgAceptados - a.kgAceptados);

    // Solo productos con volumen suficiente: una merma del 100% sobre 2 kg no
    // es una señal operativa, es ruido.
    const conVolumen = planas.filter((p) => p.kgRecibidos >= 200 && p.merma !== null);
    return {
      filas: planas,
      porCategoria: cats,
      topMerma: top(conVolumen.map((p) => ({ ...p, etiqueta: recorta(p.producto, 14) })), 'merma', 8),
    };
  }, [store]);

  const conMerma = filas.filter((f) => (f.merma ?? 0) > 0.08).length;

  return (
    <>
      <Cabecera
        titulo="Catálogo de productos"
        sub="Los alimentos normalizados, su conservación y su valor referencial. La merma por producto señala dónde se está perdiendo comida."
      />

      <div className="pila-16">
        <div className="grid-kpi">
          <Kpi label="Productos" valor={filas.length} tipo="entero"
            nota={`en ${new Set(filas.map((f) => f.categoria)).size} categorías`} />
          <Kpi label="Categorías" valor={porCategoria.length} tipo="entero" />
          <Kpi label="Merma global" valor={store.global.merma} tipo="pct"
            nota={`${num(conMerma)} productos por encima del 8 %`}
            tono={store.global.merma > 0.08 ? 'warn' : undefined} />
          <Kpi label="Valor recuperado" valor={store.global.valorRecuperado} tipo="usd" />
        </div>

        <div className="grid-2">
          <Tarjeta titulo="Volumen por categoría" sub="Kilogramos aceptados tras el control de calidad.">
            <Barras datos={porCategoria} medida="kgAceptados" alto={215} tipo="kg" />
          </Tarjeta>

          <Tarjeta
            titulo="Productos con más merma"
            sub="Solo se comparan productos con al menos 200 kg recibidos: sobre volúmenes menores el porcentaje engaña."
          >
            {topMerma.length ? (
              <Barras datos={topMerma} medida="merma" alto={215} tipo="pct" color={colorSlot(2)} />
            ) : (
              <p className="txt-sm txt-faint">Ningún producto alcanza el volumen mínimo para comparar merma.</p>
            )}
          </Tarjeta>
        </div>

        <Tabla
          columnas={[
            { clave: 'id_producto', label: 'Código', tipo: 'id' },
            { clave: 'producto', label: 'Producto', tipo: 'texto' },
            { clave: 'categoria', label: 'Categoría', tipo: 'texto' },
            { clave: 'tipo_almacenamiento', label: 'Conservación', tipo: 'texto' },
            { clave: 'vida_util_referencial_dias', label: 'Vida útil', tipo: 'entero', sufijo: 'd' },
            { clave: 'valor_referencial_usd_kg', label: 'USD/kg', tipo: 'usd' },
            { clave: 'nLotes', label: 'Lotes', tipo: 'entero' },
            { clave: 'kgRecibidos', label: 'Recibidos', tipo: 'kg' },
            { clave: 'kgDescartados', label: 'Descartados', tipo: 'kg' },
            {
              clave: 'merma', label: 'Merma', tipo: 'pct',
              render: (f) => (
                <span style={{ color: (f.merma ?? 0) > 0.08 ? 'var(--warn)' : undefined }}>
                  <Valor v={f.merma} tipo="pct" />
                </span>
              ),
            },
            { clave: 'kgDistribuidos', label: 'Distribuidos', tipo: 'kg' },
            { clave: 'kgSaldo', label: 'Saldo', tipo: 'kg' },
            { clave: 'raciones', label: 'Raciones', tipo: 'entero' },
            { clave: 'donantes', label: 'Benefactores', tipo: 'entero' },
            { clave: 'valorRecuperado', label: 'Valor USD', tipo: 'usd' },
          ]}
          filas={filas}
          filtros={[
            { campo: 'categoria', label: 'Categoría', opciones: valoresDe(filas, 'categoria') },
            { campo: 'tipo_almacenamiento', label: 'Conservación', opciones: valoresDe(filas, 'tipo_almacenamiento') },
          ]}
          buscarEn={['id_producto', 'producto', 'categoria', 'condicion_almacenamiento']}
          totalizar={['nLotes', 'kgRecibidos', 'kgDescartados', 'kgDistribuidos', 'kgSaldo', 'raciones', 'valorRecuperado']}
          ordenInicial={{ clave: 'kgRecibidos', dir: 'desc' }}
          nombreExport="productos"
          onProcedencia={(f) => proc.abrir(`Producto ${f.id_producto}`, [store.por.producto.get(f.id_producto)], { tabla: 'Productos' })}
        />
      </div>

      <CajonProcedencia {...proc.props} />
    </>
  );
}
