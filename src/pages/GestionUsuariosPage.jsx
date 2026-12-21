import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Cabecera, Tarjeta, Aviso } from '../components/ui.jsx';
import { useSesion } from '../state/SesionProvider.jsx';
import { useStore } from '../state/DatosProvider.jsx';
import { esAdministracion } from '../lib/scope/modulos.js';
import { crearUsuario, listarUsuarios } from '../lib/api.js';

/**
 * Gestión de cuentas (solo fundación).
 *
 * Crea cuentas con uno de los 3 roles existentes: fundación (sin sujeto),
 * benefactor (DON-###) u organización (ORG-###). La contraseña se guarda con
 * hash en el backend; aquí nunca se lista.
 */
export function GestionUsuariosPage() {
  const { modulo } = useSesion();
  const store = useStore();
  const esAdmin = esAdministracion(modulo);
  const [usuarios, setUsuarios] = useState([]);
  const [estado, setEstado] = useState('cargando'); // cargando | listo | error
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [form, setForm] = useState({ nombre: '', correo: '', clave: '', rol: 'benefactor', sujeto_id: '' });

  const recargar = async () => {
    setEstado('cargando');
    setError(null);
    try {
      const j = await listarUsuarios();
      setUsuarios(j.usuarios ?? []);
      setEstado('listo');
    } catch (e) {
      // Sin backend no hay cuentas que gestionar.
      setError(e?.message ?? 'No se pudo listar.');
      setEstado('error');
    }
  };

  useEffect(() => { recargar(); }, []);

  if (!esAdmin) return <Navigate to="/" replace />;

  const sujetos = form.rol === 'benefactor'
    ? (store?.tablas.Donantes ?? []).map((d) => ({ id: d.id_donante, nombre: d.nombre_organizacion }))
    : form.rol === 'organizacion'
      ? (store?.tablas.Organizaciones ?? []).map((o) => ({ id: o.id_organizacion, nombre: o.nombre_organizacion }))
      : [];

  const cambiar = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const guardar = async (e) => {
    e.preventDefault();
    setError(null);
    setAviso(null);
    try {
      const datos = {
        nombre: form.nombre.trim(),
        correo: form.correo.trim(),
        clave: form.clave,
        rol: form.rol,
        sujeto_id: form.rol === 'fundacion' ? null : (form.sujeto_id || sujetos[0]?.id || null),
      };
      const j = await crearUsuario(datos);
      setAviso({ tono: 'ok', texto: `Cuenta creada: ${j.usuario.correo} (${j.usuario.rol}).` });
      setForm({ nombre: '', correo: '', clave: '', rol: form.rol, sujeto_id: '' });
      await recargar();
    } catch (err) {
      setError(err?.message ?? 'No se pudo crear.');
    }
  };

  return (
    <div>
      <Cabecera
        titulo="Cuentas y roles"
        subtitulo="Crea cuentas con rol de fundación, benefactor u organización. Solo fundación."
      />
      {aviso ? <Aviso tono={aviso.tono}>{aviso.texto}</Aviso> : null}
      {error ? <Aviso tono="danger">{error}</Aviso> : null}

      <Tarjeta titulo="Nueva cuenta">
        <form className="acceso-form" onSubmit={guardar}>
          <label className="campo">
            <span className="campo-label">Nombre</span>
            <input className="input" value={form.nombre} onChange={cambiar('nombre')} required />
          </label>
          <label className="campo">
            <span className="campo-label">Correo</span>
            <input type="email" className="input" value={form.correo} onChange={cambiar('correo')} required />
          </label>
          <label className="campo">
            <span className="campo-label">Contraseña (mín. 8)</span>
            <input type="password" className="input" value={form.clave} onChange={cambiar('clave')} required minLength={8} autoComplete="new-password" />
          </label>
          <label className="campo">
            <span className="campo-label">Rol</span>
            <select className="select" value={form.rol} onChange={cambiar('rol')}>
              <option value="fundacion">Fundación (acceso total)</option>
              <option value="benefactor">Benefactor (DON-###)</option>
              <option value="organizacion">Organización (ORG-###)</option>
            </select>
          </label>
          {form.rol !== 'fundacion' && sujetos.length ? (
            <label className="campo">
              <span className="campo-label">Sujeto</span>
              <select className="select" value={form.sujeto_id || sujetos[0]?.id || ''} onChange={cambiar('sujeto_id')}>
                {sujetos.map((s) => <option key={s.id} value={s.id}>{s.id} — {s.nombre}</option>)}
              </select>
            </label>
          ) : null}
          <button type="submit" className="btn btn-primario">Crear cuenta</button>
        </form>
      </Tarjeta>

      <Tarjeta titulo={`Cuentas (${usuarios.length})`}>
        {estado === 'cargando' ? <p>Cargando…</p> : (
          <table className="tabla">
            <thead><tr><th>Correo</th><th>Nombre</th><th>Rol</th><th>Sujeto</th></tr></thead>
            <tbody>
              {usuarios.map((u) => (
                <tr key={u.correo}>
                  <td>{u.correo}</td><td>{u.nombre}</td><td>{u.rol}</td><td>{u.sujeto_id ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Tarjeta>
    </div>
  );
}
