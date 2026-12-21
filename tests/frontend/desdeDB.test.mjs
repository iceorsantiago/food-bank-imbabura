// Adaptador DB→lectura: fechas a Date local, resto intacto.
// Corre con:  node --test tests/frontend/desdeDB.test.mjs

import { strict as assert } from 'node:assert';
import { test } from 'node:test';

const { adaptarDatosDB } = await import('../../src/lib/ingest/desdeDB.js');

const base = () => ({
  donantes: [{ id_donante: 'DON-021', nombre_organizacion: 'Pradera', fecha_alta: '2026-01-15' }],
  productos: [{ id_producto: 'PRO-001', valor_referencial_usd_kg: 2.5 }],
  donaciones: [{ id_donacion: 'REC-1', fecha_recepcion: '2026-03-01', fecha_registro: null }],
  lotes: [{ id_lote: 'LOT-1', fecha_recepcion: '2026-03-01', kg_recibidos: 10 }],
  organizaciones: [],
  entregas: [],
  detalle_entregas: [],
  incidencias: [{ id_incidencia: 'INC-1', id_lote: 'LOT-1', fecha_incidencia: '2026-03-02' }],
  catalogos: [],
  diccionario: [],
  parametros: { kg_por_racion: 0.45 },
});

test('fechas ISO → Date local, nulos intactos', () => {
  const l = adaptarDatosDB(base());
  const d = l.tablas.Donaciones[0].fecha_recepcion;
  assert.ok(d instanceof Date);
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 2);
  assert.equal(d.getDate(), 1);
  assert.equal(l.tablas.Donaciones[0].fecha_registro, null);
  assert.equal(l.tablas.Lotes[0].kg_recibidos, 10);
});

test('claves capitalizadas y hojas sintéticas por tabla', () => {
  const l = adaptarDatosDB(base());
  for (const t of ['Donantes', 'Productos', 'Donaciones', 'Lotes', 'Organizaciones',
    'Entregas', 'Detalle_entregas', 'Incidencias', 'Catalogos', 'Diccionario']) {
    assert.ok(Array.isArray(l.tablas[t]), `falta ${t}`);
  }
  assert.equal(l.hojasReconocidas.length, 10);
  assert.equal(l.hojasDesconocidas.length, 0);
});

test('inyecta unidad_racion desde parametros solo si falta', () => {
  const conParam = adaptarDatosDB(base());
  assert.equal(conParam.tablas.Catalogos[0].catalogo, 'unidad_racion');
  const conHoja = base();
  conHoja.catalogos = [{ catalogo: 'unidad_racion', codigo_o_valor: '0,50', descripcion: 'x' }];
  const l = adaptarDatosDB(conHoja);
  assert.equal(l.tablas.Catalogos.length, 1);
  assert.equal(l.tablas.Catalogos[0].codigo_o_valor, '0,50');
});

test('incidencia formato-DB deriva tipo_entidad/id_entidad', () => {
  const l = adaptarDatosDB(base());
  const i = l.tablas.Incidencias[0];
  assert.equal(i.tipo_entidad, 'Lote');
  assert.equal(i.id_entidad, 'LOT-1');
});
