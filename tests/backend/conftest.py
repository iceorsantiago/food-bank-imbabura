"""Comparte la app Flask sin necesidad de Postgres real."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))

import importlib

import pytest

flask_app = importlib.import_module("api.app").app  # noqa: E402


#: Token que las FakeCursor de los tests resuelven a un usuario de fundacion.
TOKEN_FUNDACION = "tok-admin"


@pytest.fixture()
def client():
    """Cliente identificado como fundacion.

    Casi toda la API exige sesion, asi que el caso normal de cada test es
    "alguien con permiso hace la llamada". La cabecera va aqui para que los
    tests hablen de lo que prueban y no de autenticacion; los casos sin permiso
    usan el cliente `anon` o mandan su propia cabecera, que pisa a esta.
    """
    flask_app.config["TESTING"] = True
    with flask_app.test_client() as c:
        c.environ_base["HTTP_AUTHORIZATION"] = f"Bearer {TOKEN_FUNDACION}"
        yield c


@pytest.fixture()
def anon():
    """Cliente sin sesion: para comprobar que lo cerrado esta cerrado.

    Sin `with`: dos clientes en el mismo test anidan contextos de peticion y
    Flask aborta al desapilarlos en orden distinto del que los apilo.
    """
    flask_app.config["TESTING"] = True
    return flask_app.test_client()
