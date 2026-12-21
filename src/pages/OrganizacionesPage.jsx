import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Cabecera } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { Tabla } from '../components/Tabla.jsx';
import { useStore } from '../state/DatosProvider.jsx';
import { valoresDe } from '../lib/metrics/aggregate.js';
import { num } from '../lib/format.js';

/**
 * Organizaciones receptoras.
 *
 * El otro extremo de la cadena: comedores, casas de acogida, centros
 * comunitarios y fundaciones que convierten los kilos en comida servida.
 */
export function OrganizacionesPage() {
  const store = useStore();
  const navigate = useNavigate();

  const filas = useMemo(() => store.tablas.Organizaciones.map((o) => {
    const t = o._d;
    const plano = {
      id_organizacion: o.id_organizacion,
      nombre_organizacion: o.nombre_organizacion,
      tipo_organizacion: o.tipo_organizacion,
      canton: o.canton,
      poblacion_prioritaria: o.poblacion_prioritaria,
      beneficiarios_estimados: o.beneficiarios_estimados,
      prioridad: o.prioridad,
      estado: o.estado,
      entregas: t.entregas,
      kgEntregados: t.kgEntregados,
      raciones: t.raciones,
      cobertura: t.cobertura,
      donantes: t.donantes,
      valorEntregado: t.valorEntregado,
    };
    Object.defineProperty(plano, '_origen', { value: o._origen, enumerable: false });
    return plano;
  }), [store]);

  const beneficiarios = filas.reduce((s, f) => s + (f.beneficiarios_estimados ?? 0), 0);

  const columnas = [
    {
      clave: 'nombre_organizacion', label: 'Organización', tipo: 'texto',
      render: (f) => (
        <span className="pila-4">
          <Link to={`/organizaciones/${f.id_organizacion}`} style={{ fontWeight: 700 }}>{f.nombre_organizacion}</Link>
          <span className="txt-xs txt-faint mono">{f.id_organizacion}</span>
        </span>
      ),
    },
    { clave: 'tipo_organizacion', label: 'Tipo', tipo: 'texto' },
    { clave: 'canton', label: 'Cantón', tipo: 'texto' },
    { clave: 'poblacion_prioritaria', label: 'Población atendida', tipo: 'texto' },
    { clave: 'beneficiarios_estimados', label: 'Personas', tipo: 'entero' },
    { clave: 'entregas', label: 'Entregas', tipo: 'entero' },
    { clave: 'kgEntregados', label: 'Kg recibidos', tipo: 'kg' },
    { clave: 'raciones', label: 'Raciones', tipo: 'entero' },
    {
      clave: 'cobertura', label: 'Raciones/persona', tipo: 'decimal',
      ayuda: 'Raciones recibidas dividido por la población de referencia de la organización',
    },
    { clave: 'donantes', label: 'Benefactores de origen', tipo: 'entero' },
    { clave: 'prioridad', label: 'Prioridad', tipo: 'estado' },
    { clave: 'estado', label: 'Estado', tipo: 'estado' },
  ];

  return (
    <>
      <Cabecera
        titulo="Organizaciones receptoras"
        sub="Dónde termina la cadena. Cada una puede recibir su propia constancia de entregas como respaldo ante su gobernanza."
      >
        <Link className="btn btn-primario" to="/reportes">Generar constancias</Link>
      </Cabecera>

      <div className="pila-16">
        <div className="grid-kpi">
          <Kpi label="Organizaciones" valor={filas.length} tipo="entero" nota={`en ${new Set(filas.map((f) => f.canton)).size} cantones`} />
          <Kpi label="Kg entregados" valor={store.global.kgEntregados} tipo="kg" unidad="kg" />
          <Kpi label="Raciones" valor={store.global.raciones} tipo="entero" />
          <Kpi
            label="Población de referencia"
            valor={beneficiarios}
            tipo="entero"
            nota="suma de la cobertura declarada por cada organización"
          />
        </div>

        <Tabla
          columnas={columnas}
          filas={filas}
          filtros={[
            { campo: 'tipo_organizacion', label: 'Tipo', opciones: valoresDe(filas, 'tipo_organizacion') },
            { campo: 'canton', label: 'Cantón', opciones: valoresDe(filas, 'canton') },
            { campo: 'poblacion_prioritaria', label: 'Población', opciones: valoresDe(filas, 'poblacion_prioritaria') },
            { campo: 'prioridad', label: 'Prioridad', opciones: valoresDe(filas, 'prioridad') },
          ]}
          buscarEn={['id_organizacion', 'nombre_organizacion', 'tipo_organizacion', 'canton', 'poblacion_prioritaria']}
          totalizar={['beneficiarios_estimados', 'entregas', 'kgEntregados', 'raciones', 'valorEntregado']}
          ordenInicial={{ clave: 'kgEntregados', dir: 'desc' }}
          nombreExport="organizaciones"
          onFila={(f) => navigate(`/organizaciones/${f.id_organizacion}`)}
        />

        <p className="txt-xs txt-faint">
          {num(filas.length)} organizaciones. «Raciones por persona» compara lo recibido con la población que
          cada organización declara atender: es una razón de cobertura, no una medición de consumo.
        </p>
      </div>
    </>
  );
}
