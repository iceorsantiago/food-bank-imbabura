import json

import pytest

from ie import catalog, mappings


@pytest.fixture(autouse=True)
def aislar_catalogo(tmp_path, monkeypatch):
    """Cache y pendientes a disco temporal; contadores limpios en cada test."""
    monkeypatch.setattr(catalog, "CACHE_PATH", tmp_path / "cache.json")
    monkeypatch.setattr(catalog, "PENDING_PATH", tmp_path / "pending.json")
    monkeypatch.setattr(catalog, "_cache", None)
    catalog.STATS.clear()
    catalog.UNKNOWN.clear()
    catalog._warned.clear()
    yield
    catalog.STATS.clear()
    catalog.UNKNOWN.clear()


@pytest.fixture(autouse=True)
def aislar_mappings(tmp_path):
    """Los stores leen las semillas reales del repo pero escriben en tmp."""
    seeds = {s: dict(s.data()) for s in (mappings.COLUMNS, mappings.LABELS)}
    for store, seed in seeds.items():
        store.path = tmp_path / f"{store.kind}.json"
        store._data, store._dirty = dict(seed), False
    mappings._logged.clear()
    yield
    for store, seed in seeds.items():
        store.path = mappings.DIR / ("mappings_columnas.json" if store is mappings.COLUMNS
                                     else "mappings_labels.json")
        store._data, store._dirty = seed, False


@pytest.fixture
def store_vacio(tmp_path):
    """Store sin semilla, para probar el aprendizaje desde cero."""
    s = mappings.Store(tmp_path / "s.json", "COLUMN_MAPPING")
    s._data = {}
    return s


def leer(path):
    return json.loads(path.read_text(encoding="utf-8"))
