"""Cuentas con rol + login real (sin Postgres).

Corre con:  python3 -m pytest tests/backend/test_usuarios.py -q
"""

import importlib
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
api_app = importlib.import_module("api.app")

from werkzeug.security import generate_password_hash  # noqa: E402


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
        if sql.startswith("INSERT INTO usuarios"):
            cols = ["correo", "nombre", "rol", "sujeto_id", "hash_clave"]
            fila = dict(zip(cols, p))
            self.db["usuarios"][fila["correo"]] = fila
            self._one = self._all = None
            return
        if sql.startswith("SELECT COUNT(*) AS n FROM usuarios"):
            self._one = {"n": len(self.db["usuarios"])}
            return
        if "FROM sesiones s JOIN usuarios u" in sql:
            correo = self.db["sesiones"].get(p[0])
            hit = self.db["usuarios"].get(correo) if correo else None
            self._one = ({"correo": hit["correo"], "nombre": hit["nombre"],
                           "rol": hit["rol"], "sujeto_id": hit["sujeto_id"]} if hit else None)
            return
        if "FROM usuarios WHERE correo" in sql and "hash_clave" in sql:
            hit = self.db["usuarios"].get(p[0])
            self._one = dict(hit) if hit else None
            return
        if "FROM usuarios WHERE correo" in sql:  # entidad_existe
            self._one = (1,) if p[0] in self.db["usuarios"] else None
            return
        if "FROM usuarios ORDER BY" in sql:
            self._all = [{"correo": u["correo"], "nombre": u["nombre"],
                          "rol": u["rol"], "sujeto_id": u["sujeto_id"]}
                         for u in sorted(self.db["usuarios"].values(), key=lambda x: x["correo"])]
            return
        if "FROM donantes WHERE" in sql:
            self._one = (1,) if p[0] in self.db["donantes"] else None
            return
        if "FROM organizaciones WHERE" in sql:
            self._one = (1,) if p[0] in self.db["organizaciones"] else None
            return
        if sql.startswith("DELETE FROM sesiones WHERE expira_en"):
            self._one = self._all = None
            return
        if sql.startswith("INSERT INTO sesiones"):
            # Se acumulan: varias sesiones vivas por cuenta es justo lo nuevo.
            self.db["sesiones"][p[0]] = p[1]
            self._one = self._all = None
            return
        if sql.startswith("DELETE FROM sesiones WHERE token"):
            self.db["sesiones"].pop(p[0], None)
            self._one = self._all = None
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
    return {"donantes": {"DON-021"}, "organizaciones": {"ORG-006"},
            "usuarios": {}, "sesiones": {}}


def admin(db, token=None):
    db["usuarios"]["admin@bancoalimentos.org"] = {
        "correo": "admin@bancoalimentos.org", "nombre": "Admin",
        "rol": "fundacion", "sujeto_id": None,
        "hash_clave": generate_password_hash("clave-segura-1"),
    }
    if token:
        db["sesiones"][token] = "admin@bancoalimentos.org"


def h(token):
    """Cabecera de sesión. El cliente de conftest trae una por defecto, pero
    estas pruebas necesitan alternar entre varios tokens vivos a la vez."""
    return {"Authorization": f"Bearer {token}"}


def fundacion_token(client, db):
    admin(db)
    r = client.post("/api/login", json={"correo": "admin@bancoalimentos.org", "clave": "clave-segura-1"})
    assert r.status_code == 200, r.get_json()
    return r.get_json()["token"]


def test_validar_usuario_casos():
    v = api_app.validar_usuario
    assert v({"nombre": "A", "correo": "a@x.org", "clave": "12345678",
              "rol": "fundacion", "sujeto_id": None}) is None
    assert "nombre" in v({"nombre": " ", "correo": "a@x.org", "clave": "12345678",
                          "rol": "fundacion", "sujeto_id": None})
    assert "Correo" in v({"nombre": "A", "correo": "mal", "clave": "12345678",
                          "rol": "fundacion", "sujeto_id": None})
    assert "8 caracteres" in v({"nombre": "A", "correo": "a@x.org", "clave": "corta",
                                "rol": "fundacion", "sujeto_id": None})
    assert "Rol" in v({"nombre": "A", "correo": "a@x.org", "clave": "12345678",
                       "rol": "jefe", "sujeto_id": None})
    assert "sujeto" in v({"nombre": "A", "correo": "a@x.org", "clave": "12345678",
                          "rol": "benefactor", "sujeto_id": None})
    assert "sujeto" in v({"nombre": "A", "correo": "a@x.org", "clave": "12345678",
                          "rol": "fundacion", "sujeto_id": "DON-021"})


def test_bootstrap_primer_admin_sin_token(client, monkeypatch):
    db = semilla()
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    r = client.post("/api/usuarios", json={"nombre": "Admin", "correo": "Admin@Bancoalimentos.org",
                                           "clave": "clave-segura-1", "rol": "fundacion"})
    assert r.status_code == 201, r.get_json()
    assert r.get_json()["usuario"]["correo"] == "admin@bancoalimentos.org"
    assert "hash_clave" not in r.get_json()["usuario"]


def test_crear_requiere_fundacion(client, monkeypatch):
    db = semilla()
    admin(db)
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    body = {"nombre": "B", "correo": "b@x.org", "clave": "clave-segura-1",
            "rol": "benefactor", "sujeto_id": "DON-021"}
    assert client.post("/api/usuarios", json=body).status_code == 403
    tok = fundacion_token(client, db)
    r = client.post("/api/usuarios", json=body, headers={"Authorization": f"Bearer {tok}"})
    assert r.status_code == 201, r.get_json()


def test_crear_duplicado_y_sujeto_inexistente(client, monkeypatch):
    db = semilla()
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    tok = fundacion_token(client, db)
    h = {"Authorization": f"Bearer {tok}"}
    ok = {"nombre": "B", "correo": "b@x.org", "clave": "clave-segura-1",
          "rol": "benefactor", "sujeto_id": "DON-021"}
    assert client.post("/api/usuarios", json=ok, headers=h).status_code == 201
    assert client.post("/api/usuarios", json=ok, headers=h).status_code == 409
    malo = dict(ok, correo="c@x.org", sujeto_id="DON-999")
    assert client.post("/api/usuarios", json=malo, headers=h).status_code == 400


def test_login_y_sesion_y_logout(client, monkeypatch):
    db = semilla()
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    tok = fundacion_token(client, db)
    assert client.post("/api/login",
                       json={"correo": "a@x.org", "clave": "nope"}).status_code == 401
    assert client.get("/api/sesion").status_code == 401
    r = client.get("/api/sesion", headers={"Authorization": f"Bearer {tok}"})
    assert r.get_json()["usuario"]["rol"] == "fundacion"
    assert client.post("/api/logout",
                       headers={"Authorization": f"Bearer {tok}"}).status_code == 200
    assert client.get("/api/sesion",
                      headers={"Authorization": f"Bearer {tok}"}).status_code == 401


def test_listar_solo_fundacion(client, monkeypatch):
    db = semilla()
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    tok = fundacion_token(client, db)
    h = {"Authorization": f"Bearer {tok}"}
    client.post("/api/usuarios", json={"nombre": "B", "correo": "b@x.org",
                                       "clave": "clave-segura-1", "rol": "benefactor",
                                       "sujeto_id": "DON-021"}, headers=h)
    r = client.get("/api/usuarios", headers=h)
    assert [u["correo"] for u in r.get_json()["usuarios"]] == ["admin@bancoalimentos.org", "b@x.org"]
    assert all("hash_clave" not in u and "token" not in u
               for u in r.get_json()["usuarios"])
    assert client.get("/api/usuarios").status_code == 403


# ── Sesiones concurrentes ─────────────────────────────────────────────────
#
# El token vivía en una columna de usuarios, una por cuenta, así que cada login
# mataba el anterior. Pasó en vivo: los guiones de verificación entran con la
# cuenta de operaciones y echaron de la aplicación a quien la tenía abierta.
# Delante de un jurado eso es una demostración muerta a media frase.

def test_dos_sesiones_de_la_misma_cuenta_conviven(client, monkeypatch):
    db = semilla()
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    admin(db)

    def entrar():
        r = client.post("/api/login", json={"correo": "admin@bancoalimentos.org",
                                            "clave": "clave-segura-1"})
        assert r.status_code == 200, r.get_json()
        return r.get_json()["token"]

    primera, segunda = entrar(), entrar()
    assert primera != segunda
    assert client.get("/api/sesion", headers=h(primera)).status_code == 200,         "entrar de nuevo no puede echar a quien ya estaba dentro"
    assert client.get("/api/sesion", headers=h(segunda)).status_code == 200


def test_cerrar_una_sesion_no_cierra_las_demas(client, monkeypatch):
    db = semilla()
    monkeypatch.setattr(api_app, "get_conn", lambda: FakeConn(db))
    admin(db)

    def entrar():
        return client.post("/api/login", json={"correo": "admin@bancoalimentos.org",
                                               "clave": "clave-segura-1"}).get_json()["token"]

    se_queda, se_va = entrar(), entrar()
    assert client.post("/api/logout", headers=h(se_va)).status_code == 200
    assert client.get("/api/sesion", headers=h(se_va)).status_code == 401
    assert client.get("/api/sesion", headers=h(se_queda)).status_code == 200,         "cerrar sesión en un dispositivo no debe cerrarla en el resto"
