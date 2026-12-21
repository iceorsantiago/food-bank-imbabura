import { Icono } from './Icono.jsx';
import { Sparkline } from './Graficos.jsx';
import { kg, num, usd, pct, dec1 } from '../lib/format.js';

/**
 * Tarjeta de indicador.
 *
 * El valor manda y todo lo demás cede. Si se le pasa `onOrigen`, la tarjeta se
 * vuelve pulsable y abre las filas que componen la cifra: es el mecanismo que
 * convierte un número del panel en algo que se puede auditar sin salir de la
 * pantalla.
 */

const FORMATO = { kg, usd, entero: num, num, pct, decimal: dec1 };

export function Kpi({
  label,
  valor,
  tipo = 'entero',
  unidad,
  nota,
  formula,
  serie,
  medidaSerie,
  color,
  tono,
  onOrigen,
}) {
  const texto = valor === null || valor === undefined
    ? '—'
    : (FORMATO[tipo] ?? num)(valor);

  const Etiqueta = onOrigen ? 'button' : 'div';

  return (
    <Etiqueta
      className="kpi"
      type={onOrigen ? 'button' : undefined}
      onClick={onOrigen}
      title={formula ? `Fórmula: ${formula}` : undefined}
    >
      <span className="kpi-label">{label}</span>
      <span className="kpi-valor" style={tono ? { color: `var(--${tono})` } : undefined}>
        {texto}
        {unidad ? <span className="kpi-unidad">{unidad}</span> : null}
      </span>
      {nota ? <span className="kpi-nota">{nota}</span> : null}
      {serie?.length ? (
        <span className="kpi-spark">
          <Sparkline datos={serie} medida={medidaSerie ?? 'valor'} color={color ?? 'var(--cat-1)'} />
        </span>
      ) : null}
      {onOrigen ? (
        <span className="kpi-origen" aria-hidden="true">
          <Icono nombre="ojo" />
        </span>
      ) : null}
    </Etiqueta>
  );
}

/**
 * Variación respecto al período anterior.
 * Para merma, "menos" es mejor: por eso el sentido se declara y no se asume.
 */
export function Variacion({ valor, positivoEsBueno = true }) {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return null;
  const sube = valor > 0;
  const bueno = sube === positivoEsBueno;
  const tono = Math.abs(valor) < 0.005 ? 'neutral' : bueno ? 'ok' : 'warn';
  return (
    <span className={`badge badge-${tono}`} title="Frente al período anterior">
      <Icono nombre={sube ? 'arriba' : 'abajo'} tam={11} />
      {pct(Math.abs(valor), 1)}
    </span>
  );
}
