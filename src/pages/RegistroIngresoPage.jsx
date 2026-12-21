import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icono } from '../components/Icono.jsx';
import { BloqueImpacto } from '../components/BloqueImpacto.jsx';
import { kg, num, usd } from '../lib/format.js';
import { comprobarSalud, obtenerCatalogos, obtenerImpacto } from '../lib/api.js';
import { useDatos } from '../state/DatosProvider.jsx';
import {
  CANALES,
  CENTROS,
  MOTIVOS,
  MOTIVOS_DESCARTE,
  RESPONSABLES,
  RESULTADOS,
  SEVERIDADES,
  TIPOS_INCIDENCIA,
} from './ingresoMocks.js';

/* Formulario de ingesta compatible con backend/db/schema.sql.
   Construye el payload con los nombres de columna de la DB
   ({ donacion, lotes[], incidencia? }) y lo entrega a onSubmit
   (backend/api/app.py). Sin backend responde igual en local:
   solo registra en bitácora. Donantes y productos salen de la DB
   cuando hay conexión y del store como respaldo. */

/* Ordena por nombre para los <select>; vale para filas del store y de la API. */
const ordenarPor = (filas, campo) => [...(filas ?? [])].sort((a, b) =>
  String(a[campo] ?? '').localeCompare(String(b[campo] ?? ''), 'es'));

/* Helpers de fecha sobre strings YYYY-MM-DD del <input type="date"> nativo.
   Se trocea el string a mano: new Date('2026-09-19') es UTC y en Es-Ec
   pinta el día anterior. */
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
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
const nulo = (v) => {
  if (v === '' || v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};
const numNulo = (v) => (v === '' || v === undefined || v === null ? null : aNum(v));
/* Siguiente correlativo PREFIX-#### entre los IDs existentes.
   Preview local: la unicidad real la confirma la DB al conectar. */
// ponytail: MAX+1 en memoria; secuencia en backend cuando exista conexión.
const siguienteId = (prefijo, ancho, ids) => {
  let max = 0;
  for (const id of ids) {
    const m = String(id ?? '').match(new RegExp(`^${prefijo}-(\\d+)$`));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefijo}-${String(max + 1).padStart(ancho, '0')}`;
};

const nuevoAlimento = (seq) => ({
  key: seq,
  productoId: '',
  lote: '',
  caducidad: '',
  kgRecibidos: '',
  unidades: '',
  pesoUnitario: '',
  temp: '',
  tempNA: false,
  ubicacion: '',
  obs: '',
  kgAceptados: '',
  resultado: '',
  motivoDescarte: '',
});

const badgeResultado = (r) =>
  r === 'Apto' ? 'badge-ok' : r === 'Rechazado' ? 'badge-danger' : r ? 'badge-warn' : 'badge-neutral';

const ESTADOS_INCIDENCIA = ['En seguimiento', 'Cerrada'];

export function RegistroIngresoPage({ onSubmit }) {
  const { store, recargar, registrarEnBitacora } = useDatos();
  const seq = useRef(1);
  const timerToast = useRef(null);
  const [orgId, setOrgId] = useState('');
  const [fechaRegistro, setFechaRegistro] = useState(hoyISO);
  const [fechaRecepcion, setFechaRecepcion] = useState(hoyISO);
  const [canal, setCanal] = useState('');
  const [motivo, setMotivo] = useState('');
  const [centro, setCentro] = useState('');
  const [kgDeclarados, setKgDeclarados] = useState('');
  const [acta, setActa] = useState('');
  const [estadoDonacion, setEstadoDonacion] = useState('');
  const [responsable, setResponsable] = useState('');
  const [obs, setObs] = useState('');
  const [fechaRetiro, setFechaRetiro] = useState('');
  const [alimentos, setAlimentos] = useState([nuevoAlimento(0)]);
  const [hayIncidencia, setHayIncidencia] = useState(false);
  const [incidencia, setIncidencia] = useState({
    destino: 'donacion', tipo: '', severidad: '', accion: '', obs: '',
    estado: 'En seguimiento', fecha: hoyISO(), fechaCierre: '',
  });
  const [errores, setErrores] = useState({});
  const [enviando, setEnviando] = useState(false);
  const [toast, setToast] = useState(null);
  const [guardado, setGuardado] = useState(null);
  const [impacto, setImpacto] = useState(null);
  const [cargandoImpacto, setCargandoImpacto] = useState(false);
  // Catálogos desde la DB cuando hay backend; si no, respaldo del store local.
  const [catalogosDb, setCatalogosDb] = useState(null);
  const [origenCatalogos, setOrigenCatalogos] = useState('local');

  useEffect(() => {
    let vivo = true;
    (async () => {
      if (!(await comprobarSalud())) return;
      try {
        const cats = await obtenerCatalogos();
        if (vivo && cats?.donantes?.length && cats?.productos?.length) {
          setCatalogosDb(cats);
          setOrigenCatalogos('DB');
        }
      } catch { /* sin backend: sigue el store local */ }
    })();
    return () => { vivo = false; };
  }, []);

  const donantes = useMemo(() => ordenarPor(
    catalogosDb?.donantes ?? store?.tablas.Donantes, 'nombre_organizacion',
  ), [catalogosDb, store]);
  const productos = useMemo(() => ordenarPor(
    catalogosDb?.productos ?? store?.tablas.Productos, 'producto',
  ), [catalogosDb, store]);
  const donantePorId = useMemo(() => new Map(donantes.map((d) => [d.id_donante, d])), [donantes]);
  const productoPorId = useMemo(() => new Map(productos.map((p) => [p.id_producto, p])), [productos]);

  const idDonacionPrev = useMemo(() => siguienteId(
    'REC', 4, (store?.tablas.Donaciones ?? []).map((d) => d.id_donacion),
  ), [store]);
  const maxLote = useMemo(() => {
    let max = 0;
    for (const l of store?.tablas.Lotes ?? []) {
      const m = String(l.id_lote ?? '').match(/^LOT-(\d+)$/);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return max;
  }, [store]);
  const idLotePrev = (i) => `LOT-${String(maxLote + i + 1).padStart(5, '0')}`;
  const idIncidenciaPrev = useMemo(() => siguienteId(
    'INC', 4, (store?.tablas.Incidencias ?? []).map((i) => i.id_incidencia),
  ), [store]);

  const org = donantePorId.get(orgId);
  const prodDe = (id) => productoPorId.get(id);
  const descartadosDe = (a) => Math.max(0, aNum(a.kgRecibidos) - aNum(a.kgAceptados));

  const setA = (key, campo, valor) =>
    setAlimentos((xs) => xs.map((a) => (a.key === key ? { ...a, [campo]: valor } : a)));
  const agregarAlimento = () => {
    seq.current += 1;
    setAlimentos((xs) => [...xs, nuevoAlimento(seq.current)]);
  };
  const quitarAlimento = (key) => setAlimentos((xs) => (xs.length > 1 ? xs.filter((a) => a.key !== key) : xs));

  const mostrarToast = (tipo, texto) => {
    clearTimeout(timerToast.current);
    setToast({ tipo, texto });
    timerToast.current = setTimeout(() => setToast(null), 4200);
  };

  const totales = useMemo(() => {
    const recibidos = alimentos.reduce((s, a) => s + aNum(a.kgRecibidos), 0);
    const aceptados = alimentos.reduce((s, a) => s + Math.min(aNum(a.kgRecibidos), aNum(a.kgAceptados)), 0);
    return { recibidos, aceptados, descartados: Math.max(0, recibidos - aceptados) };
  }, [alimentos]);

  const validar = () => {
    const e = {};
    if (!orgId) e.org = 'Selecciona la organización donante.';
    else if (!donantePorId.has(orgId)) e.org = 'El donante no existe en el catálogo.';
    if (!fechaRecepcion) e.fecha = 'Indica la fecha de recepción.';
    if (!canal) e.canal = 'Selecciona el canal.';
    if (canal === 'Retiro programado' && !fechaRetiro) e.fechaRetiro = 'Indica la fecha de retiro.';
    if (fechaRetiro && fechaRecepcion && fechaRetiro > fechaRecepcion)
      e.fechaRetiro = 'El retiro no puede ser posterior a la recepción.';
    if (fechaRegistro && fechaRecepcion && fechaRegistro > fechaRecepcion)
      e.fechaRegistro = 'El registro no puede ser posterior a la recepción.';
    if (!centro) e.centro = 'Selecciona el centro de recepción.';
    if (!responsable) e.responsable = 'Selecciona el responsable.';
    const actaLimpia = acta.trim();
    if (actaLimpia && (store?.tablas.Donaciones ?? []).some((d) => d.numero_acta === actaLimpia))
      e.acta = `El acta ${actaLimpia} ya existe (debe ser única).`;
    alimentos.forEach((a, i) => {
      const n = `Alimento #${i + 1}`;
      if (!a.productoId) e[`${a.key}-producto`] = `${n}: selecciona el producto.`;
      else if (!productoPorId.has(a.productoId)) e[`${a.key}-producto`] = `${n}: el producto no existe en el catálogo.`;
      // ponytail: aceptados se valida contra recibidos, no con reglas de negocio.
      if (!(aNum(a.kgRecibidos) > 0)) e[`${a.key}-recibidos`] = `${n}: indica los kg recibidos.`;
      if (a.kgAceptados === '' || aNum(a.kgAceptados) > aNum(a.kgRecibidos))
        e[`${a.key}-aceptados`] = `${n}: aceptados no puede superar lo recibido.`;
      if (!a.resultado) e[`${a.key}-resultado`] = `${n}: selecciona el resultado del control.`;
      else if (!RESULTADOS.includes(a.resultado)) e[`${a.key}-resultado`] = `${n}: resultado no admitido por la DB.`;
      if (descartadosDe(a) > 0 && !a.motivoDescarte) e[`${a.key}-descarte`] = `${n}: indica el motivo de descarte.`;
    });
    if (hayIncidencia) {
      if (!incidencia.tipo) e.incTipo = 'Indica el tipo de incidencia.';
      if (!incidencia.severidad) e.incSev = 'Indica la severidad.';
      if (!incidencia.fecha) e.incFecha = 'Indica la fecha de la incidencia.';
      if (!ESTADOS_INCIDENCIA.includes(incidencia.estado)) e.incEstado = 'Estado no admitido por la DB.';
      if (incidencia.estado === 'Cerrada' && !incidencia.fechaCierre)
        e.incCierre = 'Indica la fecha de cierre.';
      if (incidencia.destino !== 'donacion' && !alimentos.some((a) => `lote:${a.key}` === incidencia.destino))
        e.incDestino = 'El lote de la incidencia ya no existe.';
    }
    return e;
  };

  /* Payload con los nombres de columna de backend/db/schema.sql.
     '' → null (las columnas DB son nulables salvo las NOT NULL del diccionario);
     los rollups (kg_distribuidos, kg_saldo, raciones...) NO se envían:
     los calculan el ETL y las vistas. */
  const construirPayload = () => {
    const donacion = {
      id_donacion: idDonacionPrev,
      id_donante: orgId,
      fecha_registro: fechaRegistro || null,
      fecha_retiro: fechaRetiro || null,
      fecha_recepcion: fechaRecepcion,
      canal: nulo(canal),
      motivo_recuperacion: nulo(motivo),
      centro_recepcion: nulo(centro),
      numero_acta: nulo(acta),
      kg_declarados: numNulo(kgDeclarados),
      estado_donacion: nulo(estadoDonacion),
      responsable_recepcion: nulo(responsable),
      observaciones: nulo(obs),
    };
    const lotes = alimentos.map((a, i) => {
      const p = prodDe(a.productoId);
      const rec = aNum(a.kgRecibidos);
      const ace = Math.min(rec, aNum(a.kgAceptados));
      const desc = Math.max(0, rec - ace);
      const refKg = p?.valor_referencial_usd_kg ?? null;
      return {
        id_lote: idLotePrev(i),
        id_donacion: idDonacionPrev,
        id_donante: orgId,
        fecha_recepcion: fechaRecepcion,
        id_producto: a.productoId,
        categoria: p?.categoria ?? null,
        producto: p?.producto ?? null,
        lote_origen: nulo(a.lote),
        fecha_caducidad_preferente: a.caducidad || null,
        kg_recibidos: rec,
        kg_aceptados: ace,
        kg_descartados: desc,
        motivo_descarte: desc > 0 ? nulo(a.motivoDescarte) : null,
        unidades_recibidas: numNulo(a.unidades),
        peso_unitario_kg: numNulo(a.pesoUnitario),
        temperatura_recepcion_c: a.tempNA ? null : numNulo(a.temp),
        resultado_control_calidad: a.resultado,
        ubicacion_almacenamiento: nulo(a.ubicacion),
        valor_referencial_usd_kg: refKg,
        valor_recuperado_usd: refKg != null ? Math.round(ace * refKg * 1000) / 1000 : null,
        estado_lote: ace > 0 ? 'Disponible' : null,
      };
    });
    let incidenciaFila = null;
    if (hayIncidencia) {
      const esDonacion = incidencia.destino === 'donacion';
      const idxLote = alimentos.findIndex((a) => `lote:${a.key}` === incidencia.destino);
      incidenciaFila = {
        id_incidencia: idIncidenciaPrev,
        id_lote: !esDonacion && idxLote >= 0 ? idLotePrev(idxLote) : null,
        id_donacion: esDonacion ? idDonacionPrev : null,
        id_entrega: null,
        fecha_incidencia: incidencia.fecha || null,
        tipo_incidencia: nulo(incidencia.tipo),
        severidad: incidencia.severidad,
        accion_aplicada: nulo(incidencia.accion),
        estado_incidencia: incidencia.estado,
        fecha_cierre: incidencia.estado === 'Cerrada' ? incidencia.fechaCierre || null : null,
        observaciones: nulo(incidencia.obs),
      };
    }
    return { donacion, lotes, incidencia: incidenciaFila };
  };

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
        tipo: 'ingesta',
        titulo: `Ingreso ${payload.donacion.id_donacion} — ${org?.nombre_organizacion ?? orgId}`,
        detalle: `${payload.lotes.length} lote(s), ${totales.recibidos} kg recibidos. Guardado en la DB.`,
        origen: 'formulario de ingesta → DB',
        datos: {
          id_donacion: payload.donacion.id_donacion,
          id_donante: orgId,
          nLotes: payload.lotes.length,
          kgRecibidos: totales.recibidos,
          kgAceptados: totales.aceptados,
          conIncidencia: payload.incidencia !== null,
          guardado: true,
        },
      });
      mostrarToast(refresco.ok ? 'ok' : 'warn', refresco.ok ? `Ingreso ${payload.donacion.id_donacion} guardado. Datos actualizados.` : 'Ingreso guardado; no se pudo actualizar la vista. No lo registres de nuevo.');
      setCargandoImpacto(true);
      try {
        setImpacto(await obtenerImpacto(orgId));
      } catch { /* lectura accesoria; el guardado ya es un hecho */ }
      finally { setCargandoImpacto(false); }
    } catch (err) {
      mostrarToast('danger', err instanceof Error ? err.message : String(err));
    } finally {
      setEnviando(false);
    }
  };

  const limpiar = () => {
    seq.current += 1;
    setOrgId(''); setFechaRegistro(hoyISO()); setFechaRecepcion(hoyISO()); setCanal(''); setMotivo(''); setCentro('');
    setKgDeclarados(''); setActa(''); setEstadoDonacion(''); setResponsable(''); setObs(''); setFechaRetiro('');
    setAlimentos([nuevoAlimento(seq.current)]);
    setHayIncidencia(false);
    setImpacto(null);
    setGuardado(null);
    setIncidencia({
      destino: 'donacion', tipo: '', severidad: '', accion: '', obs: '',
      estado: 'En seguimiento', fecha: hoyISO(), fechaCierre: '',
    });
    setErrores({});
  };

  const err = (k) => (errores[k] ? <p className="campo-error" role="alert">{errores[k]}</p> : null);

  return (
    <div className="pila-24">
      <div className="page-head">
        <div className="page-head-texto">
          <p className="eyebrow">Ingesta de datos</p>
          <h1 className="page-title">Registrar ingreso de alimentos</h1>
          <p className="page-sub">Registra la información de los alimentos recibidos por la Fundación.</p>
        </div>
        <div className="page-acciones">
          <span className="badge badge-neutral" title="De dónde salen donantes y productos de los selectores">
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

      {/* ── 1 · Organización donante ─────────────────────────────── */}
      <section className="card" aria-labelledby="t-org">
        <div className="card-head">
          <div><h2 className="card-title" id="t-org">1 · Organización donante</h2>
            <p className="card-sub">Quién entregó o donó los alimentos.</p></div>
        </div>
        <div className="card-cuerpo pila-12">
          <div className="form-grid">
            <div className="campo">
              <label className="campo-label" htmlFor="org">Organización donante *</label>
              <select id="org" className="select" value={orgId} aria-invalid={!!errores.org}
                onChange={(e) => setOrgId(e.target.value)}>
                <option value="">Seleccionar…</option>
                {donantes.map((o) => (
                  <option key={o.id_donante} value={o.id_donante}>
                    {o.nombre_organizacion ?? o.id_donante} · {o.id_donante}
                  </option>
                ))}
              </select>
              {err('org')}
            </div>

          </div>
          {org && (
            <div className="defs">
              <div><p className="def-label">Tipo / sector</p><p className="def-valor">{org.tipo_actor}{org.sector ? ` · ${org.sector}` : ''}</p></div>
              <div><p className="def-label">Cantón</p><p className="def-valor">{org.canton ?? '—'}</p></div>
              <div><p className="def-label">ID previsto donación</p><p className="def-valor">{idDonacionPrev}</p></div>
            </div>
          )}
        </div>
      </section>

      {/* ── 2 · Datos del ingreso ────────────────────────────────── */}
      <section className="card" aria-labelledby="t-ingreso">
        <div className="card-head">
          <div><h2 className="card-title" id="t-ingreso">2 · Datos del ingreso</h2>
            <p className="card-sub">Cuándo, dónde y cómo se recibió.</p></div>
        </div>
        <div className="card-cuerpo pila-12">
          <div className="form-grid">
            <div className="campo">
              <label className="campo-label" htmlFor="f-reg">Fecha de registro</label>
              <input id="f-reg" type="date" className="input" value={fechaRegistro} aria-invalid={!!errores.fechaRegistro}
                onChange={(e) => setFechaRegistro(e.target.value)} />
              {err('fechaRegistro')}
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="f-rec">Fecha de recepción *</label>
              <input id="f-rec" type="date" className="input" value={fechaRecepcion} aria-invalid={!!errores.fecha}
                onChange={(e) => setFechaRecepcion(e.target.value)} />
              {err('fecha')}
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="canal">Canal *</label>
              <select id="canal" className="select" value={canal} aria-invalid={!!errores.canal}
                onChange={(e) => setCanal(e.target.value)}>
                <option value="">Seleccionar…</option>
                {CANALES.map((c) => <option key={c}>{c}</option>)}
              </select>
              {err('canal')}
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="motivo">Motivo de recuperación</label>
              <select id="motivo" className="select" value={motivo} onChange={(e) => setMotivo(e.target.value)}>
                <option value="">Seleccionar…</option>
                {MOTIVOS.map((m) => <option key={m}>{m}</option>)}
              </select>
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="centro">Centro de recepción *</label>
              <select id="centro" className="select" value={centro} aria-invalid={!!errores.centro}
                onChange={(e) => setCentro(e.target.value)}>
                <option value="">Seleccionar…</option>
                {CENTROS.map((c) => <option key={c}>{c}</option>)}
              </select>
              {err('centro')}
            </div>
            {canal === 'Retiro programado' && (
              <div className="campo">
                <label className="campo-label" htmlFor="f-ret">Fecha de retiro *</label>
                <input id="f-ret" type="date" className="input" value={fechaRetiro} aria-invalid={!!errores.fechaRetiro}
                  onChange={(e) => setFechaRetiro(e.target.value)} />
                {err('fechaRetiro')}
              </div>
            )}
            <div className="campo">
              <label className="campo-label" htmlFor="kg-dec">Kg declarados por el donante</label>
              <input id="kg-dec" type="number" min="0" step="0.1" className="input" placeholder="Ej. 150"
                value={kgDeclarados} onChange={(e) => setKgDeclarados(e.target.value)} />
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="acta">Número de acta / comprobante</label>
              <input id="acta" type="text" className="input" placeholder="Ej. ACT-2026-0143"
                value={acta} aria-invalid={!!errores.acta}
                onChange={(e) => setActa(e.target.value)} />
              {err('acta')}
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="est-don">Estado de la donación</label>
              <input id="est-don" type="text" className="input" placeholder="Ej. Recibida"
                value={estadoDonacion} onChange={(e) => setEstadoDonacion(e.target.value)} />
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="resp">Responsable de recepción *</label>
              <select id="resp" className="select" value={responsable} aria-invalid={!!errores.responsable}
                onChange={(e) => setResponsable(e.target.value)}>
                <option value="">Seleccionar…</option>
                {RESPONSABLES.map((r) => <option key={r}>{r}</option>)}
              </select>
              {err('responsable')}
            </div>
          </div>
          <div className="campo">
            <label className="campo-label" htmlFor="obs-gen">Observaciones generales</label>
            <textarea id="obs-gen" className="textarea" placeholder="Notas sobre la recepción…"
              value={obs} onChange={(e) => setObs(e.target.value)} />
          </div>
        </div>
      </section>

      {/* ── 3 + 4 · Alimentos + calidad ──────────────────────────── */}
      <section aria-labelledby="t-alimentos" className="pila-16">
        <div className="entre">
          <div>
            <p className="eyebrow">Sección 3 · Alimentos recibidos</p>
            <h2 id="t-alimentos" style={{ fontSize: '1.2rem' }}>Alimentos y control de calidad</h2>
          </div>
          <button type="button" className="btn btn-sec btn-sm" onClick={agregarAlimento}>
            <Icono nombre="mas" /> Agregar otro alimento
          </button>
        </div>

        {alimentos.map((a, i) => {
          const p = prodDe(a.productoId);
          const desc = descartadosDe(a);
          return (
            <article key={a.key} className="card">
              <div className="card-head">
                <div className="fila-wrap">
                  <h3 className="card-title">Alimento #{i + 1}{p ? ` · ${p.producto}` : ''}</h3>
                  {a.resultado && (
                    <span className={`badge ${badgeResultado(a.resultado)}`}>
                      <span className="badge-punto" />{a.resultado}
                    </span>
                  )}
                </div>
                <button type="button" className="btn btn-fantasma btn-sm" aria-label={`Eliminar alimento ${i + 1}`}
                  disabled={alimentos.length === 1} onClick={() => quitarAlimento(a.key)}>
                  <Icono nombre="cerrar" /> Eliminar
                </button>
              </div>
              <div className="card-cuerpo pila-12">
                <div className="form-grid">
                  <div className="campo">
                    <label className="campo-label" htmlFor={`prod-${a.key}`}>Producto *</label>
                    <select id={`prod-${a.key}`} className="select" value={a.productoId}
                      aria-invalid={!!errores[`${a.key}-producto`]}
                      onChange={(e) => setA(a.key, 'productoId', e.target.value)}>
                      <option value="">Seleccionar…</option>
                      {productos.map((x) => <option key={x.id_producto} value={x.id_producto}>{x.producto} · {x.id_producto}</option>)}
                    </select>
                    {err(`${a.key}-producto`)}
                  </div>
                  <div className="campo">
                    <label className="campo-label" htmlFor={`lote-${a.key}`}>Lote de origen</label>
                    <input id={`lote-${a.key}`} type="text" className="input" placeholder="Ej. L-0912"
                      value={a.lote} onChange={(e) => setA(a.key, 'lote', e.target.value)} />
                  </div>
                  <div className="campo">
                    <label className="campo-label" htmlFor={`cad-${a.key}`}>Caducidad / consumo preferente</label>
                    <input id={`cad-${a.key}`} type="date" className="input"
                      value={a.caducidad} onChange={(e) => setA(a.key, 'caducidad', e.target.value)} />
                  </div>
                </div>
                {p && (
                  <div className="defs">
                    <div><p className="def-label">Categoría</p><p className="def-valor">{p.categoria ?? '—'}</p></div>
                    <div><p className="def-label">Almacenamiento</p><p className="def-valor">{p.tipo_almacenamiento ?? '—'}</p></div>
                    <div><p className="def-label">Valor referencial</p><p className="def-valor">{p.valor_referencial_usd_kg != null ? `${usd(p.valor_referencial_usd_kg)}/kg` : '—'}</p></div>
                    <div><p className="def-label">ID previsto lote</p><p className="def-valor">{idLotePrev(i)}</p></div>
                  </div>
                )}
                <div className="form-grid">
                  <div className="campo">
                    <label className="campo-label" htmlFor={`rec-${a.key}`}>Kg recibidos *</label>
                    <input id={`rec-${a.key}`} type="number" min="0" step="0.1" className="input" placeholder="Ej. 75,5"
                      value={a.kgRecibidos} aria-invalid={!!errores[`${a.key}-recibidos`]}
                      onChange={(e) => setA(a.key, 'kgRecibidos', e.target.value)} />
                    {err(`${a.key}-recibidos`)}
                  </div>
                  <div className="campo">
                    <label className="campo-label" htmlFor={`uni-${a.key}`}>Unidades recibidas</label>
                    <input id={`uni-${a.key}`} type="number" min="0" step="1" className="input" placeholder="Ej. 150"
                      value={a.unidades} onChange={(e) => setA(a.key, 'unidades', e.target.value)} />
                  </div>
                  <div className="campo">
                    <label className="campo-label" htmlFor={`pu-${a.key}`}>Peso unitario (kg)</label>
                    <input id={`pu-${a.key}`} type="number" min="0" step="0.01" className="input" placeholder="Ej. 2,46"
                      value={a.pesoUnitario} onChange={(e) => setA(a.key, 'pesoUnitario', e.target.value)} />
                  </div>
                  <div className="campo">
                    <label className="campo-label" htmlFor={`tmp-${a.key}`}>Temperatura de recepción (°C)</label>
                    <input id={`tmp-${a.key}`} type="number" step="0.1" className="input" placeholder="Ej. 18,4"
                      value={a.temp} disabled={a.tempNA}
                      onChange={(e) => setA(a.key, 'temp', e.target.value)} />
                    <label className="check">
                      <input type="checkbox" checked={a.tempNA}
                        onChange={(e) => setA(a.key, 'tempNA', e.target.checked)} />
                      No aplica temperatura
                    </label>
                  </div>
                  <div className="campo">
                    <label className="campo-label" htmlFor={`ubi-${a.key}`}>Ubicación en bodega</label>
                    <input id={`ubi-${a.key}`} type="text" className="input" placeholder="Ej. Cámara fría 2"
                      value={a.ubicacion} onChange={(e) => setA(a.key, 'ubicacion', e.target.value)} />
                  </div>
                </div>
                <div className="campo">
                  <label className="campo-label" htmlFor={`obs-${a.key}`}>Observaciones del alimento</label>
                  <textarea id={`obs-${a.key}`} className="textarea" rows={2} placeholder="Estado del empaque, olor, etc…"
                    value={a.obs} onChange={(e) => setA(a.key, 'obs', e.target.value)} />
                </div>

                <p className="eyebrow">Sección 4 · Control de calidad</p>
                <div className="form-grid">
                  <div className="campo">
                    <label className="campo-label" htmlFor={`ace-${a.key}`}>Kg aceptados *</label>
                    <input id={`ace-${a.key}`} type="number" min="0" step="0.1" className="input"
                      value={a.kgAceptados} aria-invalid={!!errores[`${a.key}-aceptados`]}
                      onChange={(e) => setA(a.key, 'kgAceptados', e.target.value)} />
                    {err(`${a.key}-aceptados`)}
                  </div>
                  <div className="campo">
                    <span className="campo-label">Kg descartados (calculado)</span>
                    <input type="text" className="input" value={desc > 0 ? kg(desc) : '0'} disabled aria-label="Kg descartados calculados" />
                  </div>
                  <div className="campo">
                    <label className="campo-label" htmlFor={`res-${a.key}`}>Resultado del control *</label>
                    <select id={`res-${a.key}`} className="select" value={a.resultado}
                      aria-invalid={!!errores[`${a.key}-resultado`]}
                      onChange={(e) => setA(a.key, 'resultado', e.target.value)}>
                      <option value="">Seleccionar…</option>
                      {RESULTADOS.map((r) => <option key={r}>{r}</option>)}
                    </select>
                    {err(`${a.key}-resultado`)}
                  </div>
                  {desc > 0 && (
                    <div className="campo">
                      <label className="campo-label" htmlFor={`md-${a.key}`}>Motivo de descarte *</label>
                      <select id={`md-${a.key}`} className="select" value={a.motivoDescarte}
                        aria-invalid={!!errores[`${a.key}-descarte`]}
                        onChange={(e) => setA(a.key, 'motivoDescarte', e.target.value)}>
                        <option value="">Seleccionar…</option>
                        {MOTIVOS_DESCARTE.map((m) => <option key={m}>{m}</option>)}
                      </select>
                      {err(`${a.key}-descarte`)}
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* ── 5 · Incidencias ──────────────────────────────────────── */}
      <section className="card" aria-labelledby="t-inc">
        <div className="card-head">
          <div><h2 className="card-title" id="t-inc">5 · Incidencias</h2>
            <p className="card-sub">Opcional. Solo si algo se desvió de lo esperado.</p></div>
          <div className="segmentado" role="group" aria-label="¿Se presentó alguna incidencia?">
            <button type="button" aria-pressed={!hayIncidencia} onClick={() => setHayIncidencia(false)}>No</button>
            <button type="button" aria-pressed={hayIncidencia} onClick={() => setHayIncidencia(true)}>Sí</button>
          </div>
        </div>
        {hayIncidencia && (
          <div className="card-cuerpo pila-12">
            <div className="form-grid">
              <div className="campo">
                <label className="campo-label" htmlFor="inc-dest">¿Sobre qué es la incidencia? *</label>
                <select id="inc-dest" className="select" value={incidencia.destino} aria-invalid={!!errores.incDestino}
                  onChange={(e) => setIncidencia({ ...incidencia, destino: e.target.value })}>
                  <option value="donacion">Esta donación ({idDonacionPrev})</option>
                  {alimentos.map((a, i) => (
                    <option key={a.key} value={`lote:${a.key}`}>Lote #{i + 1} ({idLotePrev(i)})</option>
                  ))}
                </select>
                {err('incDestino')}
              </div>
              <div className="campo">
                <label className="campo-label" htmlFor="inc-tipo">Tipo de incidencia *</label>
                <select id="inc-tipo" className="select" value={incidencia.tipo} aria-invalid={!!errores.incTipo}
                  onChange={(e) => setIncidencia({ ...incidencia, tipo: e.target.value })}>
                  <option value="">Seleccionar…</option>
                  {TIPOS_INCIDENCIA.map((t) => <option key={t}>{t}</option>)}
                </select>
                {err('incTipo')}
              </div>
              <div className="campo">
                <label className="campo-label" htmlFor="inc-sev">Severidad *</label>
                <select id="inc-sev" className="select" value={incidencia.severidad} aria-invalid={!!errores.incSev}
                  onChange={(e) => setIncidencia({ ...incidencia, severidad: e.target.value })}>
                  <option value="">Seleccionar…</option>
                  {SEVERIDADES.map((s) => <option key={s}>{s}</option>)}
                </select>
                {err('incSev')}
              </div>
              <div className="campo">
                <label className="campo-label" htmlFor="inc-fecha">Fecha de la incidencia *</label>
                <input id="inc-fecha" type="date" className="input" value={incidencia.fecha} aria-invalid={!!errores.incFecha}
                  onChange={(e) => setIncidencia({ ...incidencia, fecha: e.target.value })} />
                {err('incFecha')}
              </div>
              <div className="campo">
                <label className="campo-label" htmlFor="inc-est">Estado *</label>
                <select id="inc-est" className="select" value={incidencia.estado} aria-invalid={!!errores.incEstado}
                  onChange={(e) => setIncidencia({ ...incidencia, estado: e.target.value })}>
                  {ESTADOS_INCIDENCIA.map((s) => <option key={s}>{s}</option>)}
                </select>
                {err('incEstado')}
              </div>
              {incidencia.estado === 'Cerrada' && (
                <div className="campo">
                  <label className="campo-label" htmlFor="inc-cierre">Fecha de cierre *</label>
                  <input id="inc-cierre" type="date" className="input" value={incidencia.fechaCierre} aria-invalid={!!errores.incCierre}
                    onChange={(e) => setIncidencia({ ...incidencia, fechaCierre: e.target.value })} />
                  {err('incCierre')}
                </div>
              )}
              <div className="campo">
                <label className="campo-label" htmlFor="inc-acc">Acción aplicada</label>
                <input id="inc-acc" type="text" className="input" placeholder="Ej. Se separó el lote observado"
                  value={incidencia.accion} onChange={(e) => setIncidencia({ ...incidencia, accion: e.target.value })} />
              </div>
            </div>
            <div className="campo">
              <label className="campo-label" htmlFor="inc-obs">Observaciones de la incidencia</label>
              <textarea id="inc-obs" className="textarea" rows={2}
                value={incidencia.obs} onChange={(e) => setIncidencia({ ...incidencia, obs: e.target.value })} />
            </div>
          </div>
        )}
      </section>

      {/* ── 6 · Resumen ──────────────────────────────────────────── */}
      <section className="card" aria-labelledby="t-res" aria-live="polite">
        <div className="card-head">
          <div><h2 className="card-title" id="t-res">6 · Resumen del ingreso</h2>
            <p className="card-sub">Se actualiza solo con lo que ya escribiste.</p></div>
        </div>
        <div className="card-cuerpo pila-16">
          <div className="defs">
            <div><p className="def-label">Organización</p><p className="def-valor">{org ? org.nombre_organizacion : '—'}</p></div>
            <div><p className="def-label">Fecha</p><p className="def-valor">{fechaCorta(fechaRecepcion)}</p></div>
            <div><p className="def-label">ID previsto</p><p className="def-valor">{idDonacionPrev}</p></div>
          </div>
          <div className="grid-kpi">
            <div className="kpi"><span className="kpi-label">Productos</span>
              <span className="kpi-valor">{num(alimentos.filter((a) => a.productoId).length)}</span></div>
            <div className="kpi"><span className="kpi-label">Kg declarados</span>
              <span className="kpi-valor">{kgDeclarados !== '' ? kg(aNum(kgDeclarados)) : '—'}<span className="kpi-unidad">kg</span></span></div>
            <div className="kpi"><span className="kpi-label">Kg recibidos</span>
              <span className="kpi-valor">{kg(totales.recibidos)}<span className="kpi-unidad">kg</span></span></div>
            <div className="kpi"><span className="kpi-label">Kg aceptados</span>
              <span className="kpi-valor">{kg(totales.aceptados)}<span className="kpi-unidad">kg</span></span></div>
            <div className="kpi"><span className="kpi-label">Kg descartados</span>
              <span className="kpi-valor">{kg(totales.descartados)}<span className="kpi-unidad">kg</span></span></div>
            <div className="kpi"><span className="kpi-label">Incidencias</span>
              <span className="kpi-valor">{num(hayIncidencia ? 1 : 0)}</span></div>
          </div>
        </div>
        <div className="card-pie">Los IDs se pre-asignan con el siguiente correlativo (DON/REC/LOT/INC); la base confirma la unicidad al conectar.</div>
      </section>

      <BloqueImpacto impacto={impacto} cargando={cargandoImpacto} />

      {/* ── 7 · Acción ───────────────────────────────────────────── */}
      <div className="fila-wrap">
        <button type="button" className="btn btn-primario btn-lg" disabled={enviando} onClick={registrar}>
          {enviando ? <span className="spinner" aria-hidden="true" /> : <Icono nombre="check" />}
          {enviando ? 'Registrando…' : 'Registrar ingreso'}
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
