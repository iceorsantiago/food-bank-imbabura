import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { Espiga } from '../components/Logo.jsx';
import { Tarjeta, Vacio, Medidor, Aviso, Narrativa } from '../components/ui.jsx';
import { Kpi } from '../components/Kpi.jsx';
import { SerieTemporal, colorSlot } from '../components/Graficos.jsx';
import { PantallaCarga } from '../components/PantallaCarga.jsx';
import { LimiteError } from '../components/LimiteError.jsx';
import { useDatos } from '../state/DatosProvider.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { useTema } from '../hooks/useTema.js';
import { generarReporte, periodoCompleto } from '../lib/report/generate.js';
import { descargarInformeXlsx } from '../lib/export/toXlsx.js';
import { repartoPorOrganizacion, repartoPorProducto } from '../lib/trace/chain.js';
import { serieMensual, MEDIDAS_DETALLE } from '../lib/metrics/aggregate.js';
import { etiquetaMes, num } from '../lib/format.js';

/**
 * Aviso a pantalla completa, fuera del shell.
 *
 * Lleva su propio <h1>: estas pantallas sustituyen a una página entera, y una
 * página sin encabezado deja sin referencia a quien navega con lector.
 */
function PaginaAviso({ titulo, icono, texto, accion }) {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <Tarjeta>
        <div className="pila-12" style={{ textAlign: 'center' }}>
          <h1 className="card-title">{titulo}</h1>
          <Vacio icono={icono} texto={texto} accion={accion} />
        </div>
      </Tarjeta>
    </div>
  );
}

/**
 * Portal del benefactor.
 *
 * Lo que abre quien donó. Sin navegación interna, sin cifras de otros actores y
 * sin datos operativos de la Fundación: solo su aporte, su recorrido y su
 * impacto, con el mismo motor de alcance que gobierna el resto del sistema.
 *
 * Deliberadamente fuera del shell de la aplicación: quien entra aquí no es
 * personal de la Fundación y no debería ver su operación.
 *
 * Exige sesión. Antes bastaba con acertar el identificador del donante en la
 * dirección, que es adivinable; ahora hay que ser ese donante —o la Fundación,
 * que lo usa para enseñar al benefactor lo que va a ver—.
 */
export function PortalPage() {
  const { idDonante } = useParams();
  const { store, estado } = useDatos();
  const { autenticado, usuario, sujetoId } = useSesion();
  const { pathname } = useLocation();
  const { tema, alternar } = useTema();
  const [reporte, setReporte] = useState(null);
  const [descargando, setDescargando] = useState(false);

  const donante = store?.por.donante.get(idDonante) ?? null;

  const datos = useMemo(() => {
    if (!store || !donante) return null;
    const detalles = store.idx.detallesPorDonante.get(idDonante) ?? [];
    const serie = serieMensual(detalles, 'fecha_entrega', MEDIDAS_DETALLE, store.meses)
      .map((p) => ({ clave: p.clave, etiqueta: etiquetaMes(p.clave), kgEntregados: p.kgEntregados }));
    return {
      detalles,
      serie,
      reparto: repartoPorOrganizacion(store, detalles),
      productos: repartoPorProducto(store, detalles),
    };
  }, [store, donante, idDonante]);

  useEffect(() => {
    if (!store || !donante) return;
    const rango = periodoCompleto(store);
    generarReporte(store, { plantilla: 'benefactor', id: idDonante, ...rango })
      .then(setReporte)
      .catch(() => setReporte(null));
  }, [store, donante, idDonante]);

  if (!autenticado) return <Navigate to="/acceso" replace state={{ desde: pathname }} />;

  const esSuyo = usuario?.rol === 'fundacion' || sujetoId === idDonante;
  if (!esSuyo) {
    return (
      <PaginaAviso
        titulo="Fuera de tu alcance"
        icono="alcance"
        texto="Este portal es el de otro benefactor. Solo puedes abrir el tuyo."
        accion={<Link className="btn btn-primario" to="/">Ir a tu inicio</Link>}
      />
    );
  }

  if (estado !== 'listo' || !store) return <PantallaCarga />;

  if (!donante) {
    return (
      <PaginaAviso
        titulo="Enlace no válido"
        icono="alerta"
        texto="Este portal no corresponde a ningún benefactor registrado."
        accion={<Link className="btn btn-primario" to="/">Ir al inicio</Link>}
      />
    );
  }

  const t = donante._d;
  const maxOrg = datos.reparto[0]?.kg ?? 0;
  const maxProd = datos.productos[0]?.kg ?? 0;

  return (
    <LimiteError>
      <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
        {/* Cabecera propia: este portal no comparte el shell de la operación */}
        <header
          style={{
            borderBottom: '1px solid var(--border)',
            background: 'var(--bg2)',
            padding: '14px 24px',
          }}
        >
          <div className="entre" style={{ maxWidth: 1080, margin: '0 auto', flexWrap: 'wrap', gap: 12 }}>
            <div className="fila-12">
              <span className="sidebar-mark"><Espiga tam={21} /></span>
              <div>
                <p style={{ fontSize: '0.92rem', fontWeight: 800, letterSpacing: '-0.02em' }}>
                  Fundación Banco de Alimentos Imbabura
                </p>
                <p className="txt-xs txt-faint">Portal de impacto para benefactores y aliados</p>
              </div>
            </div>
            <div className="fila">
              <button
                type="button"
                className="icon-btn"
                onClick={alternar}
                aria-label={tema === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              >
                <Icono nombre={tema === 'dark' ? 'sol' : 'luna'} />
              </button>
              <button
                type="button"
                className="btn btn-primario"
                disabled={!reporte || descargando}
                onClick={async () => {
                  setDescargando(true);
                  try { await descargarInformeXlsx(reporte); } finally { setDescargando(false); }
                }}
              >
                {descargando ? <span className="spinner" /> : <Icono nombre="excel" />}
                Descargar mi informe
              </button>
            </div>
          </div>
        </header>

        <main style={{ maxWidth: 1080, margin: '0 auto', padding: '32px 24px 72px' }}>
          <div className="pila-24">
            <div>
              <p className="eyebrow">Informe de impacto</p>
              <h1 style={{ fontSize: '1.85rem', marginTop: 5 }}>{donante.nombre_organizacion}</h1>
              <p className="page-sub">
                {donante.sector} · {donante.canton} · Relación {donante.estado_relacion?.toLowerCase()} desde{' '}
                {donante.fecha_alta ? donante.fecha_alta.getFullYear() : '—'}
              </p>
            </div>

            {t.kgEntregados <= 0 ? (
              <Aviso tono="info" titulo="Todavía sin entregas registradas">
                Sus donaciones están en inventario o en proceso de distribución. En cuanto salgan hacia una
                organización receptora aparecerán aquí con su comprobante.
              </Aviso>
            ) : null}

            {reporte ? (
              <Tarjeta>
                <div className="pila-8">
                  {reporte.narrativa.map((p, i) => <Narrativa key={i} texto={p} />)}
                </div>
              </Tarjeta>
            ) : null}

            <div className="grid-kpi">
              <Kpi label="Alimento que aportó" valor={t.kgRecibidos} tipo="kg" unidad="kg"
                nota={`${num(t.donaciones)} recuperaciones`} />
              <Kpi label="Llegó a la comunidad" valor={t.kgEntregados} tipo="kg" unidad="kg"
                nota={`${num(t.organizaciones)} organizaciones receptoras`} />
              <Kpi label="Raciones estimadas" valor={t.raciones} tipo="entero"
                nota={`a ${String(store.kgPorRacion).replace('.', ',')} kg por ración`} />
              <Kpi label="Valor del alimento rescatado" valor={t.valorRecuperado} tipo="usd"
                nota="valor referencial de mercado" />
            </div>

            {datos.serie.some((p) => p.kgEntregados > 0) ? (
              <Tarjeta titulo="Su aporte, mes a mes" sub="Kilogramos entregados a organizaciones receptoras.">
                <SerieTemporal
                  datos={datos.serie}
                  series={[{ clave: 'kgEntregados', label: 'Kg entregados', color: colorSlot(0) }]}
                  alto={230}
                  tipo="kg"
                />
              </Tarjeta>
            ) : null}

            {datos.reparto.length ? (
              <div className="grid-2">
                <Tarjeta
                  titulo="A dónde llegó su alimento"
                  sub="Cada organización, con lo que recibió de sus donaciones."
                >
                  <div className="pila-8">
                    {datos.reparto.map((r) => (
                      <Medidor key={r.id} nombre={r.nombre} valor={r.kg} maximo={maxOrg} />
                    ))}
                  </div>
                </Tarjeta>

                <Tarjeta titulo="Qué donó" sub="Kilogramos por alimento.">
                  <div className="pila-8">
                    {datos.productos.slice(0, 9).map((p) => (
                      <Medidor key={p.id} nombre={p.nombre} valor={p.kg} maximo={maxProd} />
                    ))}
                  </div>
                </Tarjeta>
              </div>
            ) : null}

            <Tarjeta titulo="Cómo se calculan estas cifras">
              <div className="pila-12">
                <p className="txt-sm txt-dim" style={{ maxWidth: '76ch' }}>
                  Cada kilogramo de esta página está respaldado por una línea de entrega que enlaza el acta de
                  recepción de su donación con el comprobante firmado por la organización que lo recibió. En
                  total, <strong>{num(datos.detalles.length)} líneas</strong> de trazabilidad.
                </p>
                <p className="txt-sm txt-dim" style={{ maxWidth: '76ch' }}>
                  Las raciones se estiman dividiendo los kilogramos entre{' '}
                  {String(store.kgPorRacion).replace('.', ',')} kg, el supuesto que la Fundación declara en su
                  base. El valor en dólares es un precio de mercado de referencia del alimento rescatado, no
                  un importe pagado.
                </p>
                {reporte ? (
                  <div className="sello">
                    <div>
                      <p className="sello-label">Folio</p>
                      <p className="sello-valor">{reporte.folio}</p>
                    </div>
                    <div>
                      <p className="sello-label">Huella</p>
                      <p className="sello-valor">{reporte.huella}</p>
                    </div>
                    <div>
                      <p className="sello-label">Líneas de respaldo</p>
                      <p className="sello-valor">{num(datos.detalles.length)}</p>
                    </div>
                  </div>
                ) : null}
              </div>
            </Tarjeta>

            <Aviso tono="warn" titulo="Datos simulados">
              Esta demostración utiliza un conjunto ficticio y anonimizado. Ningún nombre, comprobante,
              peso o valor corresponde a personas u organizaciones reales.
            </Aviso>

            <footer className="txt-xs txt-faint" style={{ textAlign: 'center', paddingTop: 12 }}>
              Generado por Kernel Nutritivo · Red Bytes · Hackathon de Innovación Aplicada, Yachay Tech
              <br />
              <Link to="/" className="txt-xs">Volver al sistema interno</Link>
            </footer>
          </div>
        </main>
      </div>
    </LimiteError>
  );
}
