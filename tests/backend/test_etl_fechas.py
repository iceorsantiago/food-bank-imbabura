"""to_date del ETL: lo que no es una fecha no puede entrar como si lo fuera.

Corre con:  python3 -m pytest tests/backend/test_etl_fechas.py -q
"""

import datetime
import importlib
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
etl = importlib.import_module("etl.import_from_excel")


def test_serial_de_excel_es_su_fecha():
    """El caso que rompía en silencio.

    pd.Timestamp(46022) devuelve 1970-01-01 porque lee el número como
    nanosegundos. Un libro reexportado desde otra herramienta guarda las fechas
    así, y entraba entero con todas las fechas en la época.
    """
    assert etl.to_date(46023) == datetime.date(2026, 1, 1)
    assert etl.to_date(46023.0) == datetime.date(2026, 1, 1)
    assert etl.to_date(1) == datetime.date(1899, 12, 31)


@pytest.mark.parametrize("v,esperado", [
    ("2026-03-01", datetime.date(2026, 3, 1)),
    ("01/03/2026", datetime.date(2026, 3, 1)),   # dd/mm/aaaa, no mm/dd
    (datetime.date(2026, 3, 1), datetime.date(2026, 3, 1)),
    (datetime.datetime(2026, 3, 1, 14, 30), datetime.date(2026, 3, 1)),
])
def test_formatos_admitidos(v, esperado):
    assert etl.to_date(v) == esperado


@pytest.mark.parametrize("v", [None, "", "   ", float("nan")])
def test_vacios_son_nulos(v):
    assert etl.to_date(v) is None


@pytest.mark.parametrize("v", [0, -5, 500000, "ayer", "no es fecha", True])
def test_lo_ilegible_se_rechaza(v):
    """Falla ruidosamente. /api/carga lo convierte en un 400 con el motivo."""
    with pytest.raises(ValueError):
        etl.to_date(v)
