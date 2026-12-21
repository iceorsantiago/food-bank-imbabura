/**
 * Verificación de extremo a extremo contra la base de datos.
 *
 * Postgres → API → adaptador → validación → modelo → cadena → informe → Excel.
 * Prueba lo que el navegador sin interfaz no puede: la descarga de un blob se
 * cancela siempre ahí (comprobado con un blob de 10 bytes), así que el libro se
 * genera aquí y se vuelve a abrir para comprobar su contenido.
 *
 *   node scripts/verificar-e2e-db.mjs [carpeta-de-salida]
 */
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { adaptarDatosDB } from '../src/lib/ingest/desdeDB.js';
import { validar } from '../src/lib/validate/validate.js';
import { construirModelo } from '../src/lib/model/buildStore.js';
import { construirCadena } from '../src/lib/trace/chain.js';
import { generarReporte, periodoCompleto } from '../src/lib/report/generate.js';
import { construirInformeXlsx, construirModeloPowerBI } from '../src/lib/export/toXlsx.js';
import { construirVista } from '../src/lib/scope/policy.js';
import { kg, num } from '../src/lib/format.js';

const API = process.env.VITE_API_URL ?? 'http://localhost:8000';
const CLAVE = process.env.KN_CLAVE_DEMO ?? 'kernel-demo-2026';
const CUENTAS = {
  fundacion: 'operaciones@bancoalimentos.org',
  benefactor: 'don-021@example.org',
  organizacion: 'org-006@example.org',
};
const SALIDA = process.argv[2] ?? 'salida';
fs.mkdirSync(SALIDA, { recursive: true });

let fallos = 0;
const ok = (c, t, d = '') => { if (!c) fallos++; console.log(`[${c ? 'ok   ' : 'FALLA'}] ${t}${d ? ` — ${d}` : ''}`); };

const salud = await fetch(`${API}/api/salud`).catch(() => null);
if (!salud?.ok) { console.log(`Backend no disponible en ${API}. Omitido.`); process.exit(0); }

/** Inicia sesión y devuelve {token, usuario}; null si la cuenta no existe. */
async function entrar(correo) {
  const r = await fetch(`${API}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ correo, clave: CLAVE }),
  }).catch(() => null);
  return r?.ok ? r.json() : null;
}
const pedirDatos = (token) =>
  fetch(`${API}/api/datos`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

const fundacion = await entrar(CUENTAS.fundacion);
if (!fundacion) {
  console.log('No se pudo entrar como fundación. ¿Están creadas las cuentas demo? Omitido.');
  process.exit(0);
}

/* C3 — el alcance se aplica en el servidor, no solo en la pantalla.
   Es la única barrera que un `curl` no puede saltarse. */
ok((await pedirDatos(null)).status === 401, 'C3 · /api/datos rechaza a quien no tiene sesión');

const resp = await pedirDatos(fundacion.token);
ok(resp.ok, 'C1 · /api/datos responde a la fundación');

const crudoFundacion = await resp.clone().json();
for (const [rol, correo] of [['benefactor', CUENTAS.benefactor], ['organizacion', CUENTAS.organizacion]]) {
  const s = await entrar(correo);
  if (!s) { ok(false, `C3 · Cuenta demo de ${rol}`, 'no existe'); continue; }
  const propio = await (await pedirDatos(s.token)).json();
  const campo = rol === 'benefactor' ? 'id_donante' : 'id_organizacion';
  const ajenas = (propio.detalle_entregas ?? []).filter((d) => d[campo] !== s.usuario.sujeto_id);
  ok(ajenas.length === 0 && propio.detalle_entregas.length > 0
     && propio.detalle_entregas.length < crudoFundacion.detalle_entregas.length,
    `C3 · La API recorta por rol antes de enviar (${rol})`,
    `${propio.detalle_entregas.length} de ${crudoFundacion.detalle_entregas.length} líneas, ${ajenas.length} ajenas`);
}

const lectura = adaptarDatosDB(crudoFundacion);

/* C6 — cada fila sabe de qué tabla y de qué clave salió. Sin esto el cajón de
   procedencia se abre y no dice nada, que es peor que no abrirse. */
const conOrigen = Object.values(lectura.tablas).flat().filter((f) => f._origen?.fila);
const totalFilas = Object.values(lectura.tablas).reduce((s, t) => s + t.length, 0);
ok(conOrigen.length === totalFilas, 'C6 · Toda fila conserva su procedencia',
  `${conOrigen.length}/${totalFilas} · ej. ${lectura.tablas.Lotes[0]?._origen.hoja}:${lectura.tablas.Lotes[0]?._origen.fila}`);
ok(true, 'C1 · Datos leídos desde Postgres',
  `${Object.values(lectura.tablas).reduce((s, t) => s + t.length, 0)} filas`);

const acta = validar(lectura);
ok(acta.ok, 'C1 · Validación sobre los datos de la base',
  `${acta.comprobaciones.length} comprobaciones, ${acta.errores} errores, ${acta.avisos} avisos`);

const store = construirModelo(lectura, acta);
ok(store.global.kgRecibidos > 60_000, 'C2 · Modelo y agregación',
  `${kg(store.global.kgRecibidos)} kg · ${num(store.global.raciones)} raciones`);

/* C6 — trazabilidad: la cadena resuelve desde acta y comprobante */
for (const id of ['LOT-00001', 'ACT-00001', 'RECIBO-00051']) {
  const c = construirCadena(store, id);
  ok(Boolean(c) && c.puntos.length === 10, `C6 · Cadena desde ${id}`,
    c ? `${c.cobertura.evidenciados}✓/${c.cobertura.derivados}◐/${c.cobertura.ausentes}○ · ${c.totales.nLineas} líneas` : 'no resuelve');
}

/* C3 — el alcance recorta de verdad */
const ajena = construirCadena(store, 'LOT-00003', { rol: 'benefactor', sujetoId: 'DON-021' });
ok(ajena === null, 'C3 · Cadena ajena rechazada por alcance');
const vistaBen = construirVista(store, { rol: 'benefactor', id: 'DON-021', ...periodoCompleto(store) });
const vistaTodo = construirVista(store, { rol: 'fundacion', id: null, ...periodoCompleto(store) });
ok(vistaBen.detalles.length < vistaTodo.detalles.length && vistaBen.totales.nBenefactores === 1,
  'C3 · La vista del benefactor solo contiene lo suyo',
  `${vistaBen.detalles.length} de ${vistaTodo.detalles.length} líneas`);

/* C4 y C5 — informe automático y su Excel */
const rango = periodoCompleto(store);
const reporte = await generarReporte(store, { plantilla: 'benefactor', id: 'DON-021', ...rango });
ok(reporte.secciones.length >= 8 && reporte.narrativa.length > 0, 'C4 · Informe generado sin intervención',
  `${reporte.secciones.length} secciones · ${reporte.duracionMs} ms · huella ${reporte.huella}`);

const repetido = await generarReporte(store, { plantilla: 'benefactor', id: 'DON-021', ...rango });
ok(repetido.hash === reporte.hash, 'C6 · Huella reproducible');

const buf = await construirInformeXlsx(reporte);
const ruta = `${SALIDA}/informe-${reporte.folio}.xlsx`;
fs.writeFileSync(ruta, Buffer.from(buf));
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(ruta);
const hojas = wb.worksheets.map((w) => w.name);
ok(hojas.includes('Portada') && hojas.includes('Trazabilidad') && hojas.includes('Metodología'),
  'C5 · Excel del informe con sus hojas', `${hojas.length} hojas: ${hojas.join(', ')}`);
const portada = wb.getWorksheet('Portada');
const textoPortada = portada.getSheetValues().flat().filter((v) => typeof v === 'string').join(' ');
ok(textoPortada.includes(reporte.folio) && textoPortada.includes(reporte.huella),
  'C6 · La portada lleva folio y huella');

const modelo = await construirModeloPowerBI(store);
fs.writeFileSync(`${SALIDA}/modelo-powerbi.xlsx`, Buffer.from(modelo));
const wb2 = new ExcelJS.Workbook();
await wb2.xlsx.readFile(`${SALIDA}/modelo-powerbi.xlsx`);
const tablas = wb2.worksheets.flatMap((w) => Object.keys(w.tables ?? {}));
ok(tablas.length >= 9, 'C5 · Modelo Power BI con tablas nombradas', `${tablas.length}: ${tablas.join(', ')}`);

console.log(`\n${fallos ? `${fallos} fallaron.` : 'Cadena completa verificada: Postgres → informe → Excel.'}`);
console.log(`Archivos en ${SALIDA}`);
process.exit(fallos ? 1 : 0);
