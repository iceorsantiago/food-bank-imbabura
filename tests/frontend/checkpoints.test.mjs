import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { codigoLote, loteDesdeCodigo } from '../../src/lib/trace/qr.js';
import { leerLibro } from '../../src/lib/ingest/parseWorkbook.js';
import { validar } from '../../src/lib/validate/validate.js';
import { construirModelo } from '../../src/lib/model/buildStore.js';
import { construirCadena } from '../../src/lib/trace/chain.js';
import { generarReporte } from '../../src/lib/report/generate.js';

test('La etiqueta QR generada se puede decodificar sin cámara', () => {
  const qr = QRCode.create(codigoLote('LOT-00001'));
  const escala = 8, margen = 4, ancho = (qr.modules.size + margen * 2) * escala;
  const pixels = new Uint8ClampedArray(ancho * ancho * 4).fill(255);
  for (let y = 0; y < ancho; y++) for (let x = 0; x < ancho; x++) {
    const fila = Math.floor(y / escala) - margen, col = Math.floor(x / escala) - margen;
    if (fila >= 0 && col >= 0 && fila < qr.modules.size && col < qr.modules.size && qr.modules.get(fila, col)) {
      const i = (y * ancho + x) * 4; pixels[i] = pixels[i + 1] = pixels[i + 2] = 0;
    }
  }
  const resultado = jsQR(pixels, ancho, ancho);
  assert.equal(loteDesdeCodigo(resultado.data), 'LOT-00001');
  assert.equal(loteDesdeCodigo('https://ajeno.test/LOT-00001'), null);
});

function modelo() {
  const b = fs.readFileSync('data/base_banco_alimentos_imbabura.xlsm');
  const lectura = leerLibro(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), 'prueba.xlsm');
  return construirModelo(lectura, validar(lectura));
}

test('Un checkpoint eleva solo su etapa y viaja al informe del benefactor correcto', async () => {
  const store = modelo();
  const lote = store.tablas.Lotes[0];
  const previo = construirCadena(store, lote.id_lote);
  assert.equal(previo.puntos.find((p) => p.id === 'despacho').evidencia, 'ausente');
  const peticion = { plantilla: 'benefactor', id: lote.id_donante };
  const antes = await generarReporte(store, peticion);
  store.eventos = [{ id_evento: 999, id_lote: lote.id_lote, tipo_evento: 'Salida_bodega', escaneado_en: new Date('2026-09-20T12:00:00Z') }];
  const despues = construirCadena(store, lote.id_lote);
  assert.equal(despues.puntos.find((p) => p.id === 'despacho').evidencia, 'evidenciado');
  assert.equal(despues.puntos.find((p) => p.id === 'almacenamiento').evidencia, 'derivado');
  const reporte = await generarReporte(store, peticion);
  assert.notEqual(reporte.hash, antes.hash);
  assert.equal(reporte.secciones.find((s) => s.id === 'checkpoints').bloques[0].filas.length, 1);
  const otro = store.tablas.Donantes.find((d) => d.id_donante !== lote.id_donante);
  const ajeno = await generarReporte(store, { plantilla: 'benefactor', id: otro.id_donante });
  assert.equal(ajeno.secciones.find((s) => s.id === 'checkpoints').bloques[0].filas.length, 0);
});

test('Un lote sin entregas no presenta asignación y entrega como evidenciadas', () => {
  const store = modelo(); const lote = store.tablas.Lotes[0];
  store.idx.detallesPorLote.set(lote.id_lote, []);
  const cadena = construirCadena(store, lote.id_lote);
  for (const id of ['asignacion', 'entrega', 'beneficiaria']) assert.equal(cadena.puntos.find((p) => p.id === id).evidencia, 'ausente');
});
