import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { Espiga } from '../components/Logo.jsx';
import { Cabecera, Tarjeta, Vacio, Valor, Narrativa } from '../components/ui.jsx';
import { Barras, SerieTemporal, colorSlot } from '../components/Graficos.jsx';
import { obtenerReporte } from '../state/registroReportes.js';
import { descargarInformeXlsx, descargarModeloPowerBI } from '../lib/export/toXlsx.js';
import { descargarReporteJson } from '../lib/export/toCsv.js';
import { useStore } from '../state/DatosProvider.jsx';
import { fechaHora, fechaLarga, num, recorta } from '../lib/format.js';

/**
 * Documento del reporte.
 *
 * Lo que se ve en pantalla es lo que sale por la impresora: la hoja de estilos
 * de impresión retira el cromo de la aplicación y deja el documento a página
 * completa, con cabecera de tabla repetida y sin cortes a mitad de sección.
 * De ahí sale el PDF, sin ninguna librería de por medio.
 */

const NUMERICOS = new Set(['kg', 'usd', 'entero', 'pct', 'decimal']);

function BloqueTabla({ bloque }) {
  const { columnas, filas, totalizar = [], grafico } = bloque;
  if (!filas.length) {
    return <p className="txt-sm txt-faint">Sin registros en el período.</p>;
  }

  const totales = totalizar.length
    ? Object.fromEntries(totalizar.map((c) => [
        c, filas.reduce((s, f) => s + (typeof f[c] === 'number' && Number.isFinite(f[c]) ? f[c] : 0), 0),
      ]))
    : null;

  const datosGrafico = grafico
    ? [...filas]
        .sort((a, b) => (b[grafico.medida] ?? 0) - (a[grafico.medida] ?? 0))
        .slice(0, grafico.limite ?? 10)
        .map((f) => ({ clave: String(f[grafico.categoria]), etiqueta: recorta(String(f[grafico.categoria]), 16), [grafico.medida]: f[grafico.medida] }))
    : null;

  return (
    <>
      {bloque.subtitulo ? <h4 style={{ marginBottom: 9 }}>{bloque.subtitulo}</h4> : null}

      {datosGrafico && datosGrafico.length > 1 ? (
        <div style={{ marginBottom: 16 }}>
          <Barras datos={datosGrafico} medida={grafico.medida} alto={186} tipo="kg" />
        </div>
      ) : null}

      <div className="tabla-wrap">
        <table className="tabla">
          <thead>
            <tr>
              {columnas.map((c) => (
                <th key={c.clave} className={NUMERICOS.has(c.tipo) ? 'num' : ''}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.slice(0, 400).map((f, i) => (
              <tr key={f.id_detalle ?? f.clave ?? f[columnas[0].clave] ?? i}>
                {columnas.map((c) => (
                  <td key={c.clave} className={`${NUMERICOS.has(c.tipo) ? 'num' : ''} ${c.tipo === 'id' ? 'mono' : ''}`}>
                    <Valor v={f[c.clave]} tipo={c.tipo === 'id' ? 'id' : c.tipo} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {totales ? (
            <tfoot>
              <tr>
                {columnas.map((c, i) => (
                  <td key={c.clave} className={NUMERICOS.has(c.tipo) ? 'num' : ''}>
                    {i === 0 ? 'TOTAL' : totalizar.includes(c.clave) ? <Valor v={totales[c.clave]} tipo={c.tipo} /> : null}
                  </td>
                ))}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>

      {filas.length > 400 ? (
        <p className="txt-xs txt-faint" style={{ marginTop: 8 }}>
          Se muestran 400 de {num(filas.length)} filas. El libro de Excel las incluye todas.
        </p>
      ) : null}
    </>
  );
}

function Seccion({ seccion }) {
  return (
    <section className="doc-seccion">
      <h3 className="doc-seccion-titulo">{seccion.titulo}</h3>
      {seccion.nota ? <p className="doc-parrafo" style={{ marginBottom: 14 }}>{seccion.nota}</p> : null}

      {seccion.bloques.map((b, i) => {
        if (b.tipo === 'kpis') {
          return (
            <div key={i} className="grid-kpi">
              {b.items.map((k) => (
                <div key={k.clave} className="kpi" title={k.formula}>
                  <span className="kpi-label">{k.label}</span>
                  <span className="kpi-valor">
                    <Valor
                      v={k.valor}
                      tipo={k.unidad === 'USD' ? 'usd' : k.unidad === '%' ? 'pct' : k.unidad === 'kg' ? 'kg' : 'entero'}
                    />
                  </span>
                  {k.formula ? <span className="kpi-nota">{k.formula}</span> : null}
                </div>
              ))}
            </div>
          );
        }

        if (b.tipo === 'serie') {
          return (
            <div key={i}>
              <SerieTemporal
                datos={b.puntos}
                series={b.medidas.slice(0, 1).map((m, si) => ({ clave: m.clave, label: m.label, color: colorSlot(si) }))}
                alto={200}
                tipo="kg"
              />
              <div className="tabla-wrap" style={{ marginTop: 14 }}>
                <table className="tabla">
                  <thead>
                    <tr>
                      <th>Mes</th>
                      {b.medidas.map((m) => <th key={m.clave} className="num">{m.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {b.puntos.map((p) => (
                      <tr key={p.clave}>
                        <td>{p.etiqueta}</td>
                        {b.medidas.map((m) => (
                          <td key={m.clave} className="num"><Valor v={p[m.clave]} tipo={m.tipo} /></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }

        if (b.tipo === 'definiciones') {
          return (
            <dl key={i} className="pila-12">
              {b.items.map((d) => (
                <div key={d.label}>
                  <dt className="txt-sm" style={{ fontWeight: 700 }}>{d.label}: <span style={{ fontWeight: 600, color: 'var(--accent)' }}>{d.valor}</span></dt>
                  {d.nota ? <dd className="txt-xs txt-dim" style={{ marginTop: 2 }}>{d.nota}</dd> : null}
                </div>
              ))}
            </dl>
          );
        }

        if (b.tipo === 'lista') {
          return (
            <div key={i}>
              {b.subtitulo ? <h4 style={{ marginBottom: 8 }}>{b.subtitulo}</h4> : null}
              <ul className="pila-4" style={{ paddingLeft: 18 }}>
                {b.items.map((t) => <li key={t} className="txt-sm txt-dim">{t}</li>)}
              </ul>
            </div>
          );
        }

        return <div key={i} style={{ marginTop: i > 0 ? 22 : 0 }}><BloqueTabla bloque={b} /></div>;
      })}
    </section>
  );
}

export function ReporteDocPage() {
  const { folio } = useParams();
  const store = useStore();
  const reporte = useMemo(() => obtenerReporte(decodeURIComponent(folio)), [folio]);

  if (!reporte) {
    return (
      <>
        <Cabecera titulo="Reporte no disponible" volver={{ a: '/reportes', label: 'Generar reportes' }} />
        <Tarjeta>
          <Vacio
            icono="reporte"
            titulo={`El folio ${decodeURIComponent(folio)} no está en memoria`}
            texto="Los reportes emitidos viven durante la sesión. Tras recargar la página hay que volver a generarlo: es instantáneo y produce exactamente la misma huella."
            accion={<Link className="btn btn-primario" to="/reportes">Volver al generador</Link>}
          />
        </Tarjeta>
      </>
    );
  }

  return (
    <>
      <Cabecera
        titulo="Documento del reporte"
        sub={`${reporte.plantilla.label} · folio ${reporte.folio}`}
        volver={{ a: '/reportes', label: 'Generar reportes' }}
      >
        <button type="button" className="btn btn-sec" onClick={() => descargarInformeXlsx(reporte)}>
          <Icono nombre="excel" />
          Excel
        </button>
        <button
          type="button"
          className="btn btn-sec"
          onClick={() => descargarModeloPowerBI(store, reporte.destinatario.id ? reporte.vista : null)}
        >
          <Icono nombre="grafico" />
          Power BI
        </button>
        <button type="button" className="btn btn-sec" onClick={() => descargarReporteJson(reporte)}>
          <Icono nombre="archivo" />
          JSON
        </button>
        <button type="button" className="btn btn-primario" onClick={() => window.print()}>
          <Icono nombre="imprimir" />
          Imprimir o guardar en PDF
        </button>
      </Cabecera>

      <article className="doc">
        <header className="doc-membrete">
          <div className="doc-membrete-marca">
            <span className="sidebar-mark"><Espiga tam={21} /></span>
            <div>
              <p className="doc-emisor">Fundación Banco de Alimentos Imbabura</p>
              <p className="doc-emisor-sub">Trazabilidad de alimentos recuperados · Kernel Nutritivo</p>
            </div>
          </div>
          <div className="doc-folio">
            Folio<b>{reporte.folio}</b>
            Huella SHA-256<b>{reporte.huella}</b>
            Emitido el {fechaLarga(reporte.emitidoEn)}
          </div>
        </header>

        <h1 className="doc-titulo">{reporte.plantilla.label}</h1>
        <p className="doc-destinatario">{reporte.destinatario.nombre}</p>
        <p className="doc-periodo">
          {reporte.periodo.etiqueta}
          {reporte.destinatario.id ? ` · ${reporte.destinatario.id}` : ''}
          {reporte.destinatario.tipo ? ` · ${reporte.destinatario.tipo}` : ''}
        </p>

        <div style={{ marginTop: 22 }}>
          {reporte.narrativa.map((p, i) => <Narrativa key={i} texto={p} />)}
        </div>

        {reporte.secciones.map((s) => <Seccion key={s.id} seccion={s} />)}

        <footer className="doc-pie">
          <p>
            <strong>Documento generado automáticamente</strong> por Kernel Nutritivo a partir del archivo{' '}
            <code>{reporte.sello.archivo}</code>, procesado el {fechaHora(reporte.sello.cargadoEn)} con{' '}
            {num(reporte.sello.filas)} filas y {reporte.sello.comprobaciones} comprobaciones de validación
            ({reporte.sello.errores} errores, {reporte.sello.avisos} avisos). Reglas versión{' '}
            {reporte.sello.versionReglas}. Tiempo de generación: {reporte.duracionMs} ms.
          </p>
          <p style={{ marginTop: 6 }}>
            Huella completa: <code>{reporte.hash}</code>. Regenerar este informe sobre los mismos datos
            produce la misma huella; si cambia un solo kilogramo, la huella cambia.
          </p>
          <p style={{ marginTop: 6 }}>
            Conjunto de datos simulado y anonimizado. Nombres, correos, comprobantes, pesos, fechas y
            valores son ficticios y no corresponden a personas u organizaciones reales.
          </p>
        </footer>

        <p className="doc-pie-impresion txt-xs txt-faint" style={{ marginTop: 10 }}>
          {reporte.folio} · {reporte.huella}
        </p>
      </article>
    </>
  );
}
