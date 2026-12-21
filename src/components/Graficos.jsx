import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { compacto, kg, num, usd, pct } from '../lib/format.js';

/* ══════════════════════════════════════════════════════════════════════════
   Gráficos.
   SVG propio, sin librería: el control total sobre las marcas es lo que
   permite cumplir las reglas del sistema —trazos finos, extremos redondeados
   de 4 px anclados a la línea base, separación de 2 px entre rellenos, capa de
   interacción en todos— sin pelear con los valores por defecto de nadie.

   Reglas que no se rompen aquí:
   · Un solo eje. Dos magnitudes distintas son dos gráficos, nunca dos escalas.
   · El color sigue a la entidad, nunca a su posición en el ranking.
   · En una sola serie todas las marcas comparten el verde de marca: gastar el
     canal de identidad en recodificar lo que la longitud ya dice es ruido.
   · El texto viste tokens de texto, nunca el color de la serie.
   ══════════════════════════════════════════════════════════════════════════ */

const SLOTS = ['var(--cat-1)', 'var(--cat-2)', 'var(--cat-3)', 'var(--cat-4)',
  'var(--cat-5)', 'var(--cat-6)', 'var(--cat-7)', 'var(--cat-8)'];

export const colorSlot = (i) => SLOTS[i % SLOTS.length];

const FORMATO = { kg, usd, entero: num, num, pct };
const fmt = (v, tipo) => (FORMATO[tipo] ?? num)(v);

/** Mide el ancho real del contenedor para dibujar en píxeles y no escalar el texto. */
function useAncho(ref, inicial = 640) {
  const [ancho, setAncho] = useState(inicial);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => {
      const w = e.contentRect.width;
      if (w > 0) setAncho(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return ancho;
}

/** Capa de información al pasar el puntero. Todo gráfico la lleva. */
function useTooltip() {
  const [tip, setTip] = useState(null);
  const mostrar = useCallback((e, contenido) => {
    setTip({ x: e.clientX, y: e.clientY, contenido });
  }, []);
  const ocultar = useCallback(() => setTip(null), []);
  useEffect(() => {
    if (!tip) return undefined;
    const fuera = () => setTip(null);
    window.addEventListener('scroll', fuera, true);
    return () => window.removeEventListener('scroll', fuera, true);
  }, [tip]);

  const nodo = tip ? (
    <div
      className="tooltip"
      style={{
        left: Math.min(tip.x + 14, window.innerWidth - 268),
        top: Math.max(tip.y - 14, 8),
      }}
      role="status"
    >
      {tip.contenido}
    </div>
  ) : null;

  return { mostrar, ocultar, nodo };
}

/** Escala lineal con topes "redondos" para que el eje tenga números legibles. */
function escala(maximo) {
  if (maximo <= 0) return { tope: 1, pasos: [0, 1] };
  const mag = 10 ** Math.floor(Math.log10(maximo));
  const norm = maximo / mag;
  const paso = norm <= 1 ? 0.25 : norm <= 2 ? 0.5 : norm <= 5 ? 1 : 2;
  const tope = Math.ceil(maximo / (paso * mag)) * paso * mag;
  const n = Math.round(tope / (paso * mag));
  const pasos = Array.from({ length: n + 1 }, (_, i) => (i * tope) / n);
  return { tope, pasos };
}

export function Leyenda({ series }) {
  if (series.length < 2) return null;
  return (
    <div className="leyenda">
      {series.map((s, i) => (
        <span key={s.clave ?? s.label} className="leyenda-item">
          <span className="leyenda-marca" style={{ background: s.color ?? colorSlot(i) }} aria-hidden="true" />
          {s.label}
        </span>
      ))}
    </div>
  );
}

/* ══ SERIE TEMPORAL ═══════════════════════════════════════════════════════
   Línea para una o varias series, con área solo cuando hay una sola: dos
   áreas superpuestas se tapan y dejan de ser legibles.                      */

export function SerieTemporal({
  datos,
  series,
  alto = 210,
  tipo = 'kg',
  etiquetaClave = 'etiqueta',
  titulo,
}) {
  const ref = useRef(null);
  const ancho = useAncho(ref);
  const { mostrar, ocultar, nodo } = useTooltip();
  const [activo, setActivo] = useState(null);

  const M = { top: 12, right: 14, bottom: 26, left: 52 };
  const w = Math.max(240, ancho);
  const h = alto;
  const iw = w - M.left - M.right;
  const ih = h - M.top - M.bottom;

  const maximo = useMemo(
    () => Math.max(0, ...datos.flatMap((d) => series.map((s) => d[s.clave] ?? 0))),
    [datos, series],
  );
  const { tope, pasos } = escala(maximo);

  const x = (i) => (datos.length <= 1 ? iw / 2 : (i / (datos.length - 1)) * iw);
  const y = (v) => ih - ((v ?? 0) / tope) * ih;

  const unaSerie = series.length === 1;

  const puntoMasCercano = (e) => {
    const caja = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - caja.left - M.left;
    const i = Math.round((px / iw) * (datos.length - 1));
    return Math.max(0, Math.min(datos.length - 1, i));
  };

  const alMover = (e) => {
    if (!datos.length) return;
    const i = puntoMasCercano(e);
    setActivo(i);
    mostrar(e, (
      <>
        <p className="tooltip-titulo">{datos[i][etiquetaClave]}</p>
        {series.map((s, si) => (
          <p key={s.clave} className="tooltip-fila">
            <span className="fila" style={{ gap: 6 }}>
              <span className="leyenda-marca" style={{ background: s.color ?? colorSlot(si) }} aria-hidden="true" />
              {s.label}
            </span>
            <b>{fmt(datos[i][s.clave], s.tipo ?? tipo)}</b>
          </p>
        ))}
      </>
    ));
  };

  const alSalir = () => { setActivo(null); ocultar(); };

  // Con muchos puntos las etiquetas del eje chocan: se muestran salteadas.
  const saltoX = Math.max(1, Math.ceil(datos.length / Math.max(2, Math.floor(iw / 62))));

  return (
    <figure ref={ref} style={{ margin: 0 }}>
      {titulo ? <figcaption className="eyebrow" style={{ marginBottom: 8 }}>{titulo}</figcaption> : null}
      <svg
        className="chart"
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`${titulo ?? 'Serie temporal'}: ${series.map((s) => s.label).join(', ')}`}
        onMouseMove={alMover}
        onMouseLeave={alSalir}
      >
        <g transform={`translate(${M.left},${M.top})`}>
          {/* Rejilla horizontal: la única que ayuda a comparar alturas */}
          {pasos.map((p) => (
            <g key={p}>
              <line className="chart-rejilla" x1={0} x2={iw} y1={y(p)} y2={y(p)} />
              <text className="chart-eje-texto" x={-8} y={y(p)} textAnchor="end" dominantBaseline="middle">
                {compacto(p)}
              </text>
            </g>
          ))}
          <line className="chart-eje-linea" x1={0} x2={iw} y1={ih} y2={ih} />

          {/* Guía vertical del punto activo */}
          {activo !== null ? (
            <line className="chart-eje-linea" x1={x(activo)} x2={x(activo)} y1={0} y2={ih} strokeDasharray="3 3" />
          ) : null}

          {series.map((s, si) => {
            const color = s.color ?? colorSlot(si);
            const pts = datos.map((d, i) => [x(i), y(d[s.clave])]);
            const linea = pts.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
            const area = `${linea} L${(pts.at(-1)?.[0] ?? 0).toFixed(1)},${ih} L${(pts[0]?.[0] ?? 0).toFixed(1)},${ih} Z`;
            return (
              <g key={s.clave}>
                {unaSerie ? <path d={area} fill={color} opacity="0.1" /> : null}
                <path d={linea} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                {pts.map(([px, py], i) => (
                  <circle
                    key={i}
                    cx={px}
                    cy={py}
                    r={activo === i ? 5 : 3.2}
                    fill={color}
                    /* Anillo del color de la superficie: separa la marca de la
                       línea y de las marcas de otras series al solaparse. */
                    stroke="var(--bg2)"
                    strokeWidth="2"
                  />
                ))}
              </g>
            );
          })}

          {datos.map((d, i) => (i % saltoX === 0 || i === datos.length - 1 ? (
            <text key={d[etiquetaClave]} className="chart-eje-texto" x={x(i)} y={ih + 16} textAnchor="middle">
              {d[etiquetaClave]}
            </text>
          ) : null))}
        </g>
      </svg>
      {nodo}
    </figure>
  );
}

/* ══ BARRAS VERTICALES ════════════════════════════════════════════════════ */

export function Barras({ datos, medida, alto = 200, tipo = 'kg', etiquetaClave = 'etiqueta', titulo, color }) {
  const ref = useRef(null);
  const ancho = useAncho(ref);
  const { mostrar, ocultar, nodo } = useTooltip();
  const [activo, setActivo] = useState(null);

  const M = { top: 12, right: 10, bottom: 26, left: 52 };
  const w = Math.max(240, ancho);
  const ih = alto - M.top - M.bottom;
  const iw = w - M.left - M.right;

  const maximo = Math.max(0, ...datos.map((d) => d[medida] ?? 0));
  const { tope, pasos } = escala(maximo);

  // 2 px de superficie entre barras contiguas: sin ese aire se leen como una masa
  const paso = datos.length ? iw / datos.length : iw;
  const anchoBarra = Math.max(3, Math.min(46, paso - Math.max(2, paso * 0.28)));
  const saltoX = Math.max(1, Math.ceil(datos.length / Math.max(2, Math.floor(iw / 58))));

  return (
    <figure ref={ref} style={{ margin: 0 }}>
      {titulo ? <figcaption className="eyebrow" style={{ marginBottom: 8 }}>{titulo}</figcaption> : null}
      <svg className="chart" width={w} height={alto} viewBox={`0 0 ${w} ${alto}`} role="img"
        aria-label={titulo ?? 'Gráfico de barras'} onMouseLeave={() => { setActivo(null); ocultar(); }}>
        <g transform={`translate(${M.left},${M.top})`}>
          {pasos.map((p) => (
            <g key={p}>
              <line className="chart-rejilla" x1={0} x2={iw} y1={ih - (p / tope) * ih} y2={ih - (p / tope) * ih} />
              <text className="chart-eje-texto" x={-8} y={ih - (p / tope) * ih} textAnchor="end" dominantBaseline="middle">
                {compacto(p)}
              </text>
            </g>
          ))}
          <line className="chart-eje-linea" x1={0} x2={iw} y1={ih} y2={ih} />

          {datos.map((d, i) => {
            const v = d[medida] ?? 0;
            const alturaBarra = tope > 0 ? (v / tope) * ih : 0;
            const cx = i * paso + paso / 2;
            return (
              <g key={d.clave ?? d[etiquetaClave] ?? i}>
                <rect
                  className={`chart-marca ${activo === i ? 'activa' : ''}`}
                  x={cx - anchoBarra / 2}
                  y={ih - alturaBarra}
                  width={anchoBarra}
                  height={Math.max(alturaBarra, v > 0 ? 2 : 0)}
                  /* Extremo superior redondeado, anclado a la base */
                  rx={Math.min(4, anchoBarra / 2)}
                  fill={color ?? 'var(--cat-1)'}
                  onMouseMove={(e) => {
                    setActivo(i);
                    mostrar(e, (
                      <>
                        <p className="tooltip-titulo">{d[etiquetaClave]}</p>
                        <p className="tooltip-fila"><span>{medida}</span><b>{fmt(v, tipo)}</b></p>
                        {d.n !== undefined ? <p className="tooltip-fila"><span>Registros</span><b>{num(d.n)}</b></p> : null}
                      </>
                    ));
                  }}
                />
              </g>
            );
          })}

          {datos.map((d, i) => (i % saltoX === 0 || i === datos.length - 1 ? (
            <text key={d.clave ?? i} className="chart-eje-texto" x={i * paso + paso / 2} y={ih + 16} textAnchor="middle">
              {d[etiquetaClave]}
            </text>
          ) : null))}
        </g>
      </svg>
      {nodo}
    </figure>
  );
}

/* ══ BARRAS APILADAS ══════════════════════════════════════════════════════
   Para composición dentro del total. Máximo ocho series: la novena se pliega
   en "Otros" antes de llegar aquí.                                          */

export function BarrasApiladas({ datos, series, alto = 220, tipo = 'kg', etiquetaClave = 'etiqueta', titulo }) {
  const ref = useRef(null);
  const ancho = useAncho(ref);
  const { mostrar, ocultar, nodo } = useTooltip();

  const M = { top: 12, right: 10, bottom: 26, left: 52 };
  const w = Math.max(240, ancho);
  const ih = alto - M.top - M.bottom;
  const iw = w - M.left - M.right;

  const totalDe = (d) => series.reduce((s, se) => s + (d[se.clave] ?? 0), 0);
  const maximo = Math.max(0, ...datos.map(totalDe));
  const { tope, pasos } = escala(maximo);

  const paso = datos.length ? iw / datos.length : iw;
  const anchoBarra = Math.max(4, Math.min(48, paso - Math.max(2, paso * 0.3)));
  const saltoX = Math.max(1, Math.ceil(datos.length / Math.max(2, Math.floor(iw / 58))));

  return (
    <figure ref={ref} style={{ margin: 0 }}>
      {titulo ? <figcaption className="eyebrow" style={{ marginBottom: 8 }}>{titulo}</figcaption> : null}
      <svg className="chart" width={w} height={alto} viewBox={`0 0 ${w} ${alto}`} role="img"
        aria-label={titulo ?? 'Composición apilada'} onMouseLeave={ocultar}>
        <g transform={`translate(${M.left},${M.top})`}>
          {pasos.map((p) => (
            <g key={p}>
              <line className="chart-rejilla" x1={0} x2={iw} y1={ih - (p / tope) * ih} y2={ih - (p / tope) * ih} />
              <text className="chart-eje-texto" x={-8} y={ih - (p / tope) * ih} textAnchor="end" dominantBaseline="middle">
                {compacto(p)}
              </text>
            </g>
          ))}
          <line className="chart-eje-linea" x1={0} x2={iw} y1={ih} y2={ih} />

          {datos.map((d, i) => {
            let acumulado = 0;
            const cx = i * paso + paso / 2;
            return (
              <g key={d.clave ?? i}>
                {series.map((se, si) => {
                  const v = d[se.clave] ?? 0;
                  if (v <= 0) return null;
                  const altoSeg = (v / tope) * ih;
                  const yTop = ih - acumulado - altoSeg;
                  acumulado += altoSeg;
                  return (
                    <rect
                      key={se.clave}
                      className="chart-marca"
                      x={cx - anchoBarra / 2}
                      /* 2 px de superficie entre segmentos: el borde limpio es
                         lo que deja distinguir dos tramos de tono parecido. */
                      y={yTop + 1}
                      width={anchoBarra}
                      height={Math.max(altoSeg - 2, 1)}
                      fill={se.color ?? colorSlot(si)}
                      onMouseMove={(e) => mostrar(e, (
                        <>
                          <p className="tooltip-titulo">{d[etiquetaClave]}</p>
                          <p className="tooltip-fila">
                            <span className="fila" style={{ gap: 6 }}>
                              <span className="leyenda-marca" style={{ background: se.color ?? colorSlot(si) }} aria-hidden="true" />
                              {se.label}
                            </span>
                            <b>{fmt(v, tipo)}</b>
                          </p>
                          <p className="tooltip-fila"><span>Total del mes</span><b>{fmt(totalDe(d), tipo)}</b></p>
                        </>
                      ))}
                    />
                  );
                })}
              </g>
            );
          })}

          {datos.map((d, i) => (i % saltoX === 0 || i === datos.length - 1 ? (
            <text key={d.clave ?? i} className="chart-eje-texto" x={i * paso + paso / 2} y={ih + 16} textAnchor="middle">
              {d[etiquetaClave]}
            </text>
          ) : null))}
        </g>
      </svg>
      <div style={{ marginTop: 10 }}><Leyenda series={series} /></div>
      {nodo}
    </figure>
  );
}

/* ══ SPARKLINE ════════════════════════════════════════════════════════════
   Sin ejes ni etiquetas: acompaña a un KPI para dar la forma de la serie, no
   para leer valores. Por eso es la única marca sin capa de interacción.     */

export function Sparkline({ datos, medida, alto = 26, color = 'var(--cat-1)' }) {
  const ref = useRef(null);
  const ancho = useAncho(ref, 160);
  if (!datos.length) return <div ref={ref} style={{ height: alto }} />;

  const w = Math.max(40, ancho);
  const h = alto;
  const vals = datos.map((d) => d[medida] ?? 0);
  const max = Math.max(...vals, 1);
  const x = (i) => (datos.length <= 1 ? w / 2 : (i / (datos.length - 1)) * (w - 2) + 1);
  const y = (v) => h - 2 - (v / max) * (h - 4);

  const linea = vals.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${linea} L${x(vals.length - 1).toFixed(1)},${h} L${x(0).toFixed(1)},${h} Z`;

  return (
    <div ref={ref} style={{ height: alto }}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false" style={{ display: 'block' }}>
        <path d={area} fill={color} opacity="0.12" />
        <path d={linea} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(vals.length - 1)} cy={y(vals.at(-1))} r="2.4" fill={color} />
      </svg>
    </div>
  );
}

/* ══ ANILLO DE PROPORCIÓN ═════════════════════════════════════════════════
   Un único uso legítimo: una parte contra su todo (aprovechado vs. saldo).
   Nunca para comparar categorías entre sí — para eso están las barras.      */

export function Anillo({ parte, total, etiquetaParte, etiquetaResto, tam = 132, color = 'var(--cat-1)' }) {
  const frac = total > 0 ? Math.min(1, parte / total) : 0;
  const r = tam / 2 - 9;
  const circ = 2 * Math.PI * r;

  return (
    <div className="fila-12" style={{ alignItems: 'center' }}>
      <svg width={tam} height={tam} viewBox={`0 0 ${tam} ${tam}`} role="img"
        aria-label={`${etiquetaParte}: ${pct(frac)} de ${kg(total)} kg`}>
        <circle cx={tam / 2} cy={tam / 2} r={r} fill="none" stroke="var(--bg-inset)" strokeWidth="11" />
        <circle
          cx={tam / 2} cy={tam / 2} r={r}
          fill="none" stroke={color} strokeWidth="11" strokeLinecap="round"
          strokeDasharray={`${(frac * circ).toFixed(1)} ${circ.toFixed(1)}`}
          transform={`rotate(-90 ${tam / 2} ${tam / 2})`}
        />
        <text x={tam / 2} y={tam / 2 - 3} textAnchor="middle" className="chart-valor-texto" style={{ fontSize: 21 }}>
          {pct(frac, 0)}
        </text>
        <text x={tam / 2} y={tam / 2 + 14} textAnchor="middle" className="chart-eje-texto">
          {etiquetaParte}
        </text>
      </svg>
      <div className="pila-8">
        <div>
          <p className="txt-xs txt-faint">{etiquetaParte}</p>
          <p className="txt-num" style={{ fontSize: '1.02rem' }}>{kg(parte)} <span className="txt-faint txt-xs">kg</span></p>
        </div>
        <div>
          <p className="txt-xs txt-faint">{etiquetaResto}</p>
          <p className="txt-num" style={{ fontSize: '1.02rem', color: 'var(--text-dim)' }}>
            {kg(total - parte)} <span className="txt-faint txt-xs">kg</span>
          </p>
        </div>
      </div>
    </div>
  );
}
