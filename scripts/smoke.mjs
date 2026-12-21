/* Prueba de humo del pipeline completo, fuera del navegador.
   Verifica que leer → validar → modelar → reportar → exportar funciona
   con el libro real y deja los .xlsx en disco para inspeccionarlos. */
import fs from 'node:fs';
import path from 'node:path';
import { leerLibro } from '../src/lib/ingest/parseWorkbook.js';
import { validar } from '../src/lib/validate/validate.js';
import { construirModelo, buscarPorId } from '../src/lib/model/buildStore.js';
import { construirCadena } from '../src/lib/trace/chain.js';
import { generarReporte, periodoCompleto, periodoSugerido } from '../src/lib/report/generate.js';
import { construirInformeXlsx, construirModeloPowerBI } from '../src/lib/export/toXlsx.js';
import { construirVista } from '../src/lib/scope/policy.js';
import { kg, num, usd, pct } from '../src/lib/format.js';

const SALIDA = process.argv[2] ?? '.';
fs.mkdirSync(SALIDA, { recursive: true });
const ruta = 'data/base_banco_alimentos_imbabura.xlsm';
const buf = fs.readFileSync(ruta);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

console.log('── 1. INGESTA ──────────────────────────────────────────');
let t = Date.now();
const lectura = leerLibro(ab, path.basename(ruta));
console.log(`   ${Date.now() - t} ms · ${lectura.hojasReconocidas.length} hojas reconocidas, ${lectura.hojasDesconocidas.length} ignoradas`);
for (const h of lectura.hojasReconocidas) {
  const falt = h.columnasFaltantes.length ? ` · faltan: ${h.columnasFaltantes.join(',')}` : '';
  const ign = h.columnasIgnoradas.length ? ` · ignoradas: ${h.columnasIgnoradas.join(',')}` : '';
  console.log(`   ${h.hoja.padEnd(18)} ${String(h.filas).padStart(5)} filas${falt}${ign}`);
}

console.log('\n── 2. VALIDACIÓN ───────────────────────────────────────');
t = Date.now();
const acta = validar(lectura);
console.log(`   ${acta.duracionMs} ms · ${acta.comprobaciones.length} comprobaciones · ${acta.errores} errores · ${acta.avisos} avisos · ok=${acta.ok}`);
for (const c of acta.comprobaciones) {
  const m = { ok: 'OK   ', aviso: 'AVISO', error: 'ERROR' }[c.estado];
  console.log(`   [${m}] ${c.titulo}${c.total ? ` — ${c.total} filas` : ''}`);
  if (c.total) for (const a of c.afectadas.slice(0, 2)) console.log(`            · ${a.id}: ${a.detalle}`);
}

console.log('\n── 3. MODELO ───────────────────────────────────────────');
t = Date.now();
const store = construirModelo(lectura, acta);
const g = store.global;
console.log(`   ${store.meta.duracionMs} ms · meses: ${store.meses.join(', ')}`);
console.log(`   kg recibidos ${kg(g.kgRecibidos)} · aceptados ${kg(g.kgAceptados)} · descartados ${kg(g.kgDescartados)} · distribuidos ${kg(g.kgDistribuidos)}`);
console.log(`   valor recuperado ${usd(g.valorRecuperado)} · raciones ${num(g.raciones)} · merma ${pct(g.merma)} · aprovechamiento ${pct(g.aprovechamiento)}`);
console.log(`   ración = ${store.kgPorRacion} kg (del libro) · saldo total ${kg(g.kgSaldo)} · por vencer ${g.lotesPorVencer} lotes/${kg(g.kgPorVencer)} · saldo vencido ${g.lotesSaldoVencido} lotes/${kg(g.kgSaldoVencido)} · incidencias abiertas ${g.incidenciasAbiertas}`);

console.log('\n── 4. TRAZABILIDAD ─────────────────────────────────────');
for (const id of ['LOT-00001', 'ACT-00001', 'RECIBO-00051', 'DON-021']) {
  const cad = construirCadena(store, id);
  if (!cad) { console.log(`   ${id.padEnd(14)} NO RESUELVE`); continue; }
  const T = cad.totales;
  console.log(`   ${id.padEnd(14)} ancla=${cad.ancla.tabla.padEnd(16)} ${T.nBenefactores}ben ${T.nDonaciones}don ${T.nLotes}lot ${T.nLineas}lin ${T.nEntregas}ent ${T.nOrganizaciones}org · ${kg(T.kgEntregados)} kg`);
}

console.log('\n── 5. ALCANCE ──────────────────────────────────────────');
const rango = periodoCompleto(store);
for (const [rol, id] of [['fundacion', null], ['benefactor', 'DON-021'], ['organizacion', 'ORG-006']]) {
  const v = construirVista(store, { rol, id, ...rango });
  console.log(`   ${rol.padEnd(13)} ${String(v.detalles.length).padStart(4)} líneas · ${kg(v.totales.kgEntregados).padStart(12)} kg · ${String(v.totales.nOrganizaciones).padStart(3)} orgs · ${String(v.totales.nBenefactores).padStart(3)} benefactores · oculta ${v.excluido.length} cosas`);
}

console.log('\n── 6. REPORTES ─────────────────────────────────────────');
const don = store.por.donante.get('DON-021');
const casos = [
  { plantilla: 'benefactor', id: 'DON-021', ...periodoSugerido(store, don) },
  { plantilla: 'organizacion', id: 'ORG-006', ...rango },
  { plantilla: 'interno', ...rango },
];
const reportes = [];
for (const c of casos) {
  const r = await generarReporte(store, c);
  reportes.push(r);
  console.log(`   ${r.folio}`);
  console.log(`      ${r.plantilla.label} · ${r.duracionMs} ms · huella ${r.huella}`);
  console.log(`      período: ${r.periodo.etiqueta}`);
  console.log(`      titular: ${r.titular}`);
  console.log(`      secciones: ${r.secciones.map(s => `${s.id}(${s.bloques.reduce((a,b)=>a+(b.filas?.length ?? b.items?.length ?? b.puntos?.length ?? 0),0)})`).join(' ')}`);
  console.log(`      ${r.narrativa[0].replace(/\*\*/g,'').slice(0,150)}…`);
}

// Reproducibilidad de la huella
const otra = await generarReporte(store, casos[0]);
console.log(`   huella reproducible: ${otra.hash === reportes[0].hash ? 'SÍ' : 'NO — ' + otra.huella + ' vs ' + reportes[0].huella}`);

console.log('\n── 7. EXPORTACIÓN ──────────────────────────────────────');
for (const r of reportes) {
  t = Date.now();
  const bufOut = await construirInformeXlsx(r);
  const f = path.join(SALIDA, `informe-${r.folio}.xlsx`);
  fs.writeFileSync(f, Buffer.from(bufOut));
  console.log(`   ${(Date.now()-t+' ms').padStart(7)} · ${(bufOut.byteLength/1024).toFixed(0).padStart(5)} KB · ${f}`);
}
t = Date.now();
const modelo = await construirModeloPowerBI(store);
fs.writeFileSync(path.join(SALIDA, 'modelo-powerbi-completo.xlsx'), Buffer.from(modelo));
console.log(`   ${(Date.now()-t+' ms').padStart(7)} · ${(modelo.byteLength/1024).toFixed(0).padStart(5)} KB · modelo-powerbi-completo.xlsx`);

const vBen = construirVista(store, { rol: 'benefactor', id: 'DON-021', ...rango });
const modeloBen = await construirModeloPowerBI(store, vBen);
fs.writeFileSync(path.join(SALIDA, 'modelo-powerbi-DON-021.xlsx'), Buffer.from(modeloBen));
console.log(`   ${''.padStart(7)} · ${(modeloBen.byteLength/1024).toFixed(0).padStart(5)} KB · modelo-powerbi-DON-021.xlsx (acotado)`);

console.log('\n✅ PIPELINE COMPLETO OK\n');
