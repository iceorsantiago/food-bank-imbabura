import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { BloqueImpacto } from '../components/BloqueImpacto.jsx';
import { kg, num } from '../lib/format.js';
import { comprobarSalud, obtenerCatalogos, obtenerImpacto } from '../lib/api.js';
import { useDatos } from '../state/DatosProvider.jsx';

/* Formulario de entrega compatible con backend/db/schema.sql.
   Crea la cabecera (entregas) + sus líneas (detalle_entregas, la fact table
   de la que sale todo reporte) y lo entrega a onSubmit (POST /api/entregas).
   El servidor deriva id_donante/id_producto/raciones/valor de cada lote y
   valida saldo y cronología; sin backend solo registra en bitácora.
   Clon adelgazado de RegistroIngresoPage: mismas clases, mismos toasts. */

const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fechaCorta = (iso) => {
  if (!iso) return '—';
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
};
const aNum = (v) => {
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const nulo = (v) => {
  if (v === '' || v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};
// ponytail: MAX+1 en memoria; la unicidad real la confirma la DB (409).
const siguienteId = (prefijo, ancho, ids) => {
  let max = 0;
  for (const id of ids) {
    const m = String(id ?? '').match(new RegExp(`^${prefijo}-(\\d+)$`));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefijo}-${String(max + 1).padStart(ancho, '0')}`;
};
const ordenarPor = (filas, campo) => [...(filas ?? [])].sort((a, b) =>
  String(a[campo] ?? '').localeCompare(String(b[campo] ?? ''), 'es'));

const DESTINOS_USO = ['Canasta alimentaria', 'Consumo directo', 'Preparación comunitaria'];

const nuevaLinea = (seq) => ({ key: seq, loteId: '', kg: '', destino: '', unidades: '' });

export function RegistroEntregaPage({ onSubmit }) {
  const { store, recargar, registrarEnBitacora } = useDatos();
  const seq = useRef(1);
  const timerToast = useRef(null);
  const [orgId, setOrgId] = useState('');
  const [fechaEntrega, setFechaEntrega] = useState(hoyISO);
  const [comprobante, setComprobante] = useState('');
  const [ruta, setRuta] = useState('');
  const [responsable, setResponsable] = useState('');
  const [obs, setObs] = useState('');
  const [lineas, setLineas] = useState([nuevaLinea(0)]);
  const [errores, setErrores] = useState({});
  const [enviando, setEnviando] = useState(false);
  const [toast, setToast] = useState(null);
  const [guardado, setGuardado] = useState(null);
  const [catalogosDb, setCatalogosDb] = useState(null);
  const [origenCatalogos, setOrigenCatalogos] = useState('local');
  const [impacto, setImpacto] = useState(null);
  const [cargandoImpacto, setCargandoImpacto] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      if (!(await comprobarSalud())) return;
      try {
        const cats = await obtenerCatalogos('organizaciones,lotes');
        if (vivo && cats?.organizaciones?.length && cats?.lotes?.length) {
          setCatalogosDb(cats);
          setOrigenCatalogos('DB');
        }
      } catch { /* sin backend: sigue el store local */ }
    })();
    return () => { vivo = false; };
  }, []);

  const organizaciones = useMemo(() => ordenarPor(
    catalogosDb?.organizaciones ?? store?.tablas.Organizaciones, 'nombre_organizacion',
  ), [catalogosDb, store]);
  const lotes = useMemo(() => {
    const filas = catalogosDb?.lotes ?? (store?.tablas.Lotes ?? []).filter((l) => (l.kg_saldo ?? 0) > 0.05);
    return ordenarPor(filas, 'id_lote');
  }, [catalogosDb, store]);
  const orgPorId = useMemo(() => new Map(organizaciones.map((o) => [o.id_organizacion, o])), [organizaciones]);
  const lotePorId = useMemo(() => new Map(lotes.map((l) => [l.id_lote, l])), [lotes]);

  const idEntregaPrev = useMemo(() => siguienteId(
    'ENT', 5, (store?.tablas.Entregas ?? []).map((e) => e.id_entrega),
  ), [store]);
  const maxDet = useMemo(() => {
    let max = 0;
    for (const d of store?.tablas.Detalle_entregas ?? []) {
      const m = String(d.id_detalle ?? '').match(/^DET-(\d+)$/);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return max;
  }, [store]);
  const idDetallePrev = (i) => `DET-${String(maxDet + i + 1).padStart(6, '0')}`;

  const org = orgPorId.get(orgId);
  const totalKg = useMemo(() => lineas.reduce((s, l) => s + aNum(l.kg), 0), [lineas]);

  const setL = (key, campo, valor) =>
    setLineas((xs) => xs.map((l) => (l.key === key ? { ...l, [campo]: valor } : l)));
  const agregarLinea = () => {
    seq.current += 1;
    setLineas((xs) => [...xs, nuevaLinea(seq.current)]);
  };
  const quitarLinea = (key) => setLineas((xs) => (xs.length > 1 ? xs.filter((l) => l.key !== key) : xs));

  const mostrarToast = (tipo, texto) => {
    clearTimeout(timerToast.current);
    setToast({ tipo, texto });
    timerToast.current = setTimeout(() => setToast(null), 4200);
  };

  const validar = () => {
    const e = {};
    if (!orgId) e.org = 'Selecciona la organización receptora.';
    else if (!orgPorId.has(orgId)) e.org = 'La organización no existe en el catálogo.';
    if (!fechaEntrega) e.fecha = 'Indica la fecha de entrega.';
    const compLimpio = comprobante.trim();
    if (compLimpio && (store?.tablas.Entregas ?? []).some((x) => x.numero_comprobante === compLimpio))
      e.comprobante = `El comprobante ${compLimpio} ya existe (debe ser único).`;
    const vistos = new Set();
    lineas.forEach((l, i) => {
      const n = `Línea #${i + 1}`;
      if (!l.loteId) e[`${l.key}-lote`] = `${n}: selecciona el lote.`;
      else if (!lotePorId.has(l.loteId)) e[`${l.key}-lote`] = `${n}: el lote no existe o no tiene saldo.`;
      if (!(aNum(l.kg) > 0)) e[`${l.key}-kg`] = `${n}: indica los kg entregados.`;
      else {
        const saldo = lotePorId.get(l.loteId)?.kg_saldo;
        if (saldo != null && aNum(l.kg) - saldo > 0.01)
          e[`${l.key}-kg`] = `${n}: pide ${l.kg} kg pero quedan ${saldo} kg.`;
      }
      if (l.destino && !DESTINOS_USO.includes(l.destino)) e[`${l.key}-destino`] = `${n}: destino no admitido.`;
      if (l.loteId) {
        if (vistos.has(l.loteId)) e[`${l.key}-lote`] = `${n}: lote repetido en esta entrega.`;
        vistos.add(l.loteId);
      }
    });
    return e;
  };

  /* Payload con los nombres de columna de backend/db/schema.sql.
     La cabecera lleva los rollups ya sumados; el servidor los recalcula y manda.
     id_donante/id_producto/raciones/valor los deriva el servidor de cada lote. */
  const construirPayload = () => ({
    entrega: {
      id_entrega: idEntregaPrev,
      fecha_entrega: fechaEntrega,
      id_organizacion: orgId,
      canton: org?.canton ?? null,
      ruta: nulo(ruta),
      responsable_entrega: nulo(responsable),
      cargo_receptor: null,
      numero_comprobante: nulo(comprobante),
      estado_entrega: 'Entregada',
      observaciones: nulo(obs),
    },
    lineas: lineas.map((l, i) => ({
      id_detalle: idDetallePrev(i),
      id_lote: l.loteId,
      kg_entregados: aNum(l.kg),
      unidades_equivalentes: l.unidades === '' ? null : aNum(l.unidades),
      destino_uso: nulo(l.destino),
    })),
  });

  const donantesTocados = () => [...new Set(
    lineas.map((l) => lotePorId.get(l.loteId)?.id_donante).filter(Boolean),
  )];

  const registrar = async () => {
    const e = validar();
    setErrores(e);
    if (Object.keys(e).length > 0) {
      mostrarToast('danger', `Revisa ${Object.keys(e).length} campo(s) obligatorio(s).`);
      return;
    }
    setEnviando(true);
    setImpacto(null);
    try {
      const payload = construirPayload();
      // Sin backend no se guarda: la base es la única fuente.
      await onSubmit(payload);
      const refresco = await recargar();
      setGuardado({ ids: payload.lotes?.map((l) => l.id_lote) ?? payload.lineas.map((l) => l.id_lote), actualizado: refresco.ok });
      await registrarEnBitacora({
        tipo: 'entrega',
        titulo: `Entrega ${payload.entrega.id_entrega} — ${org?.nombre_organizacion ?? orgId}`,
        detalle: `${payload.lineas.length} línea(s), ${totalKg} kg entregados. Guardada en la DB.`,
        origen: 'formulario de entrega → DB',
        datos: { id_entrega: payload.entrega.id_entrega, nLineas: payload.lineas.length, kg: totalKg, guardado: true },
      });
      const donantes = donantesTocados();
      if (donantes.length > 0) {
        setCargandoImpacto(true);
        try {
          setImpacto(await obtenerImpacto(donantes[0]));
        } catch { /* el guardado ya es un hecho; el impacto es lectura accesoria */ }
        finally { setCargandoImpacto(false); }
      }
      mostrarToast(refresco.ok ? 'ok' : 'warn', refresco.ok ? `Entrega ${payload.entrega.id_entrega} guardada. Datos actualizados.` : 'Entrega guardada; no se pudo actualizar la vista. No la registres de nuevo.');
    } catch (err) {
      mostrarToast('danger', err instanceof Error ? err.message : String(err));
    } finally {
      setEnviando(false);
    }
  };

  const limpiar = () => {
    seq.current += 1;
    setOrgId(''); setFechaEntrega(hoyISO()); setComprobante(''); setRuta(''); setResponsable(''); setObs('');
    setLineas([nuevaLinea(seq.current)]);
    setErrores({}); setImpacto(null); setGuardado(null);
  };

  const err = (k) => (errores[k] ? <p className="campo-error" role="alert">{errores[k]}</p> : null);

  return (
    <div className="pila-24">
      <div className="page-head">
        <div className="page-head-texto">
          <p className="eyebrow">Distribución</p>
          <h1 className="page-title">Registrar entrega a organización</h1>
          <p className="page-sub">Cada línea descuenta saldo del lote y alimenta el impacto del benefactor.</p>
        </div>
        <div className="page-acciones">
          <span className="badge badge-neutral" title="De dónde salen organizaciones y lotes de los selectores">
            <span className="badge-punto" />Catálogos: {origenCatalogos}
          </span>
        </div>
      </div>

      {Object.keys(errores).length > 0 && (
        <div className="aviso aviso-danger">
          <Icono nombre="alerta" />
          <div className="aviso-cuerpo">
            <span className="aviso-titulo">Faltan campos obligatorios. </span>
            Revisa las secciones marcadas antes de registrar.
          </div>
        </div>
      )}

      {/* ── 1 · Destino ──────────────────────────────────────────── */}
      <section className="card" aria-labelledby="t-dest">
        <div className="card-head">
          <div><h2 className="card-title" id="t-dest">1 · Organización receptora</h2>
            <p className="card-sub">Una entrega va a exactamente una organización.</p></div>
        </div>
        <div className="card-cuerpo pila-12">
          <div className="form-grid">
            <div className="campo">
              <label className="campo-label" htmlFor="org">Organización receptora *</label>
              <select id="org" className="select" value={orgId} aria-invalid={!!errores.org}
                onChange={(ev) => setOrgId(ev.target.value)}>
                <option value="">Seleccionar…</option>
                {organizaciones.map((o) => (
                  <option key={o.id_organizacion} value={o.id_organizacion}>
                    {o.nombre_organizacion ?? o.id_organizacion} · {o.id_organizacion}
                  </option>
                ))}
              </select>
              {err('org')}
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="f-ent">Fecha de entrega *</label>
              <input id="f-ent" type="date" className="input" value={fechaEntrega} aria-invalid={!!errores.fecha}
                onChange={(ev) => setFechaEntrega(ev.target.value)} />
              {err('fecha')}
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="comp">Número de comprobante</label>
              <input id="comp" type="text" className="input" placeholder="Ej. COMP-2026-0101"
                value={comprobante} aria-invalid={!!errores.comprobante}
                onChange={(ev) => setComprobante(ev.target.value)} />
              {err('comprobante')}
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="ruta">Ruta logística</label>
              <input id="ruta" type="text" className="input" placeholder="Ej. Ruta norte"
                value={ruta} onChange={(ev) => setRuta(ev.target.value)} />
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="resp">Responsable de entrega</label>
              <input id="resp" type="text" className="input" placeholder="Equipo responsable"
                value={responsable} onChange={(ev) => setResponsable(ev.target.value)} />
            </div>
          </div>
          <div className="campo">
            <label className="campo-label" htmlFor="obs-gen">Observaciones</label>
            <textarea id="obs-gen" className="textarea" placeholder="Notas sobre la entrega…"
              value={obs} onChange={(ev) => setObs(ev.target.value)} />
          </div>
          {org && (
            <div className="defs">
              <div><p className="def-label">Cantón</p><p className="def-valor">{org.canton ?? '—'}</p></div>
              <div><p className="def-label">ID previsto entrega</p><p className="def-valor">{idEntregaPrev}</p></div>
            </div>
          )}
        </div>
      </section>

      {/* ── 2 · Líneas ───────────────────────────────────────────── */}
      <section aria-labelledby="t-lineas" className="pila-16">
        <div className="entre">
          <div>
            <p className="eyebrow">Sección 2 · Líneas de entrega</p>
            <h2 id="t-lineas" style={{ fontSize: '1.2rem' }}>Qué lotes salen de bodega</h2>
          </div>
          <button type="button" className="btn btn-sec btn-sm" onClick={agregarLinea}>
            <Icono nombre="mas" /> Agregar otra línea
          </button>
        </div>

        {lineas.map((l, i) => {
          const lote = lotePorId.get(l.loteId);
          return (
            <article key={l.key} className="card">
              <div className="card-head">
                <h3 className="card-title">Línea #{i + 1}{lote ? ` · ${lote.id_lote}` : ''}</h3>
                <button type="button" className="btn btn-fantasma btn-sm" aria-label={`Eliminar línea ${i + 1}`}
                  disabled={lineas.length === 1} onClick={() => quitarLinea(l.key)}>
                  <Icono nombre="cerrar" /> Eliminar
                </button>
              </div>
              <div className="card-cuerpo pila-12">
                <div className="form-grid">
                  <div className="campo">
                    <label className="campo-label" htmlFor={`lote-${l.key}`}>Lote (con saldo) *</label>
                    <select id={`lote-${l.key}`} className="select" value={l.loteId}
                      aria-invalid={!!errores[`${l.key}-lote`]}
                      onChange={(ev) => setL(l.key, 'loteId', ev.target.value)}>
                      <option value="">Seleccionar…</option>
                      {lotes.map((x) => (
                        <option key={x.id_lote} value={x.id_lote}>
                          {x.id_lote} · saldo {x.kg_saldo} kg
                        </option>
                      ))}
                    </select>
                    {err(`${l.key}-lote`)}
                  </div>
                  <div className="campo">
                    <label className="campo-label" htmlFor={`kg-${l.key}`}>Kg entregados *</label>
                    <input id={`kg-${l.key}`} type="number" min="0" step="0.1" className="input" placeholder="Ej. 25"
                      value={l.kg} aria-invalid={!!errores[`${l.key}-kg`]}
                      onChange={(ev) => setL(l.key, 'kg', ev.target.value)} />
                    {err(`${l.key}-kg`)}
                  </div>
                  <div className="campo">
                    <label className="campo-label" htmlFor={`dest-${l.key}`}>Destino de uso</label>
                    <select id={`dest-${l.key}`} className="select" value={l.destino}
                      onChange={(ev) => setL(l.key, 'destino', ev.target.value)}>
                      <option value="">Seleccionar…</option>
                      {DESTINOS_USO.map((d) => <option key={d}>{d}</option>)}
                    </select>
                    {err(`${l.key}-destino`)}
                  </div>
                  <div className="campo">
                    <label className="campo-label" htmlFor={`uni-${l.key}`}>Unidades equivalentes</label>
                    <input id={`uni-${l.key}`} type="number" min="0" step="1" className="input" placeholder="Ej. 50"
                      value={l.unidades} onChange={(ev) => setL(l.key, 'unidades', ev.target.value)} />
                  </div>
                </div>
                {lote && (
                  <div className="defs">
                    <div><p className="def-label">Benefactor</p><p className="def-valor">{lote.id_donante ?? '—'}</p></div>
                    <div><p className="def-label">Producto</p><p className="def-valor">{lote.producto ?? lote.id_producto ?? '—'}</p></div>
                    <div><p className="def-label">Saldo</p><p className="def-valor">{lote.kg_saldo} kg</p></div>
                    <div><p className="def-label">ID previsto línea</p><p className="def-valor">{idDetallePrev(i)}</p></div>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </section>

      {/* ── 3 · Resumen ──────────────────────────────────────────── */}
      <section className="card" aria-labelledby="t-res" aria-live="polite">
        <div className="card-head">
          <div><h2 className="card-title" id="t-res">3 · Resumen de la entrega</h2>
            <p className="card-sub">Se actualiza solo con lo que ya escribiste.</p></div>
        </div>
        <div className="card-cuerpo pila-16">
          <div className="defs">
            <div><p className="def-label">Destino</p><p className="def-valor">{org ? org.nombre_organizacion : '—'}</p></div>
            <div><p className="def-label">Fecha</p><p className="def-valor">{fechaCorta(fechaEntrega)}</p></div>
            <div><p className="def-label">ID previsto</p><p className="def-valor">{idEntregaPrev}</p></div>
          </div>
          <div className="grid-kpi">
            <div className="kpi"><span className="kpi-label">Líneas</span>
              <span className="kpi-valor">{num(lineas.filter((l) => l.loteId).length)}</span></div>
            <div className="kpi"><span className="kpi-label">Kg totales</span>
              <span className="kpi-valor">{kg(totalKg)}<span className="kpi-unidad">kg</span></span></div>
          </div>
        </div>
        <div className="card-pie">El servidor deriva benefactor, producto, raciones y valor de cada lote, y valida saldo y cronología.</div>
      </section>

      <BloqueImpacto impacto={impacto} cargando={cargandoImpacto} />

      {/* ── 4 · Acción ───────────────────────────────────────────── */}
      <div className="fila-wrap">
        <button type="button" className="btn btn-primario btn-lg" disabled={enviando} onClick={registrar}>
          {enviando ? <span className="spinner" aria-hidden="true" /> : <Icono nombre="check" />}
          {enviando ? 'Registrando…' : 'Registrar entrega'}
        </button>
        <button type="button" className="btn btn-sec" disabled={enviando} onClick={limpiar}>
          Limpiar
        </button>
        <span className="txt-xs txt-faint">Guarda en la DB y actualiza los datos.</span>
      </div>

      {guardado && <div className="load-success" role="status"><div><h2>Movimiento guardado</h2><p>{guardado.actualizado ? 'Continúa con la etiqueta QR y confirma los puntos de control.' : 'Recarga los datos para actualizar el recorrido. El movimiento ya está guardado.'}</p><div className="fila-wrap" style={{ marginTop: 10 }}>{guardado.ids.map((id) => <Link key={id} className="btn btn-sec" to={`/trazabilidad/${encodeURIComponent(id)}#checkpoint`}>Ver lote y QR · {id}</Link>)}</div></div><Link className="btn btn-primario" to="/reportes">Ver informes</Link></div>}
      {toast && (
        <div className="toasts" aria-live="polite">
          <div className={`toast ${toast.tipo}`}>
            <Icono nombre={toast.tipo === 'ok' ? 'checkCirculo' : 'alerta'} />
            <span>{toast.texto}</span>
            <button type="button" className="toast-cerrar" aria-label="Cerrar aviso" onClick={() => setToast(null)}>
              <Icono nombre="cerrar" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
