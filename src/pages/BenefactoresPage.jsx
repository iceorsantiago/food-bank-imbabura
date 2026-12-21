import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Cabecera } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { Tabla } from '../components/Tabla.jsx';
import { useStore } from '../state/DatosProvider.jsx';
import { valoresDe } from '../lib/metrics/aggregate.js';
import { num } from '../lib/format.js';

/**
 * Benefactores y aliados.
 *
 * El listado está ordenado por kilos trazados hasta una organización, no por
 * kilos donados: lo que la Fundación puede acreditar ante un aliado es lo que
 * efectivamente llegó a destino, no lo que entró por la puerta.
 */
export function BenefactoresPage() {
  const store = useStore();
  const navigate = useNavigate();

  const filas = useMemo(() => store.tablas.Donantes.map((d) => {
    const t = d._d;
    const plano = {
      id_donante: d.id_donante,
      nombre_organizacion: d.nombre_organizacion,
      tipo_actor: d.tipo_actor,
      sector: d.sector,
      canton: d.canton,
      periodicidad_informe: d.periodicidad_informe,
      formato_preferido: d.formato_preferido,
      estado_relacion: d.estado_relacion,
      fecha_alta: d.fecha_alta,
      donaciones: t.donaciones,
      lotes: t.lotes,
      kgRecibidos: t.kgRecibidos,
      kgAceptados: t.kgAceptados,
      merma: t.merma,
      kgEntregados: t.kgEntregados,
      valorRecuperado: t.valorRecuperado,
      raciones: t.raciones,
      organizaciones: t.organizaciones,
      incidencias: t.incidencias,
    };
    Object.defineProperty(plano, '_origen', { value: d._origen, enumerable: false });
    return plano;
  }), [store]);

  const activos = filas.filter((f) => f.estado_relacion === 'Activo').length;
  const sinActividad = filas.filter((f) => f.kgEntregados <= 0).length;

  const columnas = [
    {
      clave: 'nombre_organizacion', label: 'Benefactor', tipo: 'texto',
      render: (f) => (
        <span className="pila-4">
          <Link to={`/benefactores/${f.id_donante}`} style={{ fontWeight: 700 }}>{f.nombre_organizacion}</Link>
          <span className="txt-xs txt-faint mono">{f.id_donante}</span>
        </span>
      ),
    },
    { clave: 'sector', label: 'Sector', tipo: 'texto' },
    { clave: 'canton', label: 'Cantón', tipo: 'texto' },
    { clave: 'donaciones', label: 'Recuperaciones', tipo: 'entero' },
    { clave: 'kgRecibidos', label: 'Kg recibidos', tipo: 'kg' },
    { clave: 'merma', label: 'Merma', tipo: 'pct' },
    { clave: 'kgEntregados', label: 'Kg a destino', tipo: 'kg', ayuda: 'Kilogramos trazados hasta una organización receptora' },
    { clave: 'raciones', label: 'Raciones', tipo: 'entero' },
    { clave: 'organizaciones', label: 'Organizaciones', tipo: 'entero' },
    { clave: 'valorRecuperado', label: 'Valor USD', tipo: 'usd' },
    {
      clave: 'periodicidad_informe', label: 'Informe', tipo: 'texto',
      ayuda: 'Periodicidad y formato acordados con este benefactor',
      render: (f) => (
        <span className="pila-4">
          <span>{f.periodicidad_informe}</span>
          <span className="txt-xs txt-faint">{f.formato_preferido}</span>
        </span>
      ),
    },
    { clave: 'estado_relacion', label: 'Relación', tipo: 'estado' },
  ];

  return (
    <>
      <Cabecera
        titulo="Benefactores y aliados"
        sub="Quiénes aportan alimento a la red y qué se les puede acreditar. El informe de cada uno se genera con la periodicidad y el formato que se acordaron con él."
      >
        <Link className="btn btn-primario" to="/reportes">Generar informes</Link>
      </Cabecera>

      <div className="pila-16">
        <div className="grid-kpi">
          <Kpi label="Benefactores" valor={filas.length} tipo="entero" nota={`${activos} con relación activa`} />
          <Kpi label="Kg recuperados" valor={store.global.kgRecibidos} tipo="kg" unidad="kg" />
          <Kpi label="Valor recuperado" valor={store.global.valorRecuperado} tipo="usd" />
          <Kpi
            label="Sin actividad en el período"
            valor={sinActividad}
            tipo="entero"
            tono={sinActividad > 0 ? 'warn' : undefined}
            nota="no tienen entregas trazadas a destino"
          />
        </div>

        <Tabla
          columnas={columnas}
          filas={filas}
          filtros={[
            { campo: 'sector', label: 'Sector', opciones: valoresDe(filas, 'sector') },
            { campo: 'canton', label: 'Cantón', opciones: valoresDe(filas, 'canton') },
            { campo: 'periodicidad_informe', label: 'Periodicidad', opciones: valoresDe(filas, 'periodicidad_informe') },
            { campo: 'estado_relacion', label: 'Relación', opciones: valoresDe(filas, 'estado_relacion') },
          ]}
          buscarEn={['id_donante', 'nombre_organizacion', 'sector', 'canton', 'tipo_actor']}
          totalizar={['donaciones', 'kgRecibidos', 'kgEntregados', 'raciones', 'valorRecuperado']}
          ordenInicial={{ clave: 'kgEntregados', dir: 'desc' }}
          nombreExport="benefactores"
          onFila={(f) => navigate(`/benefactores/${f.id_donante}`)}
        />

        <p className="txt-xs txt-faint">
          {num(filas.length)} benefactores. La columna «Kg a destino» es la que se puede acreditar ante un
          aliado: kilogramos que salieron de sus donaciones y llegaron a una organización con comprobante.
        </p>
      </div>
    </>
  );
}
