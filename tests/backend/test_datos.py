"""GET /api/datos y POST /api/carga con DB simulada (sin Postgres ni pandas).

Corre con:  python3 -m pytest tests/backend/test_datos.py -q
"""

import datetime
import importlib
import io
import sys
import types
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
api_app = importlib.import_module("api.app")


class FakeCursor:
    def __init__(self, db):
        self.db = db
        self._one = None
        self._all = []

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sql, params=None):
        p = list(params or [])
        if "FROM sesiones s JOIN usuarios u" in sql:
            hit = next((u for u in self.db["usuarios"] if u.get("token_sesion") == p[0]), None)
            self._one = dict(hit) if hit else None
            return
        if sql.startswith("SELECT * FROM "):
            tabla = sql.split("FROM ")[1].split()[0].rstrip(";")
            self._all = [dict(r) for r in self.db["tablas"].get(tabla, [])]
            return
        if "FROM parametros_simulacion" in sql:
            self._one = {"valor": Decimal("0.45")}
            return
        self._one = None
        self._all = []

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


def semilla():
    return {
        "usuarios": [
            {"correo": "a@x.org", "nombre": "Admin", "rol": "fundacion",
             "sujeto_id": None, "token_sesion": "tok-admin"},
            {"correo": "b@x.org", "nombre": "B", "rol": "benefactor",
             "sujeto_id": "DON-021", "token_sesion": "tok-b"},
        ],
        "tablas": {
            "donantes": [{"id_donante": "DON-021", "nombre_organizacion": "Pradera"}],
            "productos": [{"id_producto": "PRO-001", "valor_referencial_usd_kg": Decimal("2.5")}],
            "organizaciones": [{"id_organizacion": "ORG-006"}],
            "donaciones": [{"id_donacion": "REC-1", "fecha_recepcion": datetime.date(2026, 3, 1)}],
            "lotes": [{"id_lote": "LOT-1", "kg_recibidos": Decimal("10.000")}],
            "entregas": [],
            "detalle_entregas": [],
            "incidencias": [],
            "catalogos": [{"catalogo": "unidad_racion", "codigo_o_valor": "0,45 kg",
                           "descripcion": "Supuesto"}],
            "diccionario": [{"tabla": "Lotes", "campo": "id_lote", "tipo": "texto",
                             "requerido": "Si", "definicion": "Lote."}],
        },
    }


def h(token):
    return {"Authorization": f"Bearer {token}"}


def archivo(nombre="libro.xlsm"):
    return {"archivo": (io.BytesIO(b"fake"), nombre)}


def sin_pandas(monkeypatch, fake_fn):
    """Evita importar el ETL real (pandas): registra un módulo falso."""
    falso = types.ModuleType("etl.import_from_excel")
    falso.cargar_workbook = fake_fn
    monkeypatch.setitem(sys.modules, "etl.import_from_excel", falso)


# ── GET /api/datos ────────────────────────────────────────────────────

def test_datos_forma_y_serializacion(client, monkeypatch):
    db = semilla()
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    j = client.get("/api/datos").get_json()
    assert set(j) == {"donantes", "productos", "organizaciones", "donaciones", "lotes",
                      "entregas", "detalle_entregas", "incidencias", "catalogos",
                      "diccionario", "parametros", "eventos_trazabilidad"}
    assert j["donaciones"][0]["fecha_recepcion"] == "2026-03-01"  # date → ISO
    assert j["lotes"][0]["kg_recibidos"] == 10.0  # Decimal → float
    assert isinstance(j["productos"][0]["valor_referencial_usd_kg"], float)
    assert j["parametros"] == {"kg_por_racion": 0.45}
    assert j["catalogos"][0]["catalogo"] == "unidad_racion"


def test_datos_sin_sesion_401(anon, monkeypatch):
    """Sin sesión no se entrega ni una fila.

    Antes este endpoint era abierto: el alcance se aplicaba en el cliente, así
    que bastaba abrir /api/datos a mano para llevarse el conjunto entero. El
    recorte por rol se prueba de verdad contra Postgres en
    scripts/verificar-alcance.mjs; aquí solo se guarda la puerta, porque el
    cursor simulado ignora los WHERE.
    """
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(semilla()))
    r = anon.get("/api/datos")
    assert r.status_code == 401
    assert set(r.get_json()) == {"error"}


def test_datos_cuenta_acotada_sin_sujeto_403(client, monkeypatch):
    """Una cuenta de rol acotado sin sujeto asignado no puede ver nada.

    Es un estado imposible de crear desde /api/usuarios, pero si alguien lo
    dejara así en la base, «sin sujeto» no puede degradar a «lo ve todo».
    """
    db = semilla()
    db["usuarios"].append({"correo": "roto@x.org", "nombre": "Roto", "rol": "benefactor",
                           "sujeto_id": None, "token_sesion": "tok-roto"})
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    assert client.get("/api/datos", headers=h("tok-roto")).status_code == 403


def test_datos_sin_dsn_500(client, monkeypatch):
    monkeypatch.setattr(api_app, "DSN", "")
    r = client.get("/api/datos")
    assert r.status_code == 500
    assert "DATABASE_URL" in r.get_json()["error"]


# ── POST /api/carga ───────────────────────────────────────────────────

def test_carga_solo_fundacion(client, anon, monkeypatch):
    db = semilla()
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    sin_pandas(monkeypatch, lambda path, dsn: {})
    assert anon.post("/api/carga", data=archivo(),
                     content_type="multipart/form-data").status_code == 403
    r = client.post("/api/carga", data=archivo(), content_type="multipart/form-data",
                    headers=h("tok-b"))
    assert r.status_code == 403
    assert "fundación" in r.get_json()["error"]


def test_carga_201_y_conteos(client, monkeypatch):
    db = semilla()
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    sin_pandas(monkeypatch, lambda path, dsn: {"donantes": 24, "lotes": 721})
    r = client.post("/api/carga", data=archivo(), content_type="multipart/form-data",
                    headers=h("tok-admin"))
    assert r.status_code == 201, r.get_json()
    assert r.get_json() == {"ok": True, "conteos": {"donantes": 24, "lotes": 721}}


def test_carga_libro_invalido_400(client, monkeypatch):
    db = semilla()
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))

    def rota(path, dsn):
        raise ValueError("Lotes.kg_recibidos != ... for 2 row(s)")

    sin_pandas(monkeypatch, rota)
    r = client.post("/api/carga", data=archivo(), content_type="multipart/form-data",
                    headers=h("tok-admin"))
    assert r.status_code == 400
    assert "validación" in r.get_json()["error"]


def test_carga_sin_archivo_y_extension(client, monkeypatch):
    db = semilla()
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    sin_pandas(monkeypatch, lambda path, dsn: {})
    base = {"content_type": "multipart/form-data", "headers": h("tok-admin")}
    assert client.post("/api/carga", data={}, **base).status_code == 400
    r = client.post("/api/carga", data=archivo("notas.txt"), **base)
    assert r.status_code == 400
    assert "Formato" in r.get_json()["error"]
