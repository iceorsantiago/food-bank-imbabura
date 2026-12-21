import { kg, num, usd } from '../lib/format.js';

/* Lo guardado en DB, leído de las vistas SQL (v_impacto_donante_mensual y
   v_impacto_donante_categoria). Compartido por los formularios de ingreso
   y entrega: cierra el "→ reporte" sin reescribir las lecturas locales. */
export function BloqueImpacto({ impacto, cargando }) {
  if (cargando) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-cuerpo"><p className="txt-sm txt-faint">Consultando impacto en la DB…</p></div>
      </section>
    );
  }
  if (!impacto) return null;
  const mes = impacto.mensual?.length ? impacto.mensual[impacto.mensual.length - 1] : null;
  const top = (impacto.categorias ?? []).slice(0, 3);
  return (
    <section className="card" aria-live="polite">
      <div className="card-head">
        <div><h2 className="card-title">Impacto verificado en DB</h2>
          <p className="card-sub">Leído de las vistas SQL; los reportes del libro se actualizan al recargar.</p></div>
      </div>
      <div className="card-cuerpo pila-12">
        {mes ? (
          <div className="defs">
            <div><p className="def-label">Período</p><p className="def-valor">{mes.periodo ?? '—'}</p></div>
            <div><p className="def-label">Kg entregados</p><p className="def-valor">{kg(mes.kg_entregados_total)}</p></div>
            <div><p className="def-label">Raciones</p><p className="def-valor">{num(mes.raciones_estimadas_total)}</p></div>
            <div><p className="def-label">Valor</p><p className="def-valor">{usd(mes.valor_entregado_usd_total)}</p></div>
            <div><p className="def-label">Organizaciones</p><p className="def-valor">{num(mes.organizaciones_alcanzadas)}</p></div>
          </div>
        ) : (
          <p className="txt-sm txt-faint">Sin entregas registradas aún para este benefactor en la DB.</p>
        )}
        {top.length > 0 && (
          <div className="defs">
            {top.map((c) => (
              <div key={c.categoria ?? '—'}>
                <p className="def-label">{c.categoria ?? 'Sin categoría'}</p>
                <p className="def-valor">{kg(c.kg_entregados_total)}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
