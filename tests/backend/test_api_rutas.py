"""Rutas Flask con DB simulada (sin Postgres).

Corre con:  python3 -m pytest tests/backend/test_api_rutas.py -q
"""

import importlib
import re
import sys
from decimal import Decimal
from pathlib import Path

import psycopg2.errors
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
api_app = importlib.import_module("api.app")
flask_app = api_app.app


class FakeCursor:
    """Responde según el SQL; registra los INSERT para aserciones."""

    def __init__(self, db):
        self.db = db
        self.inserts = []
        self._one = None
        self._all = []

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sql, params=None):
        p = (params or [None])[0]
        if "FROM sesiones s JOIN usuarios u" in sql:
            self._one = self.db["usuarios"].get(p)
            return
        if sql.startswith("INSERT"):
            tabla = sql.split()[2]
            self.inserts.append((tabla, params))
            self._one = self._all = None
            if self.db.get("explotar_insert") == tabla:
                raise psycopg2.errors.UniqueViolation("duplicado")
            return
        if "FROM donantes WHERE" in sql or "FROM donantes " in sql and "ORDER" not in sql:
            self._one = (1,) if p in self.db["donantes"] else None
        elif "numero_acta" in sql:
            self._one = (1,) if p in self.db["actas"] else None
        elif "FROM productos WHERE" in sql:
            self._one = (1,) if p in self.db["productos"] else None
        elif "FROM organizaciones WHERE" in sql:
            self._one = (1,) if p in self.db["organizaciones"] else None
        elif "numero_comprobante" in sql:
            self._one = (1,) if p in self.db["comprobantes"] else None
        elif "FROM lotes l WHERE" in sql:
            self._one = self.db["lotes"].get(p)
        elif "FROM donantes ORDER" in sql:
            self._all = [{"id_donante": d, "nombre_organizacion": d} for d in self.db["donantes"]]
        elif "FROM productos ORDER" in sql:
            self._all = [{"id_producto": d, "producto": d, "valor_referencial_usd_kg": "2.5"}
                         for d in self.db["productos"]]
        elif "FROM organizaciones ORDER" in sql:
            self._all = [{"id_organizacion": o, "nombre_organizacion": o, "canton": "Ibarra"}
                         for o in self.db["organizaciones"]]
        elif "v_lotes_saldo_calculado" in sql:
            self._all = [{"id_lote": k, "id_donante": v["id_donante"],
                          "id_producto": v["id_producto"], "categoria": "Granos",
                          "producto": "Maíz", "valor_referencial_usd_kg": "1.2",
                          "kg_saldo": "8.000", "fecha_recepcion": "2026-03-01"}
                         for k, v in self.db["lotes"].items()]
        elif "v_impacto_donante_mensual" in sql:
            self._all = [{"id_donante": p, "donante_nombre": "N",
                          "periodo": "2026-04-01", "kg_entregados_total": Decimal("17.000"),
                          "raciones_estimadas_total": 38,
                          "valor_entregado_usd_total": Decimal("20.400"),
                          "organizaciones_alcanzadas": 1}]
        elif "v_impacto_donante_categoria" in sql:
            self._all = [{"id_donante": p, "donante_nombre": "N", "categoria": "Granos",
                          "kg_entregados_total": Decimal("17.000"),
                          "raciones_estimadas_total": 38,
                          "valor_entregado_usd_total": Decimal("20.400")}]

    def fetchone(self):
        return self._one

    def fetchall(self):
        return self._all


class FakeConn:
    def __init__(self, db):
        self.cur = FakeCursor(db)

    def __enter__(self):
        return self.cur

    def __exit__(self, *a):
        return False

    def cursor(self, cursor_factory=None):
        return self.cur

    def close(self):
        pass


def semilla(**kw):
    db = {"usuarios": {
              "tok-admin": {"correo": "a@x.org", "nombre": "Admin", "rol": "fundacion",
                            "sujeto_id": None},
              "tok-ben": {"correo": "b@x.org", "nombre": "B", "rol": "benefactor",
                          "sujeto_id": "DON-001"},
          },
          "donantes": {"DON-001"}, "productos": {"PRO-001"},
          "organizaciones": {"ORG-001"}, "actas": set(),
          "comprobantes": set(),
          "lotes": {"LOT-00001": {"id_donante": "DON-001", "id_producto": "PRO-001",
                                  "categoria": "Granos", "producto": "Maíz",
                                  "fecha_recepcion": "2026-03-01",
                                  "valor_referencial_usd_kg": "1.2",
                                  "kg_aceptados": "10.000", "ya_distribuido": "2.000"}}}
    db.update(kw)
    return db


@pytest.fixture()
def db(monkeypatch):
    base = semilla()
    conn = FakeConn(base)
    monkeypatch.setattr(api_app, "get_conn", lambda: conn)
    monkeypatch.setattr(api_app, "_conn_prueba", conn, raising=False)
    return base


def inserts():
    return api_app._conn_prueba.cur.inserts


def donacion_valida(**kw):
    base = {"id_donacion": "REC-0001", "id_donante": "DON-001",
            "fecha_recepcion": "2026-03-01"}
    base.update(kw)
    return base


def lote_valido(**kw):
    base = {"id_lote": "LOT-00001", "id_donacion": "REC-0001",
            "id_donante": "DON-001", "fecha_recepcion": "2026-03-01",
            "id_producto": "PRO-001", "kg_recibidos": 10,
            "kg_aceptados": 9, "kg_descartados": 1}
    base.update(kw)
    return base


def entrega_valida(**kw):
    base = {"id_entrega": "ENT-00001", "id_organizacion": "ORG-001",
            "fecha_entrega": "2026-04-01"}
    base.update(kw)
    return base


# ── Sin DB: la API responde JSON, nunca HTML ─────────────────────────────

def test_salud(client):
    assert client.get("/api/salud").get_json() == {"ok": True}


def test_ayuda_lista_rutas(client):
    """La ayuda de / tiene que listar exactamente las rutas que existen.

    Se comparan contra el url_map en vez de contar: un número fijo obliga a
    tocar el test cada vez que se añade un endpoint, y lo que de verdad importa
    no es cuántas hay sino que no se quede ninguna sin anunciar. Los nombres de
    los parámetros se normalizan porque la ayuda escribe <idDonante> donde la
    ruta declara <id_donante>.
    """
    anunciadas = client.get("/").get_json()["rutas"]

    def sin_parametros(ruta):
        return re.sub(r"<[^>]+>", "<>", ruta)

    reales = {
        f"{metodo} {sin_parametros(str(regla))}"
        for regla in flask_app.url_map.iter_rules()
        if regla.endpoint != "static" and str(regla) != "/"
        for metodo in (regla.methods - {"HEAD", "OPTIONS"})
    }
    assert {sin_parametros(r) for r in anunciadas} == reales


def test_sin_dsn_responde_json(client, monkeypatch):
    monkeypatch.setattr(api_app, "DSN", "")
    for metodo, ruta, body in [
        ("get", "/api/catalogos", None),
        ("post", "/api/ingresos", {"donacion": donacion_valida(),
                                   "lotes": [lote_valido()]}),
        ("get", "/api/impacto/DON-001", None),
    ]:
        r = getattr(client, metodo)(ruta, json=body)
        assert r.status_code == 500
        assert "DATABASE_URL" in r.get_json()["error"]


# ── Ingresos con DB simulada ──────────────────────────────────────────────

def test_ingreso_201_e_inserts(client, db):
    r = client.post("/api/ingresos", json={"donacion": donacion_valida(),
                                           "lotes": [lote_valido()]})
    assert r.status_code == 201
    assert r.get_json()["id_donacion"] == "REC-0001"
    assert [t for t, _ in inserts()] == ["donaciones", "lotes"]


def test_ingreso_con_incidencia_inserta_3_tablas(client, db):
    inc = {"id_incidencia": "INC-0001", "id_donacion": "REC-0001",
           "fecha_incidencia": "2026-03-01", "severidad": "Baja",
           "estado_incidencia": "En seguimiento"}
    r = client.post("/api/ingresos", json={"donacion": donacion_valida(),
                                           "lotes": [lote_valido()],
                                           "incidencia": inc})
    assert r.status_code == 201
    assert [t for t, _ in inserts()] == ["donaciones", "lotes", "incidencias"]


def test_ingreso_acta_duplicada_409(client, db):
    db["actas"].add("ACT-1")
    r = client.post("/api/ingresos", json={"donacion": donacion_valida(numero_acta="ACT-1"),
                                           "lotes": [lote_valido()]})
    assert r.status_code == 409
    assert "ACT-1" in r.get_json()["error"]


def test_ingreso_donante_inexistente_400(client, db):
    r = client.post("/api/ingresos", json={"donacion": donacion_valida(id_donante="DON-999"),
                                           "lotes": [lote_valido()]})
    assert r.status_code == 400
    assert "DON-999" in r.get_json()["error"]


def test_ingreso_producto_inexistente_400(client, db):
    r = client.post("/api/ingresos", json={"donacion": donacion_valida(),
                                           "lotes": [lote_valido(id_producto="PRO-999")]})
    assert r.status_code == 400


def test_ingreso_violacion_db_409(client, db):
    db["explotar_insert"] = "donaciones"
    r = client.post("/api/ingresos", json={"donacion": donacion_valida(),
                                           "lotes": [lote_valido()]})
    assert r.status_code == 409
    assert r.get_json()["error"] == "ID o acta duplicados."


# ── Entregas con DB simulada ──────────────────────────────────────────────

def linea_valida(**kw):
    base = {"id_detalle": "DET-000001", "id_lote": "LOT-00001", "kg_entregados": 5}
    base.update(kw)
    return base


def test_entrega_201_deriva_donante_y_rollups(client, db):
    r = client.post("/api/entregas", json={"entrega": entrega_valida(),
                                           "lineas": [linea_valida()]})
    assert r.status_code == 201, r.get_json()
    assert r.get_json() == {"ok": True, "id_entrega": "ENT-00001", "nLineas": 1}
    tablas = [t for t, _ in inserts()]
    assert tablas == ["entregas", "detalle_entregas"]
    cabecera = inserts()[0][1]
    assert cabecera[9] == 5 and cabecera[10] == 11 and cabecera[12] == 6.0  # kg, raciones, valor
    linea = inserts()[1][1]
    assert linea[4] == "DON-001" and linea[5] == "PRO-001"  # derivados del lote
    assert linea[10] == 11 and linea[11] == 6.0  # raciones y valor derivados


def test_entrega_comprobante_duplicado_409(client, db):
    db["comprobantes"].add("COMP-1")
    r = client.post("/api/entregas", json={"entrega": entrega_valida(numero_comprobante="COMP-1"),
                                           "lineas": [linea_valida()]})
    assert r.status_code == 409


def test_entrega_lote_inexistente_400(client, db):
    r = client.post("/api/entregas", json={"entrega": entrega_valida(),
                                           "lineas": [linea_valida(id_lote="LOT-999")]})
    assert r.status_code == 400
    assert "LOT-999" in r.get_json()["error"]


def test_entrega_sin_saldo_400(client, db):
    r = client.post("/api/entregas", json={"entrega": entrega_valida(),
                                           "lineas": [linea_valida(kg_entregados=50)]})
    assert r.status_code == 400
    assert "sin saldo" in r.get_json()["error"]


def test_entrega_anterior_a_recepcion_400(client, db):
    r = client.post("/api/entregas", json={"entrega": entrega_valida(fecha_entrega="2026-01-01"),
                                           "lineas": [linea_valida()]})
    assert r.status_code == 400
    assert "anterior" in r.get_json()["error"]


# ── Catálogos e impacto ───────────────────────────────────────────────────

def test_catalogos_organizaciones_y_lotes(client, db):
    r = client.get("/api/catalogos?tipo=organizaciones,lotes")
    j = r.get_json()
    assert j["organizaciones"][0]["id_organizacion"] == "ORG-001"
    assert j["lotes"][0]["kg_saldo"] == 8.0
    assert isinstance(j["lotes"][0]["valor_referencial_usd_kg"], float)


def test_catalogos_default_donantes_y_productos(client, db):
    j = client.get("/api/catalogos").get_json()
    assert "donantes" in j and "productos" in j
    assert isinstance(j["productos"][0]["valor_referencial_usd_kg"], float)


def test_impacto_mensual_y_categorias(client, db):
    j = client.get("/api/impacto/DON-001").get_json()
    assert j["id_donante"] == "DON-001"
    assert j["mensual"][0]["periodo"] == "2026-04-01"
    assert j["mensual"][0]["kg_entregados_total"] == 17.0
    assert j["categorias"][0]["categoria"] == "Granos"


# ── Escritura: solo la Fundación ──────────────────────────────────────
#
# El cliente esconde /ingesta/nuevo y /entregas/nueva a los roles acotados,
# pero eso solo controla lo que se dibuja. Estos tests comprueban la única
# barrera que un `curl` no puede saltarse: la del endpoint.

def _cuerpo_ingreso():
    return {"donacion": donacion_valida(), "lotes": [lote_valido()]}


def _cuerpo_entrega():
    return {"entrega": entrega_valida(), "lineas": [linea_valida()]}


@pytest.mark.parametrize("ruta,cuerpo", [
    ("/api/ingresos", _cuerpo_ingreso),
    ("/api/entregas", _cuerpo_entrega),
])
def test_escritura_sin_sesion_401_y_sin_insertar(anon, db, ruta, cuerpo):
    r = anon.post(ruta, json=cuerpo())
    assert r.status_code == 401
    assert inserts() == []


@pytest.mark.parametrize("ruta,cuerpo", [
    ("/api/ingresos", _cuerpo_ingreso),
    ("/api/entregas", _cuerpo_entrega),
])
def test_escritura_con_rol_acotado_403_y_sin_insertar(client, db, ruta, cuerpo):
    r = client.post(ruta, json=cuerpo(), headers={"Authorization": "Bearer tok-ben"})
    assert r.status_code == 403
    assert inserts() == []


def test_permiso_se_comprueba_antes_que_el_cuerpo(anon, db):
    """Un cuerpo vacío de un desconocido es 401, no 400.

    Si validáramos primero, los mensajes de validación le irían describiendo el
    esquema a quien no tiene ni sesión.
    """
    assert anon.post("/api/ingresos", json={}).status_code == 401
    assert anon.post("/api/entregas", json={}).status_code == 401
