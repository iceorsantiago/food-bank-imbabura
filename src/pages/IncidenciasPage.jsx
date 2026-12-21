import { useMemo } from 'react';
import { Cabecera, Tarjeta, IdTrazable, Aviso } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { Tabla } from '../components/Tabla.jsx';
import { Barras, colorSlot } from '../components/Graficos.jsx';
import { CajonProcedencia } from '../components/CajonProcedencia.jsx';
import { useProcedencia } from '../hooks/useProcedencia.js';
import { useStore } from '../state/DatosProvider.jsx';
import { agregar, valoresDe } from '../lib/metrics/aggregate.js';
import { diasEntre, num } from '../lib/format.js';

/**
 * Incidencias.
 *
 * Desviaciones de calidad, temperatura o peso. No rompen la trazabilidad: la
 * documentan. Una incidencia registrada y cerrada es una prueba de control, no
 * un fallo que ocultar, y por eso aparece también en el informe al benefactor.
 */
export function IncidenciasPage() {
  const store = useStore();
  const proc = useProcedencia();
  const filas = store.tablas.Incidencias;

  const { datos, porTipo, abiertas, diasMedios } = useMemo(() => {
    const planas = filas.map((i) => {
      const cerrada = i.estado_incidencia === 'Cerrada';
      const dias = cerrada ? diasEntre(i.fecha_incidencia, i.fecha_cierre) : diasEntre(i.fecha_incidencia, new Date());
      const plano = { ...i, dias_resolucion: dias };
      Object.defineProperty(plano, '_origen', { value: i._origen, enumerable: false });
      return plano;
    });

    const cerradas = planas.filter((i) => i.estado_incidencia === 'Cerrada' && typeof i.dias_resolucion === 'number');
    return {
      datos: planas,
      porTipo: agregar(planas, { clave: (i) => i.tipo_incidencia, sumas: {} })
        .map((g) => ({ ...g, etiqueta: g.clave, total: g.n }))
        .sort((a, b) => b.n - a.n),
      abiertas: planas.filter((i) => i.estado_incidencia === 'En seguimiento'),
      diasMedios: cerradas.length
        ? cerradas.reduce((s, i) => s + i.dias_resolucion, 0) / cerradas.length
        : null,
    };
  }, [filas]);

  const altas = datos.filter((i) => i.severidad === 'Alta').length;

  return (
    <>
      <Cabecera
        titulo="Incidencias"
        sub="Desviaciones registradas sobre lotes, donaciones y entregas, con la acción aplicada y su cierre."
      />

      <div className="pila-16">
        <div className="grid-kpi">
          <Kpi label="Incidencias" valor={datos.length} tipo="entero" nota={`sobre ${num(store.tablas.Lotes.length)} lotes`} />
          <Kpi label="En seguimiento" valor={abiertas.length} tipo="entero"
            tono={abiertas.length ? 'warn' : undefined} nota="pendientes de cierre" />
          <Kpi label="Severidad alta" valor={altas} tipo="entero"
            tono={altas ? 'danger' : undefined} nota="requieren respuesta prioritaria" />
          <Kpi label="Días medios de cierre" valor={diasMedios} tipo="decimal"
            nota="sobre las incidencias ya cerradas" />
        </div>

        {abiertas.length ? (
          <Aviso tono="warn" titulo={`${abiertas.length} incidencias sin cerrar`}>
            Aparecen en cualquier informe que incluya sus lotes, con su estado real. Declararlas es lo que
            hace creíble el resto de las cifras.
          </Aviso>
        ) : (
          <Aviso tono="ok" titulo="Todas las incidencias están cerradas">
            Cada desviación registrada tiene una acción aplicada y una fecha de cierre.
          </Aviso>
        )}

        {porTipo.length > 1 ? (
          <Tarjeta titulo="Tipos de incidencia" sub="Cuántas veces se registró cada clasificación.">
            <Barras datos={porTipo} medida="total" alto={200} tipo="entero" color={colorSlot(2)} />
          </Tarjeta>
        ) : null}

        <Tabla
          columnas={[
            { clave: 'id_incidencia', label: 'Incidencia', tipo: 'id' },
            { clave: 'fecha_incidencia', label: 'Fecha', tipo: 'fecha' },
            { clave: 'tipo_entidad', label: 'Entidad', tipo: 'texto' },
            {
              clave: 'id_entidad', label: 'Identificador', tipo: 'id',
              render: (f) => <IdTrazable valor={f.id_entidad} />,
            },
            { clave: 'tipo_incidencia', label: 'Tipo', tipo: 'texto' },
            { clave: 'severidad', label: 'Severidad', tipo: 'estado' },
            { clave: 'accion_aplicada', label: 'Acción aplicada', tipo: 'texto' },
            { clave: 'estado_incidencia', label: 'Estado', tipo: 'estado' },
            { clave: 'fecha_cierre', label: 'Cierre', tipo: 'fecha' },
            { clave: 'dias_resolucion', label: 'Días', tipo: 'entero', ayuda: 'Días hasta el cierre, o días abiertos si sigue en seguimiento' },
            { clave: 'observaciones', label: 'Observaciones', tipo: 'texto' },
          ]}
          filas={datos}
          filtros={[
            { campo: 'tipo_incidencia', label: 'Tipo', opciones: valoresDe(datos, 'tipo_incidencia') },
            { campo: 'severidad', label: 'Severidad', opciones: valoresDe(datos, 'severidad') },
            { campo: 'estado_incidencia', label: 'Estado', opciones: valoresDe(datos, 'estado_incidencia') },
            { campo: 'accion_aplicada', label: 'Acción', opciones: valoresDe(datos, 'accion_aplicada') },
          ]}
          buscarEn={['id_incidencia', 'id_entidad', 'tipo_incidencia', 'accion_aplicada', 'observaciones']}
          ordenInicial={{ clave: 'fecha_incidencia', dir: 'desc' }}
          nombreExport="incidencias"
          onProcedencia={(f) => proc.abrir(`Incidencia ${f.id_incidencia}`, [store.por.incidencia.get(f.id_incidencia)], { tabla: 'Incidencias' })}
        />
      </div>

      <CajonProcedencia {...proc.props} />
    </>
  );
}
