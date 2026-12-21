"""Validaciones puras de backend/api/app.py (sin DB).

Corre con:  python3 -m pytest tests/backend/test_api_validacion.py -q
"""

import importlib
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
_mod = importlib.import_module("api.app")
validar_entrega, validar_ingreso = _mod.validar_entrega, _mod.validar_ingreso


def donacion(**kw):
    base = {"id_donacion": "REC-0001", "id_donante": "DON-001",
            "fecha_recepcion": "2026-03-01"}
    base.update(kw)
    return base


def lote(**kw):
    base = {"id_lote": "LOT-00001", "id_producto": "PRO-001",
            "kg_recibidos": 10, "kg_aceptados": 9, "kg_descartados": 1}
    base.update(kw)
    return base


def test_ingreso_valido():
    assert validar_ingreso(donacion(), [lote()], None) is None


def test_ingreso_sin_ids():
    assert validar_ingreso({}, [], None) == "Faltan id_donacion o id_donante."


def test_ingreso_sin_fecha_recepcion():
    d = donacion()
    del d["fecha_recepcion"]
    assert validar_ingreso(d, [lote()], None) == "Falta fecha_recepcion."


def test_ingreso_registro_posterior():
    assert "posterior" in validar_ingreso(
        donacion(fecha_registro="2026-03-05"), [lote()], None)


def test_ingreso_retiro_posterior():
    assert "posterior" in validar_ingreso(
        donacion(fecha_retiro="2026-03-05"), [lote()], None)


def test_ingreso_balance_roto():
    assert "recibidos" in validar_ingreso(donacion(), [lote(kg_descartados=0)], None)


def test_ingreso_kilos_invalidos():
    assert "inválidos" in validar_ingreso(donacion(), [lote(kg_recibidos="nada")], None)


def test_ingreso_incidencia_dos_padres():
    inc = {"id_lote": "LOT-00001", "id_donacion": "REC-0001"}
    assert "un solo padre" in validar_ingreso(donacion(), [lote()], inc)


def test_ingreso_incidencia_sin_padre():
    assert "un solo padre" in validar_ingreso(donacion(), [lote()], {"id_incidencia": "INC-1"})


def entrega(**kw):
    base = {"id_entrega": "ENT-00001", "id_organizacion": "ORG-001",
            "fecha_entrega": "2026-04-01"}
    base.update(kw)
    return base


def linea(**kw):
    base = {"id_detalle": "DET-000001", "id_lote": "LOT-00001", "kg_entregados": 5}
    base.update(kw)
    return base


def test_entrega_valida():
    assert validar_entrega(entrega(), [linea()]) is None


def test_entrega_sin_ids():
    assert validar_entrega({}, []) == "Faltan id_entrega o id_organizacion."


def test_entrega_sin_fecha():
    e = entrega()
    del e["fecha_entrega"]
    assert validar_entrega(e, [linea()]) == "Falta fecha_entrega."


def test_entrega_sin_lineas():
    assert validar_entrega(entrega(), []) == "Incluye al menos una línea."


def test_entrega_detalle_duplicado():
    l2 = linea(id_detalle="DET-000001", id_lote="LOT-00002")
    assert "duplicado" in validar_entrega(entrega(), [linea(), l2])


def test_entrega_destino_invalido():
    assert "destino_uso" in validar_entrega(entrega(), [linea(destino_uso="Bodega")])


def test_entrega_destinos_validos_pasan():
    for d in ("Canasta alimentaria", "Consumo directo", "Preparación comunitaria"):
        assert validar_entrega(entrega(), [linea(destino_uso=d)]) is None
