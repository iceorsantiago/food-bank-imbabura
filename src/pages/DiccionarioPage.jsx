import { useMemo, useState } from 'react';
import { Icono } from '../components/Icono.jsx';
import { Cabecera, Tarjeta, Etiqueta, Tabs } from '../components/ui.jsx';
import { useStore } from '../state/DatosProvider.jsx';
import { TABLAS } from '../lib/ingest/schema.js';
import { normaliza, num } from '../lib/format.js';

/**
 * Diccionario de datos.
 *
 * Publica la definición oficial de cada campo tal como viene del libro de la
 * Fundación, junto a los catálogos de valores admitidos. Un sistema que afirma
 * ser transparente tiene que dejar leer su propio modelo, no solo sus cifras.
 */
export function DiccionarioPage() {
  const store = useStore();
  const [consulta, setConsulta] = useState('');
  const [pestana, setPestana] = useState('campos');

  const definiciones = useMemo(() => {
    // La definición la manda la hoja Diccionario del libro; el esquema del
    // código aporta el tipo y la obligatoriedad con los que se valida.
    const delLibro = new Map(
      store.tablas.Diccionario.map((d) => [`${d.tabla}.${d.campo}`, d]),
    );

    const filas = [];
    for (const [tabla, meta] of Object.entries(TABLAS)) {
      for (const c of meta.campos) {
        const libro = delLibro.get(`${tabla}.${c.campo}`);
        filas.push({
          tabla,
          etiquetaTabla: meta.etiqueta,
          campo: c.campo,
          tipo: c.tipo,
          requerido: Boolean(c.requerido),
          requeridoLibro: libro?.requerido ?? null,
          fk: c.fk ?? null,
          pk: meta.pk === c.campo,
          definicion: libro?.definicion ?? c.def,
          enLibro: Boolean(libro),
        });
      }
    }
    return filas;
  }, [store]);

  const filtradas = useMemo(() => {
    const q = normaliza(consulta);
    if (!q) return definiciones;
    return definiciones.filter((d) =>
      normaliza(d.campo).includes(q)
      || normaliza(d.tabla).includes(q)
      || normaliza(d.definicion).includes(q));
  }, [definiciones, consulta]);

  const porTabla = useMemo(() => {
    const m = new Map();
    for (const d of filtradas) {
      if (!m.has(d.tabla)) m.set(d.tabla, []);
      m.get(d.tabla).push(d);
    }
    return [...m.entries()];
  }, [filtradas]);

  const catalogos = useMemo(() => [...store.catalogo.entries()], [store]);

  return (
    <>
      <Cabecera
        titulo="Diccionario de datos"
        sub={`Las ${num(definiciones.length)} definiciones de campo contra las que se valida cada carga, y los catálogos de valores admitidos.`}
      />

      <div className="pila-16">
        <Tabs
          valor={pestana}
          onCambio={setPestana}
          opciones={[
            { id: 'campos', label: 'Campos', conteo: definiciones.length },
            { id: 'catalogos', label: 'Catálogos', conteo: store.tablas.Catalogos.length },
            { id: 'relaciones', label: 'Relaciones' },
          ]}
        />

        {pestana === 'campos' ? (
          <>
            <div className="buscar-wrap" style={{ maxWidth: 420 }}>
              <Icono nombre="buscar" />
              <input
                className="input input-buscar"
                value={consulta}
                onChange={(e) => setConsulta(e.target.value)}
                placeholder="Buscar campo, tabla o definición…"
                aria-label="Buscar en el diccionario"
                type="search"
              />
            </div>

            {porTabla.length === 0 ? (
              <Tarjeta><p className="txt-sm txt-faint">Sin coincidencias para «{consulta}».</p></Tarjeta>
            ) : (
              porTabla.map(([tabla, campos]) => (
                <Tarjeta
                  key={tabla}
                  titulo={TABLAS[tabla].etiqueta}
                  sub={TABLAS[tabla].descripcion}
                  acciones={<span className="txt-xs txt-faint">{campos.length} campos</span>}
                  sinPadding
                >
                  <div className="tabla-wrap">
                    <table className="tabla">
                      <thead>
                        <tr>
                          <th>Campo</th>
                          <th>Tipo</th>
                          <th>Papel</th>
                          <th>Definición oficial</th>
                        </tr>
                      </thead>
                      <tbody>
                        {campos.map((c) => (
                          <tr key={c.campo}>
                            <td className="mono">{c.campo}</td>
                            <td className="txt-xs txt-faint">{c.tipo}</td>
                            <td>
                              <span className="fila-wrap" style={{ gap: 4 }}>
                                {c.pk ? <Etiqueta tono="accent" valor="clave" punto={false} /> : null}
                                {c.fk ? <Etiqueta tono="info" valor={`→ ${c.fk}`} punto={false} /> : null}
                                {c.requerido && !c.pk ? <Etiqueta tono="warn" valor="requerido" punto={false} /> : null}
                                {!c.pk && !c.fk && !c.requerido ? <span className="txt-faint">—</span> : null}
                              </span>
                            </td>
                            <td className="txt-sm txt-dim">{c.definicion}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Tarjeta>
              ))
            )}
          </>
        ) : null}

        {pestana === 'catalogos' ? (
          <div className="grid-2">
            {catalogos.map(([nombre, valores]) => (
              <Tarjeta key={nombre} titulo={<code>{nombre}</code>} sub={`${valores.length} valores admitidos`}>
                <div className="pila-8">
                  {valores.map((v) => (
                    <div key={v.valor} className="entre" style={{ gap: 12, alignItems: 'flex-start' }}>
                      <Etiqueta valor={v.valor} />
                      <span className="txt-xs txt-dim" style={{ textAlign: 'right' }}>{v.descripcion}</span>
                    </div>
                  ))}
                </div>
              </Tarjeta>
            ))}
          </div>
        ) : null}

        {pestana === 'relaciones' ? (
          <Tarjeta
            titulo="Relaciones del modelo"
            sub="Las claves foráneas que hacen posible recorrer la cadena. La validación comprueba que ninguna apunte al vacío."
            sinPadding
          >
            <div className="tabla-wrap">
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Desde</th>
                    <th>Campo</th>
                    <th>Cardinalidad</th>
                    <th>Hacia</th>
                    <th>Qué permite</th>
                  </tr>
                </thead>
                <tbody>
                  {definiciones.filter((d) => d.fk).map((d) => (
                    <tr key={`${d.tabla}.${d.campo}`}>
                      <td>{TABLAS[d.tabla].etiqueta}</td>
                      <td className="mono">{d.campo}</td>
                      <td className="txt-faint">N → 1</td>
                      <td>{TABLAS[d.fk].etiqueta}</td>
                      <td className="txt-sm txt-dim">{d.definicion}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Tarjeta>
        ) : null}
      </div>
    </>
  );
}
