import { Link } from 'react-router-dom';
import { Icono } from './Icono.jsx';
import { fecha as fmtFecha, fechaCorta, kg, num, usd, pct, dec1, recorta } from '../lib/format.js';

/* ══════════════════════════════════════════════════════════════════════════
   Piezas compartidas de interfaz.
   Todo lo que aparece más de dos veces vive aquí, para que un estado, una
   cifra o un identificador se vean igual en todas las pantallas.
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * Tono de cada estado del dominio.
 *
 * Es la única tabla que traduce el vocabulario del Banco de Alimentos a color.
 * Si un valor no está aquí sale neutro a propósito: es preferible un gris a un
 * color inventado que insinúe una gravedad que nadie definió.
 */
const TONOS = {
  // Relación con el actor
  Activo: 'ok', Activa: 'ok', 'En seguimiento': 'warn', Inactivo: 'neutral', Inactiva: 'neutral',
  // Control de calidad
  Apto: 'ok', Rechazado: 'danger',
  // Estado del lote
  Disponible: 'info', 'Distribución parcial': 'accent', Distribuido: 'ok',
  // Entrega y donación
  Entregada: 'ok', Recibida: 'ok', Pendiente: 'warn', Anulada: 'danger', Parcial: 'warn',
  // Severidad
  Baja: 'neutral', Media: 'warn', Alta: 'danger',
  // Cierre de incidencia
  Cerrada: 'ok',
  // Prioridad operativa
  // (Alta/Media/Baja comparten tono con severidad: misma escala mental)
};

export function Etiqueta({ valor, tono, children, punto = true }) {
  if (valor === null || valor === undefined || valor === '') return <span className="txt-faint">—</span>;
  const t = tono ?? TONOS[valor] ?? 'neutral';
  return (
    <span className={`badge badge-${t}`}>
      {punto ? <span className="badge-punto" aria-hidden="true" /> : null}
      {children ?? valor}
    </span>
  );
}

/** Identificador del sistema. Si se le pasa `a`, navega a esa ruta. */
export function Id({ valor, a, titulo }) {
  if (!valor) return <span className="txt-faint">—</span>;
  if (a) return <Link className="id-chip" to={a} title={titulo}>{valor}</Link>;
  return <span className="id-chip" title={titulo}>{valor}</span>;
}

/** Atajo al explorador de cadena desde cualquier identificador rastreable. */
export function IdTrazable({ valor, titulo }) {
  if (!valor) return <span className="txt-faint">—</span>;
  return (
    <Link className="id-chip" to={`/trazabilidad/${encodeURIComponent(valor)}`} title={titulo ?? `Ver la cadena de ${valor}`}>
      {valor}
    </Link>
  );
}

/**
 * Cifra con el formato que corresponde a su tipo.
 * Centraliza el formateo para que ninguna pantalla invente el suyo.
 */
export function Valor({ v, tipo = 'texto', sufijo, signo }) {
  if (v === null || v === undefined || v === '') return <span className="txt-faint">—</span>;

  if (tipo === 'fecha') return <>{fmtFecha(v)}</>;
  if (tipo === 'fechaCorta') return <>{fechaCorta(v)}</>;
  if (tipo === 'kg') return <>{signo && v > 0 ? '+' : ''}{kg(v)}<span className="txt-faint"> kg</span></>;
  if (tipo === 'usd') return <>{usd(v)}</>;
  if (tipo === 'pct') return <>{pct(v)}</>;
  if (tipo === 'entero' || tipo === 'num') return <>{num(v)}{sufijo ? <span className="txt-faint"> {sufijo}</span> : null}</>;
  if (tipo === 'temp') return <>{dec1(v)}<span className="txt-faint"> °C</span></>;
  if (tipo === 'decimal') return <>{dec1(v)}</>;
  if (tipo === 'estado') return <Etiqueta valor={v} />;
  if (tipo === 'id') return <span className="mono">{v}</span>;
  return <>{v}</>;
}

/** Rejilla de pares etiqueta / valor. */
export function Defs({ items, columnas }) {
  const visibles = items.filter((i) => i.valor !== null && i.valor !== undefined && i.valor !== '');
  if (!visibles.length) return null;
  return (
    <dl className="defs" style={columnas ? { gridTemplateColumns: `repeat(${columnas}, minmax(0,1fr))` } : undefined}>
      {visibles.map((i) => (
        <div key={i.label}>
          <dt className="def-label">{i.label}</dt>
          <dd className={`def-valor ${i.tipo && i.tipo !== 'texto' && i.tipo !== 'estado' ? 'num' : ''}`}
              style={i.alerta ? { color: 'var(--warn)' } : undefined}>
            <Valor v={i.valor} tipo={i.tipo} sufijo={i.sufijo} signo={i.signo} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Vacio({ icono = 'buscar', titulo, texto, accion }) {
  return (
    <div className="vacio">
      <Icono nombre={icono} tam={30} />
      {titulo ? <p className="vacio-titulo">{titulo}</p> : null}
      {texto ? <p className="vacio-texto">{texto}</p> : null}
      {accion}
    </div>
  );
}

const ICONO_AVISO = { ok: 'checkCirculo', warn: 'alerta', danger: 'alerta', info: 'info' };

export function Aviso({ tono = 'info', titulo, children }) {
  return (
    <div className={`aviso aviso-${tono}`} role={tono === 'danger' ? 'alert' : undefined}>
      <Icono nombre={ICONO_AVISO[tono]} />
      <div className="aviso-cuerpo">
        {titulo ? <p className="aviso-titulo" style={{ color: `var(--${tono === 'ok' ? 'ok' : tono})` }}>{titulo}</p> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function Tarjeta({ titulo, sub, acciones, pie, children, sinPadding }) {
  return (
    <section className="card">
      {titulo || acciones ? (
        <header className="card-head">
          <div>
            {titulo ? <h2 className="card-title">{titulo}</h2> : null}
            {sub ? <p className="card-sub">{sub}</p> : null}
          </div>
          {acciones ? <div className="fila">{acciones}</div> : null}
        </header>
      ) : null}
      {sinPadding ? children : <div className="card-cuerpo">{children}</div>}
      {pie ? <footer className="card-pie">{pie}</footer> : null}
    </section>
  );
}

/**
 * Barra horizontal para rankings.
 * El color va por slot categórico solo cuando las barras representan entidades
 * distintas; en un ranking de lo mismo, todas comparten el verde de marca:
 * pintar cada barra de un color sería gastar el canal de identidad en
 * recodificar lo que la longitud ya dice.
 */
export function Medidor({ nombre, valor, maximo, formato = 'kg', color = 'var(--cat-1)', a }) {
  const pctAncho = maximo > 0 ? Math.max(1.5, (valor / maximo) * 100) : 0;
  const etiqueta = formato === 'kg' ? kg(valor) : formato === 'usd' ? usd(valor) : num(valor);
  return (
    <div className="medidor">
      <span className="medidor-nombre" title={nombre}>
        {a ? <Link to={a}>{nombre}</Link> : nombre}
      </span>
      <span className="medidor-pista">
        <span className="medidor-relleno" style={{ width: `${pctAncho}%`, background: color }} />
      </span>
      <span className="medidor-valor">{etiqueta}</span>
    </div>
  );
}

/** Sello de procedencia: acompaña a todo reporte y a la vista de datos. */
export function Sello({ items }) {
  return (
    <div className="sello">
      {items.map((i) => (
        <div key={i.label}>
          <p className="sello-label">{i.label}</p>
          <p className="sello-valor" style={i.color ? { color: `var(--${i.color})` } : undefined}>{i.valor}</p>
        </div>
      ))}
    </div>
  );
}

export function Tabs({ opciones, valor, onCambio }) {
  return (
    <div className="tabs" role="tablist">
      {opciones.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          className="tab"
          aria-selected={valor === o.id}
          onClick={() => onCambio(o.id)}
        >
          {o.label}
          {o.conteo !== undefined ? <span className="tab-count">{num(o.conteo)}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Segmentado({ opciones, valor, onCambio, etiqueta }) {
  return (
    <div className="segmentado" role="group" aria-label={etiqueta}>
      {opciones.map((o) => (
        <button key={o.id} type="button" aria-pressed={valor === o.id} onClick={() => onCambio(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Cabecera de página, con acciones alineadas a la derecha. */
export function Cabecera({ titulo, sub, volver, children }) {
  return (
    <div className="page-head">
      <div className="page-head-texto">
        {volver ? (
          <Link to={volver.a} className="txt-xs fila" style={{ color: 'var(--text-faint)', marginBottom: 6 }}>
            <Icono nombre="derecha" tam={12} style={{ transform: 'rotate(180deg)' }} />
            {volver.label}
          </Link>
        ) : null}
        <h1 className="page-title">{titulo}</h1>
        {sub ? <p className="page-sub">{sub}</p> : null}
      </div>
      {children ? <div className="page-acciones no-print">{children}</div> : null}
    </div>
  );
}

/** Texto con **negritas** de Markdown resueltas. La narrativa llega así. */
export function Narrativa({ texto, className = 'doc-parrafo' }) {
  const partes = String(texto).split(/(\*\*[^*]+\*\*)/g);
  return (
    <p className={className}>
      {partes.map((p, i) =>
        p.startsWith('**') && p.endsWith('**')
          ? <strong key={i}>{p.slice(2, -2)}</strong>
          : <span key={i}>{p}</span>)}
    </p>
  );
}

export { recorta };
