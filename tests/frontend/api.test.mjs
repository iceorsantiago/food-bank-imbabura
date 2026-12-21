// Contrato de src/lib/api.js con fetch simulado (sin backend).
// Corre con:  node --test tests/frontend/api.test.mjs

import { strict as assert } from 'node:assert';
import { test } from 'node:test';

const api = await import('../../src/lib/api.js');

const llamadas = [];
function simular({ ok = true, status = 200, cuerpo = {} } = {}) {
  globalThis.fetch = async (url, opts) => {
    llamadas.push({ url, opts });
    return { ok, status, json: async () => cuerpo };
  };
}

test('comprobarSalud: true con 200, false sin red', async () => {
  simular({ ok: true });
  assert.equal(await api.comprobarSalud(), true);
  assert.match(llamadas.at(-1).url, /\/api\/salud$/);
  globalThis.fetch = async () => { throw new Error('down'); };
  assert.equal(await api.comprobarSalud(), false);
});

test('obtenerCatalogos: sin tipo no añade query; con tipo la codifica', async () => {
  simular({ cuerpo: { donantes: [], productos: [] } });
  await api.obtenerCatalogos();
  assert.match(llamadas.at(-1).url, /\/api\/catalogos$/);
  await api.obtenerCatalogos('organizaciones,lotes');
  assert.match(llamadas.at(-1).url, /\/api\/catalogos\?tipo=organizaciones%2Clotes$/);
});

test('obtenerCatalogos: lanza el mensaje del servidor', async () => {
  simular({ ok: false, status: 500, cuerpo: { error: 'Falta DATABASE_URL.' } });
  await assert.rejects(api.obtenerCatalogos(), /Falta DATABASE_URL/);
});

test('enviarIngreso: POST JSON y 409 combina error + detalle', async () => {
  simular({ cuerpo: { ok: true, id_donacion: 'REC-0001' } });
  const r = await api.enviarIngreso({ donacion: { id_donacion: 'REC-0001' }, lotes: [] });
  assert.equal(r.id_donacion, 'REC-0001');
  const llamada = llamadas.at(-1);
  assert.equal(llamada.opts.method, 'POST');
  assert.equal(llamada.opts.headers['Content-Type'], 'application/json');
  assert.equal(JSON.parse(llamada.opts.body).donacion.id_donacion, 'REC-0001');
  simular({ ok: false, status: 409, cuerpo: { error: 'ID o acta duplicados.', detalle: 'donaciones_pkey' } });
  await assert.rejects(api.enviarIngreso({}), /ID o acta duplicados\. \(donaciones_pkey\)/);
});

test('enviarEntrega: apunta a /api/entregas', async () => {
  simular({ cuerpo: { ok: true, id_entrega: 'ENT-00001' } });
  const r = await api.enviarEntrega({ entrega: { id_entrega: 'ENT-00001' }, lineas: [] });
  assert.equal(r.id_entrega, 'ENT-00001');
  assert.match(llamadas.at(-1).url, /\/api\/entregas$/);
});

test('obtenerImpacto: codifica el id del donante', async () => {
  simular({ cuerpo: { id_donante: 'DON-001', mensual: [], categorias: [] } });
  const r = await api.obtenerImpacto('DON-001');
  assert.equal(r.id_donante, 'DON-001');
  assert.match(llamadas.at(-1).url, /\/api\/impacto\/DON-001$/);
});

test('iniciarSesion: POST a /api/login con correo y clave', async () => {
  simular({ cuerpo: { token: 't', usuario: { correo: 'a@x.org', rol: 'fundacion' } } });
  const r = await api.iniciarSesion('a@x.org', 'clave-segura-1');
  const llamada = llamadas.at(-1);
  assert.match(llamada.url, /\/api\/login$/);
  assert.equal(JSON.parse(llamada.opts.body).correo, 'a@x.org');
  assert.equal(r.token, 't');
});

test('crearUsuario: envía Bearer cuando hay token', async () => {
  globalThis.sessionStorage = {
    _v: { 'kernel-nutritivo-token': 'tok123' },
    getItem(k) { return this._v[k] ?? null; },
    setItem(k, v) { this._v[k] = v; },
    removeItem(k) { delete this._v[k]; },
  };
  simular({ cuerpo: { ok: true } });
  await api.crearUsuario({ correo: 'b@x.org', rol: 'benefactor' });
  const llamada = llamadas.at(-1);
  assert.match(llamada.url, /\/api\/usuarios$/);
  assert.equal(llamada.opts.headers.Authorization, 'Bearer tok123');
  delete globalThis.sessionStorage;
});

test('obtenerDatos: GET a /api/datos', async () => {
  simular({ cuerpo: { donantes: [], parametros: { kg_por_racion: 0.45 } } });
  const r = await api.obtenerDatos();
  assert.match(llamadas.at(-1).url, /\/api\/datos$/);
  assert.ok(Array.isArray(r.donantes));
});

test('enviarCarga: multipart a /api/carga con Bearer', async () => {
  globalThis.sessionStorage = {
    _v: { 'kernel-nutritivo-token': 'tok123' },
    getItem(k) { return this._v[k] ?? null; },
    setItem(k, v) { this._v[k] = v; },
    removeItem(k) { delete this._v[k]; },
  };
  simular({ cuerpo: { ok: true, conteos: {} } });
  const r = await api.enviarCarga(new Blob(['x']), 'tok123');
  const llamada = llamadas.at(-1);
  assert.match(llamada.url, /\/api\/carga$/);
  assert.equal(llamada.opts.method, 'POST');
  assert.equal(llamada.opts.headers.Authorization, 'Bearer tok123');
  assert.ok(llamada.opts.body instanceof FormData);
  assert.equal(r.ok, true);
  delete globalThis.sessionStorage;
});
