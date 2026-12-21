// Cableado DB↔frontend: rutas, navegación, compose y env.
// No renderiza React; verifica que las piezas existan y apunten entre sí.
// Corre con:  node --test tests/frontend/cableado.test.mjs

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// fileURLToPath y no .pathname: en Windows .pathname devuelve "/C:/..." y la
// barra inicial hace que todo se resuelva contra la unidad actual ("C:\C:\...").
// El archivo entero fallaba en Windows sin que hubiera nada roto en el código.
const RAIZ = fileURLToPath(new URL('../..', import.meta.url));
const leer = (p) => readFileSync(`${RAIZ}/${p}`, 'utf8');

test('archivos nuevos existen', () => {
  for (const f of [
    'backend/api/app.py', 'backend/requirements.txt', 'backend/Dockerfile',
    'src/lib/api.js', 'src/pages/RegistroEntregaPage.jsx', 'src/components/BloqueImpacto.jsx',
  ]) assert.ok(existsSync(`${RAIZ}/${f}`), `falta ${f}`);
});

test('App: rutas de ingreso y entrega con onSubmit', () => {
  const app = leer('src/App.jsx');
  assert.match(app, /ingesta\/nuevo.*RegistroIngresoPage onSubmit=\{enviarIngreso\}/);
  assert.match(app, /entregas\/nueva.*RegistroEntregaPage onSubmit=\{enviarEntrega\}/);
});

test('Sidebar: enlace Registrar entrega', () => {
  assert.match(leer('src/components/Sidebar.jsx'), /\/entregas\/nueva.*Registrar entrega/);
});

test('Roles: tabla usuarios + ruta /usuarios solo fundación', () => {
  assert.match(leer('backend/db/schema.sql'), /CREATE TABLE usuarios/);
  assert.match(leer('src/App.jsx'), /path="usuarios".*GestionUsuariosPage/);
  assert.match(leer('src/components/Sidebar.jsx'), /\/usuarios.*soloAdmin/);
  assert.match(leer('backend/api/app.py'), /\/api\/login/);
  assert.match(leer('src/pages/SeleccionModuloPage.jsx'), /vienen de la cuenta/);
});

test('Datos desde DB: sin libro empaquetado ni semilla', () => {
  assert.ok(!existsSync(`${RAIZ}/public/data/base_banco_alimentos_imbabura.xlsm`), 'xlsm empaquetado aún existe');
  assert.doesNotMatch(leer('src/state/DatosProvider.jsx'), /leerLibroSemilla/);
  assert.doesNotMatch(leer('src/lib/ingest/parseWorkbook.js'), /leerLibroSemilla/);
  assert.match(leer('src/state/DatosProvider.jsx'), /cargarDesdeDB/);
  assert.match(leer('backend/api/app.py'), /\/api\/datos/);
  assert.match(leer('backend/api/app.py'), /\/api\/carga/);
  assert.match(leer('backend/db/schema.sql'), /CREATE TABLE catalogos/);
  assert.match(leer('backend/db/schema.sql'), /CREATE TABLE diccionario/);
});

test('RegistroEntregaPage: usa catálogos con saldo, BloqueImpacto y bitácora', () => {
  const p = leer('src/pages/RegistroEntregaPage.jsx');
  assert.match(p, /obtenerCatalogos\('organizaciones,lotes'\)/);
  assert.match(p, /<BloqueImpacto impacto=\{impacto\} cargando=\{cargandoImpacto\} \/>/);
  assert.match(p, /formulario de entrega/);
  assert.match(p, /DET-/);
});

test('RegistroIngresoPage: reutiliza BloqueImpacto tras guardar', () => {
  const p = leer('src/pages/RegistroIngresoPage.jsx');
  assert.match(p, /obtenerImpacto\(orgId\)/);
  assert.match(p, /<BloqueImpacto impacto=\{impacto\} cargando=\{cargandoImpacto\} \/>/);
});

test('compose: servicio api contra db con healthcheck', () => {
  const c = leer('backend/docker-compose.yml');
  assert.match(c, /api:/);
  assert.match(c, /8000:8000/);
  assert.match(c, /pg_isready/);
  assert.match(c, /env_file/);
  assert.match(leer('backend/.env.example'), /DATABASE_URL.*@db:5432/);
});

test('compose: up levanta todo (seed + esquema automático)', () => {
  const c = leer('backend/docker-compose.yml');
  assert.match(c, /etl:/);
  assert.match(c, /service_completed_successfully/);
  assert.match(c, /initdb\.d/);
  assert.match(c, /\.\.\/data:\/data:ro/);
});

test('env examples: claves de conexión', () => {
  assert.match(leer('backend/.env.example'), /API_PORT=8000/);
  assert.match(leer('.env.example'), /VITE_API_URL=http:\/\/localhost:8000/);
});

test('requisitos: imagen única sin legacy por servicio', () => {
  assert.ok(existsSync(`${RAIZ}/backend/requirements.txt`), 'falta backend/requirements.txt');
  assert.ok(existsSync(`${RAIZ}/backend/Dockerfile`), 'falta backend/Dockerfile');
  for (const f of ['backend/api/requirements.txt', 'backend/api/Dockerfile', 'backend/etl/requirements.txt']) {
    assert.ok(!existsSync(`${RAIZ}/${f}`), `legacy aún existe: ${f}`);
  }
  const r = leer('backend/requirements.txt');
  assert.match(r, /Flask/);
  assert.match(r, /pandas/);
  assert.doesNotMatch(r, /SQLAlchemy|flask-cors/i);
});
