import { useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { Espiga } from '../components/Logo.jsx';
import { EtiquetaQR } from '../components/EtiquetaQR.jsx';
import { PantallaCarga } from '../components/PantallaCarga.jsx';
import { useDatos } from '../state/DatosProvider.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { enviarCheckpoint } from '../lib/api.js';
import { codigoLote } from '../lib/trace/qr.js';
import { recorridoDeLote } from '../lib/trace/estados.js';
import { fechaCorta, fechaHora, kg, num } from '../lib/format.js';

/**
 * Ficha del lote en el teléfono: qué lleva, de dónde viene y por dónde va.
 *
 * Es lo que aparece al escanear. Responde en este orden las tres preguntas que
 * se hace quien tiene la caja delante —qué es esto, de quién vino, qué toca
 * ahora— y deja la acción al alcance del pulgar, anclada abajo, sin tener que
 * desplazar hasta el final para confirmar.
 *
 * Solo la Fundación confirma puntos de control. A un benefactor o a una
 * organización se les muestra el recorrido, que es lo suyo, sin la acción.
 */
export function LoteCampoPage() {
  const { idLote } = useParams();
  const { store, estado, recargar } = useDatos();
  const { autenticado, usuario, modulo, sujetoId } = useSesion();
  const { pathname } = useLocation();

  const [ubicacion, setUbicacion] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState(null);

  const lote = store?.por.lote.get(idLote) ?? null;

  const eventos = useMemo(
    () => (store?.eventos ?? []).filter((e) => e.id_lote === idLote),
    [store, idLote],
  );
  const recorrido = useMemo(() => recorridoDeLote(eventos), [eventos]);

  if (!autenticado) return <Navigate to="/acceso" replace state={{ desde: pathname }} />;
  if (estado !== 'listo' || !store) return <PantallaCarga />;

  const puedeConfirmar = modulo?.rol === 'fundacion' && usuario?.rol === 'fundacion';
  const acotado = Boolean(modulo?.rol && modulo.rol !== 'fundacion' && sujetoId);

  /* Un lote fuera del alcance no existe para esta cuenta: mismo mensaje que si
     no existiera, para no confirmar por descarte que el identificador es real. */
  const enMiAlcance = !acotado || (modulo.rol === 'benefactor'
    ? lote?.id_donante === sujetoId
    : (store.idx.detallesPorLote.get(idLote) ?? []).some((d) => d.id_organizacion === sujetoId));

  if (!lote || !enMiAlcance) {
    return (
      <div className="modo-campo">
        <CampoBarra titulo="Lote no encontrado" />
        <main className="campo-cuerpo campo-centrado">
          <Icono nombre="alerta" tam={34} />
          <p className="campo-vacio-titulo">No encontramos ese lote</p>
          <p className="campo-vacio-texto">
            El código «{idLote}» no corresponde a ningún lote de tu alcance.
          </p>
          <Link to="/escanear" className="btn btn-primario campo-boton-ancho">Volver a escanear</Link>
        </main>
      </div>
    );
  }

  const donante = store.por.donante.get(lote.id_donante) ?? null;
  const donacion = store.por.donacion.get(lote.id_donacion) ?? null;
  const lineas = store.idx.detallesPorLote.get(idLote) ?? [];
  const siguiente = recorrido.siguiente;

  async function confirmar() {
    if (!siguiente || guardando) return;
    setGuardando(true);
    setAviso(null);
    try {
      await enviarCheckpoint({
        id_lote: lote.id_lote,
        codigo_qr: codigoLote(lote.id_lote),
        tipo_evento: siguiente.id,
        ubicacion: ubicacion.trim() || 'Sin indicar',
        // La entrega necesita su comprobante; se elige en la pantalla completa.
        id_entrega: siguiente.id === 'Entrega' ? (lineas[0]?.id_entrega ?? null) : null,
        observaciones: '',
      });
      setUbicacion('');
      const r = await recargar();
      setAviso(r.ok
        ? { tono: 'ok', texto: `${siguiente.label}. El recorrido y los informes se actualizaron.` }
        : { tono: 'warn', texto: 'Se guardó, pero no se pudo refrescar la vista. No repitas el registro.' });
    } catch (e) {
      setAviso({ tono: 'danger', texto: e.message });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="modo-campo">
      <CampoBarra titulo={lote.producto ?? lote.id_lote} sub={lote.id_lote} volver />

      <main className="campo-cuerpo campo-cuerpo-lote">
        {aviso ? (
          <p className={`campo-aviso es-${aviso.tono}`} role="status">{aviso.texto}</p>
        ) : null}

        {/* ── 1. Qué contiene ────────────────────────────────────────────── */}
        <section className="campo-tarjeta">
          <h2 className="campo-titulo"><Icono nombre="lote" tam={16} /> Qué contiene</h2>
          <dl className="campo-datos">
            <div><dt>Producto</dt><dd>{lote.producto ?? '—'}</dd></div>
            <div><dt>Categoría</dt><dd>{lote.categoria ?? '—'}</dd></div>
            <div><dt>Aceptados</dt><dd className="campo-dato-fuerte">{kg(lote.kg_aceptados)} kg</dd></div>
            <div><dt>Disponible</dt><dd className="campo-dato-fuerte">{kg(lote.kg_saldo)} kg</dd></div>
            <div><dt>Unidades</dt><dd>{num(lote.unidades_recibidas ?? 0)}</dd></div>
            <div><dt>Consumo preferente</dt><dd>{fechaCorta(lote.fecha_caducidad_preferente)}</dd></div>
          </dl>
        </section>

        {/* ── 2. De dónde viene ──────────────────────────────────────────── */}
        <section className="campo-tarjeta">
          <h2 className="campo-titulo"><Icono nombre="donacion" tam={16} /> De dónde viene</h2>
          <dl className="campo-datos">
            <div className="campo-dato-ancho">
              <dt>Benefactor</dt>
              <dd>{donante?.nombre_organizacion ?? lote.id_donante ?? '—'}</dd>
            </div>
            <div><dt>Acta de recepción</dt><dd className="mono">{donacion?.numero_acta ?? '—'}</dd></div>
            <div><dt>Recibido el</dt><dd>{fechaCorta(lote.fecha_recepcion)}</dd></div>
            <div><dt>Lote de origen</dt><dd className="mono">{lote.lote_origen ?? '—'}</dd></div>
            <div><dt>Control de calidad</dt><dd>{lote.resultado_control_calidad ?? '—'}</dd></div>
          </dl>
        </section>

        {/* ── 3. Estado de trazabilidad ──────────────────────────────────── */}
        <section className="campo-tarjeta">
          <h2 className="campo-titulo">
            <Icono nombre="traza" tam={16} /> Estado de trazabilidad
            <span className="campo-contador">{recorrido.confirmados} de 5</span>
          </h2>
          <ol className="campo-pasos">
            {recorrido.pasos.map((paso) => {
              const esSiguiente = siguiente?.id === paso.id;
              return (
                <li
                  key={paso.id}
                  className={`campo-paso ${paso.confirmado ? 'es-hecho' : ''} ${esSiguiente ? 'es-siguiente' : ''}`}
                >
                  <span className="campo-paso-marca">
                    {paso.confirmado ? <Icono nombre="check" tam={14} /> : null}
                  </span>
                  <span className="campo-paso-texto">
                    <strong>{paso.label}</strong>
                    {paso.confirmado ? (
                      <span>
                        {fechaHora(paso.evento.escaneado_en)}
                        {paso.evento.ubicacion ? ` · ${paso.evento.ubicacion}` : ''}
                      </span>
                    ) : (
                      <span>{esSiguiente ? 'Es el siguiente paso' : paso.descripcion}</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="campo-tarjeta campo-tarjeta-qr">
          <h2 className="campo-titulo"><Icono nombre="huella" tam={16} /> Etiqueta del lote</h2>
          <EtiquetaQR idLote={lote.id_lote} tam={190} descargable />
        </section>
      </main>

      {/* ── La acción, anclada al pulgar ─────────────────────────────────── */}
      {puedeConfirmar && siguiente ? (
        <div className="campo-accion">
          <input
            className="input campo-input"
            value={ubicacion}
            onChange={(e) => setUbicacion(e.target.value)}
            placeholder="Ubicación (ej. Bodega A · cámara fría)"
            maxLength={160}
            aria-label="Ubicación del punto de control"
          />
          <button
            type="button"
            className="btn btn-primario campo-boton-ancho"
            onClick={confirmar}
            disabled={guardando}
          >
            {guardando ? 'Guardando…' : siguiente.verbo}
          </button>
        </div>
      ) : null}

      {puedeConfirmar && !siguiente ? (
        <div className="campo-accion campo-accion-completa">
          <Icono nombre="check" tam={18} />
          Recorrido completo: los cinco puntos están confirmados.
        </div>
      ) : null}
    </div>
  );
}

/** Barra superior del modo bodega: compacta, con vuelta al escáner. */
function CampoBarra({ titulo, sub, volver = false }) {
  return (
    <header className="campo-barra">
      {volver ? (
        <Link to="/escanear" className="campo-salir" aria-label="Volver a escanear">
          <Icono nombre="derecha" tam={20} style={{ transform: 'rotate(180deg)' }} />
        </Link>
      ) : (
        <span className="campo-marca"><Espiga tam={20} /></span>
      )}
      <div className="campo-barra-texto">
        <strong>{titulo}</strong>
        {sub ? <span className="mono">{sub}</span> : null}
      </div>
      <Link to="/" className="campo-salir" aria-label="Salir del modo bodega">
        <Icono nombre="cerrar" tam={20} />
      </Link>
    </header>
  );
}
