import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icono } from './Icono.jsx';
import { useDatos } from '../state/DatosProvider.jsx';
import { normaliza, recorta } from '../lib/format.js';

/**
 * Buscador universal.
 *
 * En una operación real nadie recuerda en qué pantalla vive un dato: recuerda
 * el número del acta que tiene en la mano. Aquí se pega ese número —de acta,
 * de comprobante, de lote o de organización— y se llega directo a su cadena.
 */

const DESTINOS = [
  { label: 'Panel general', ruta: '/', icono: 'panel' },
  { label: 'Ingesta de datos', ruta: '/ingesta', icono: 'ingesta' },
  { label: 'Generar reportes', ruta: '/reportes', icono: 'reporte' },
  { label: 'Explorador de cadena', ruta: '/trazabilidad', icono: 'traza' },
  { label: 'Bitácora', ruta: '/auditoria', icono: 'auditoria' },
  { label: 'Benefactores', ruta: '/benefactores', icono: 'donacion' },
  { label: 'Organizaciones', ruta: '/organizaciones', icono: 'organizacion' },
  { label: 'Donaciones', ruta: '/donaciones', icono: 'archivo' },
  { label: 'Lotes', ruta: '/lotes', icono: 'lote' },
  { label: 'Entregas', ruta: '/entregas', icono: 'entrega' },
  { label: 'Incidencias', ruta: '/incidencias', icono: 'incidencia' },
  { label: 'Productos', ruta: '/productos', icono: 'producto' },
  { label: 'Alcance por rol', ruta: '/alcance', icono: 'alcance' },
  { label: 'Diccionario de datos', ruta: '/diccionario', icono: 'diccionario' },
  { label: 'Metodología', ruta: '/acerca', icono: 'info' },
];

const MAX_POR_GRUPO = 6;

export function PaletaComandos({ onCerrar }) {
  const [consulta, setConsulta] = useState('');
  const [indice, setIndice] = useState(0);
  const inputRef = useRef(null);
  const listaRef = useRef(null);
  const navigate = useNavigate();
  const { store } = useDatos();

  useEffect(() => { inputRef.current?.focus(); }, []);

  const resultados = useMemo(() => {
    const q = normaliza(consulta);
    const grupos = [];

    const navegacion = q
      ? DESTINOS.filter((d) => normaliza(d.label).includes(q))
      : DESTINOS.slice(0, 5);
    if (navegacion.length) {
      grupos.push({
        titulo: q ? 'Ir a' : 'Accesos rápidos',
        items: navegacion.slice(0, MAX_POR_GRUPO).map((d) => ({
          clave: `nav:${d.ruta}`, label: d.label, icono: d.icono, ruta: d.ruta, sub: 'Pantalla',
        })),
      });
    }

    if (q && store && q.length >= 2) {
      const buscarEn = (filas, campoId, campoTexto, icono, rutaBase, etiqueta, extra) => {
        const hits = [];
        for (const f of filas) {
          if (hits.length >= MAX_POR_GRUPO) break;
          const id = String(f[campoId] ?? '');
          const texto = campoTexto ? String(f[campoTexto] ?? '') : '';
          const alterno = extra ? String(f[extra] ?? '') : '';
          if (normaliza(id).includes(q) || normaliza(texto).includes(q) || (alterno && normaliza(alterno).includes(q))) {
            hits.push({
              clave: `${etiqueta}:${id}`,
              label: texto ? `${id} · ${recorta(texto, 40)}` : id,
              icono,
              ruta: `${rutaBase}${encodeURIComponent(id)}`,
              sub: etiqueta,
            });
          }
        }
        return hits;
      };

      const bloques = [
        ['Lotes', buscarEn(store.tablas.Lotes, 'id_lote', 'producto', 'lote', '/trazabilidad/', 'Lote', 'lote_origen')],
        ['Donaciones', buscarEn(store.tablas.Donaciones, 'id_donacion', 'centro_recepcion', 'archivo', '/trazabilidad/', 'Donación', 'numero_acta')],
        ['Entregas', buscarEn(store.tablas.Entregas, 'id_entrega', 'ruta', 'entrega', '/trazabilidad/', 'Entrega', 'numero_comprobante')],
        ['Benefactores', buscarEn(store.tablas.Donantes, 'id_donante', 'nombre_organizacion', 'donacion', '/benefactores/', 'Benefactor')],
        ['Organizaciones', buscarEn(store.tablas.Organizaciones, 'id_organizacion', 'nombre_organizacion', 'organizacion', '/organizaciones/', 'Organización')],
        ['Productos', buscarEn(store.tablas.Productos, 'id_producto', 'producto', 'producto', '/productos/', 'Producto')],
      ];
      for (const [titulo, items] of bloques) if (items.length) grupos.push({ titulo, items });
    }

    return grupos;
  }, [consulta, store]);

  const planos = useMemo(() => resultados.flatMap((g) => g.items), [resultados]);

  useEffect(() => { setIndice(0); }, [consulta]);

  // Mantiene visible la fila resaltada al navegar con el teclado
  useEffect(() => {
    listaRef.current?.querySelector('.palette-item.activo')?.scrollIntoView({ block: 'nearest' });
  }, [indice]);

  const abrir = (item) => { navigate(item.ruta); onCerrar(); };

  const onTecla = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); onCerrar(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setIndice((i) => Math.min(i + 1, planos.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIndice((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && planos[indice]) { e.preventDefault(); abrir(planos[indice]); }
  };

  let contador = -1;

  return (
    <div
      className="palette-backdrop"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}
    >
      {/* Diálogo modal: el teclado se gestiona en el contenedor para que las
          flechas funcionen mientras el foco sigue en el campo de texto. */}
      <div className="palette" role="dialog" aria-modal="true" aria-label="Buscador universal" onKeyDown={onTecla}>
        <div className="palette-input-wrap">
          <Icono nombre="buscar" />
          <input
            ref={inputRef}
            className="palette-input"
            value={consulta}
            onChange={(e) => setConsulta(e.target.value)}
            placeholder="LOT-00001, ACT-00003, RECIBO-00051, un benefactor…"
            aria-label="Buscar"
            autoComplete="off"
            spellCheck="false"
          />
          <button type="button" className="icon-btn" onClick={onCerrar} aria-label="Cerrar buscador">
            <Icono nombre="cerrar" />
          </button>
        </div>

        <div className="palette-lista" ref={listaRef}>
          {planos.length === 0 ? (
            <div className="vacio">
              <Icono nombre="buscar" tam={26} />
              <p className="vacio-texto">
                Sin coincidencias para «{consulta}». Prueba con un identificador completo o el nombre de una organización.
              </p>
            </div>
          ) : (
            resultados.map((g) => (
              <div key={g.titulo}>
                <p className="palette-grupo eyebrow">{g.titulo}</p>
                {g.items.map((item) => {
                  contador++;
                  const i = contador;
                  return (
                    <button
                      key={item.clave}
                      type="button"
                      className={`palette-item ${i === indice ? 'activo' : ''}`}
                      onMouseEnter={() => setIndice(i)}
                      onClick={() => abrir(item)}
                    >
                      <Icono nombre={item.icono} />
                      <span>{item.label}</span>
                      <span className="palette-item-sub">{item.sub}</span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="palette-pie">
          <span><span className="kbd">↑</span> <span className="kbd">↓</span> moverse</span>
          <span><span className="kbd">↵</span> abrir</span>
          <span><span className="kbd">esc</span> cerrar</span>
        </div>
      </div>
    </div>
  );
}
