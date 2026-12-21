/* Compatibilidad ingesta ↔ DB sin conexión: el form construye el payload con
   columnas de backend/db/schema.sql y el modelo acepta incidencias en formato
   workbook (tipo_entidad/id_entidad) y en formato DB (id_lote/id_donacion/id_entrega).
   Falla si el contrato se rompe. */
import assert from 'node:assert/strict';
import { RESULTADOS, SEVERIDADES } from '../src/pages/ingresoMocks.js';
import { validar } from '../src/lib/validate/validate.js';
import { construirModelo } from '../src/lib/model/buildStore.js';

// 1. Enums del form == CHECKs de la DB
assert.deepEqual(RESULTADOS, ['Apto', 'Rechazado']); // lotes.resultado_control_calidad
assert.deepEqual(SEVERIDADES, ['Baja', 'Media', 'Alta']); // incidencias.severidad

// 2. Modelo mínimo con una incidencia en cada formato
const lectura = {
  archivo: { nombre: 'test', bytes: 0, hojas: [], leidoEn: new Date() },
  hojasReconocidas: [],
  hojasDesconocidas: [],
  tablas: {
    Donantes: [{ id_donante: 'DON-001' }],
    Productos: [{ id_producto: 'PRO-001' }],
    Donaciones: [{ id_donacion: 'REC-0001', id_donante: 'DON-001' }],
    Lotes: [{ id_lote: 'LOT-00001', id_donacion: 'REC-0001' }],
    Organizaciones: [],
    Entregas: [{ id_entrega: 'ENT-00001', id_organizacion: 'ORG-001' }],
    Detalle_entregas: [],
    Incidencias: [
      { id_incidencia: 'INC-0001', tipo_entidad: 'Lote', id_entidad: 'LOT-00001' }, // workbook
      { id_incidencia: 'INC-0002', id_lote: null, id_donacion: 'REC-0001', id_entrega: null }, // DB/form
    ],
  },
};
const acta = validar(lectura);
const chk = acta.comprobaciones.find((c) => c.id === 'integridad.incidencias');
assert.equal(chk.total, 0, `incidencias válidas marcadas: ${JSON.stringify(chk.afectadas)}`);

const store = construirModelo(lectura, acta);
const vieja = store.por.incidencia.get('INC-0001');
assert.equal(vieja.id_lote, 'LOT-00001'); // workbook -> triple DB
const nueva = store.por.incidencia.get('INC-0002');
assert.equal(nueva.tipo_entidad, 'Donación'); // triple DB -> par workbook
assert.equal(nueva.id_entidad, 'REC-0001');
assert.equal(store.idx.incidenciasPorEntidad.get('LOT-00001').length, 1);
assert.equal(store.idx.incidenciasPorEntidad.get('REC-0001').length, 1);

// 3. Triple inválido (dos padres) se marca
const mala = structuredClone(lectura);
mala.tablas.Incidencias = [
  { id_incidencia: 'INC-009', id_lote: 'LOT-00001', id_donacion: 'REC-0001', id_entrega: null },
];
const actaMala = validar(mala);
assert.ok(actaMala.comprobaciones.find((c) => c.id === 'integridad.incidencias').total > 0);

console.log('✅ ingesta ↔ DB: enums, normalización dual y validación OK');
