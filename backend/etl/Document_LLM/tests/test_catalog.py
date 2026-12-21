import json

import pytest

from ie import catalog as cat
from ie.catalog import (CATALOG_FIELDS, STATS, add_pending, enrich_from_product_catalog, pipeline_metrics,
                        learn_unknown_products, find_product, metrics, normalize_product_name, pending)
from ie.schema import FIELDS, META, NAN, normalize
from ie.unknowns import Unknowns

CAT = {
    "leche_entera": {
        "producto_canonico": "Leche entera",
        "aliases": ["leche", "leche de vaca"],
        "categoria": "Lácteos", "tipo_almacenamiento": "Refrigerado", "unidad_base": "kg",
        "vida_util_referencial_dias": 10, "observacion_alergenos": "Contiene leche",
        "condicion_almacenamiento": "Mantener refrigerado entre 2 y 6 °C",
        "valor_referencial_usd_kg": {"value": 1.55, "currency": "USD", "unit": "kg",
                                     "reference_date": None, "source": "hoja Productos"},
    },
    "arroz_blanco": {
        "producto_canonico": "Arroz blanco",
        "aliases": ["arroz", "arroz pilado"],
        "categoria": "Granos y cereales", "tipo_almacenamiento": "Seco", "unidad_base": "kg",
        "vida_util_referencial_dias": 365, "observacion_alergenos": NAN,
        "condicion_almacenamiento": "Mantener en lugar seco y fresco",
    },
}


def item(**kw):
    base = {k: NAN for k in FIELDS}
    base["metadatos_proveedor"] = {k: NAN for k in META}
    return {**base, **kw}


# ------------------------------------------------------------------ normalización
@pytest.mark.parametrize("crudo, esperado", [
    ("  LECHE   ENTERA ", "leche entera"),     # espacios duplicados
    ("Arroz-Blanco", "arroz blanco"),          # guiones
    ("arroz_blanco", "arroz blanco"),          # underscores
    ("Fréjol", "frejol"),                      # tildes
    ("Leche entera.", "leche entera"),         # puntuación irrelevante
    ("Yogurt Natural 1 L", "yogurt natural 1 l"),  # conserva tamaño/variedad
    ("Chocolate 70%", "chocolate 70%"),        # conserva porcentajes
])
def test_normalize_product_name(crudo, esperado):
    assert normalize_product_name(crudo) == esperado


# ------------------------------------------------------------------ búsqueda
def test_1_coincidencia_exacta():
    assert find_product("Leche entera", CAT) == ("leche_entera", "catalog_exact", 1.0)


def test_2_alias_exacto():
    assert find_product("leche de vaca", CAT) == ("leche_entera", "catalog_alias", 1.0)
    assert find_product("arroz pilado", CAT)[0] == "arroz_blanco"


def test_3_mayusculas_minusculas():
    assert find_product("LECHE ENTERA", CAT)[0] == "leche_entera"


def test_4_tildes():
    assert find_product("Lechè entèra", CAT)[0] == "leche_entera"


def test_5_espacios_y_plural():
    assert find_product("  Leche   entera  ", CAT)[0] == "leche_entera"
    assert find_product("Arroz blancos", CAT)[0] == "arroz_blanco"


def test_6_fuzzy_confiable():
    key, method, conf = find_product("Leche enter", CAT)
    assert (key, method) == ("leche_entera", "catalog_fuzzy") and conf >= 0.94


def test_7_fuzzy_ambiguo_no_decide():
    key, method, conf = find_product("Leche ente", CAT)
    assert key is None and method == "ambiguous"
    assert cat.AMBIGUOUS / 100 <= conf < cat.ACCEPT / 100


def test_7b_candidatos_demasiado_cercanos_son_ambiguos():
    gemelos = {"arroz_blanco": CAT["arroz_blanco"],
               "arroz_blando": {**CAT["arroz_blanco"], "producto_canonico": "Arroz blando", "aliases": []}}
    assert find_product("Arroz blynco", gemelos)[1] == "ambiguous"


def test_8_producto_inexistente():
    assert find_product("Taladro percutor", CAT) == (None, "unknown", pytest.approx(0.0, abs=0.6))


def test_alias_repetido_en_dos_productos_es_conflicto(capsys):
    chocado = {**CAT, "leche_deslactosada": {"producto_canonico": "Leche deslactosada", "aliases": ["leche"],
                                             "categoria": "Lácteos"}}
    assert find_product("leche", chocado)[1] == "ambiguous"
    assert "alias ambiguo" in capsys.readouterr().err


# ------------------------------------------------------------------ enriquecimiento
def test_10_11_12_catalogo_rellena_campos_vacios():
    rec, trace = enrich_from_product_catalog(item(producto="Leche entera"), CAT)
    assert rec["vida_util_referencial_dias"] == 10          # 10: vida útil
    assert rec["categoria"] == "Lácteos"                    # 11: categoría
    assert rec["tipo_almacenamiento"] == "Refrigerado"      # 12: almacenamiento
    assert rec["condicion_almacenamiento"] == "Mantener refrigerado entre 2 y 6 °C"
    assert rec["unidad_base"] == "kg" and rec["observacion_alergenos"] == "Contiene leche"
    assert {e["method"] for e in trace} == {"catalog_exact"}
    assert all(e["confidence"] == 1.0 and e["product"] == "Leche entera" for e in trace)


def test_13_no_sobrescribe_valores_del_documento():
    rec, trace = enrich_from_product_catalog(
        item(producto="Leche entera", vida_util_referencial_dias=14, categoria="Bebidas"), CAT)
    assert rec["vida_util_referencial_dias"] == 14 and rec["categoria"] == "Bebidas"
    assert {e["field"] for e in trace} == set(CATALOG_FIELDS) - {"vida_util_referencial_dias", "categoria"}


def test_14_conflicto_documento_catalogo_avisa_pero_conserva(capsys):
    rec, _ = enrich_from_product_catalog(item(producto="Leche entera", vida_util_referencial_dias=15), CAT)
    err = capsys.readouterr().err
    assert rec["vida_util_referencial_dias"] == 15
    assert "WARNING" in err and "vida_util_referencial_dias" in err and STATS["conflicts"] == 1


def test_precio_sin_fecha_no_se_completa():
    rec, _ = enrich_from_product_catalog(item(producto="Leche entera"), CAT)
    assert rec["valor_referencial_usd_kg"] == NAN  # falta reference_date en el catálogo
    fechado = {"leche_entera": {**CAT["leche_entera"],
                                "valor_referencial_usd_kg": {**CAT["leche_entera"]["valor_referencial_usd_kg"],
                                                             "reference_date": "2026-09-01"}}}
    rec, _ = enrich_from_product_catalog(item(producto="Leche entera"), fechado)
    assert rec["valor_referencial_usd_kg"] == 1.55


def test_producto_vacio_no_consulta_catalogo():
    rec, trace = enrich_from_product_catalog(item(), CAT)
    assert trace == [] and STATS["products"] == 0


# ------------------------------------------------------------------ pendientes y fallback
def test_9_producto_desconocido_queda_pendiente():
    enrich_from_product_catalog(item(producto="Yogur natural bebible"), CAT, source_document="archivo_123.pdf")
    [row] = pending()
    assert row == {"raw_product": "Yogur natural bebible", "normalized_product": "yogur natural bebible",
                   "suggested_product": None, "suggested_metadata": {},
                   "source_document": "archivo_123.pdf", "status": "pending_review"}


def test_pendiente_no_se_duplica_ni_toca_el_catalogo_oficial():
    for _ in range(3):
        enrich_from_product_catalog(item(producto="Yogur natural bebible"), CAT)
    assert len(pending()) == 1
    assert "yogur_natural_bebible" not in json.loads(cat.CATALOG_PATH.read_text(encoding="utf-8"))


def test_15_producto_desconocido_usa_openrouter_y_guarda_sugerencia():
    rec, _ = enrich_from_product_catalog(item(producto="Yogur natural bebible"), CAT)
    llamadas = []

    def fake(nombres):
        llamadas.append(nombres)
        return {"Yogur natural bebible": {"categoria": "Lácteos", "tipo_almacenamiento": "Refrigerado",
                                          "vida_util_referencial_dias": 15, "inventado": "x"}}

    learn_unknown_products([rec], enrich=fake)
    assert llamadas == [["Yogur natural bebible"]]
    assert rec["categoria"] == "Lácteos" and rec["vida_util_referencial_dias"] == 15
    assert "inventado" not in rec
    [row] = pending()
    assert row["suggested_product"] == "Yogur natural bebible" and row["status"] == "pending_review"
    assert row["suggested_metadata"]["categoria"] == "Lácteos"
    assert STATS["openrouter_calls"] == 1


def test_16_producto_conocido_no_llama_a_openrouter():
    rec, _ = enrich_from_product_catalog(item(producto="Leche entera"), CAT)

    def boom(nombres):
        raise AssertionError("no debería llamarse a OpenRouter")

    learn_unknown_products([rec], enrich=boom)
    assert STATS["openrouter_calls"] == 0 and pending() == []
    assert "unknown_products=0" in metrics()
    assert "local_resolution_rate=100.0%" in pipeline_metrics()


def test_fallback_agrupa_productos_repetidos_en_una_sola_llamada():
    recs = [enrich_from_product_catalog(item(producto="Yogur natural bebible"), CAT)[0] for _ in range(5)]
    learn_unknown_products(recs, enrich=lambda nombres: {n: {"categoria": "Lácteos"} for n in nombres})
    assert STATS["openrouter_calls"] == 1
    assert all(r["categoria"] == "Lácteos" for r in recs)


# ------------------------------------------------------------------ cache
def test_17_segunda_busqueda_usa_cache():
    assert find_product("Aceite vegetl")[1] == "catalog_fuzzy"  # catálogo real: fuzzy la 1ª vez
    STATS.clear()
    assert find_product("Aceite vegetl") == ("aceite_vegetal", "catalog_cache", 1.0)  # sin fuzzy la 2ª
    assert STATS["cache"] == 1 and STATS["catalog_fuzzy"] == 0
    cat.save_cache()
    assert "aceite vegetl" in json.loads(cat.CACHE_PATH.read_text(encoding="utf-8"))


def test_cache_persiste_y_es_editable():
    cat.CACHE_PATH.write_text('{"leche magica": "arroz"}', encoding="utf-8")
    cat._cache = None
    assert find_product("Leche mágica") == ("arroz", "catalog_cache", 1.0)


# ------------------------------------------------------------------ salida final
def test_18_la_salida_conserva_exactamente_18_campos():
    trace = []
    [out] = normalize([{"producto": "Queso fresco 500 g"}], trace=trace, source="doc.pdf")
    assert list(out) == ["metadatos_proveedor", *FIELDS]
    assert len(out) - 1 + len(out["metadatos_proveedor"]) == 18
    assert out["categoria"] == "Lácteos" and out["vida_util_referencial_dias"] == 10
    assert "_trace" not in out and "producto_canonico" not in out
    metodos = {k: v["method"] for k, v in trace[0]["fields"].items()}
    assert metodos["producto"] == "document" and metodos["categoria"] == "catalog_alias"
    assert metodos["kg_recibidos"] == "missing"


def test_trace_distingue_documento_catalogo_y_calculo():
    trace = []
    normalize([{"producto": "Leche de almendras", "categoria": "Lácteos", "vida_util_referencial_dias": 14}],
              trace=trace)
    campos = trace[0]["fields"]
    assert campos["vida_util_referencial_dias"] == {"field": "vida_util_referencial_dias", "value": 14,
                                                    "method": "document"}
    trace = []
    normalize([{"producto": "Leche de almendras", "categoria": "Lácteos"}], trace=trace)
    assert trace[0]["fields"]["vida_util_referencial_dias"]["method"] == "calculated"  # regla por categoría
    assert trace[0]["fields"]["vida_util_referencial_dias"]["value"] == 10


def test_valor_numerico_equivalente_no_es_conflicto(capsys):
    # _clean deja "10" como 10.0 y el catálogo guarda 10: mismo dato, no hay discrepancia
    enrich_from_product_catalog(item(producto="Leche entera", vida_util_referencial_dias=10.0,
                                     tipo_almacenamiento=" refrigerado "), CAT)
    assert capsys.readouterr().err == "" and STATS["conflicts"] == 0


def test_fallback_caido_no_tumba_la_corrida(capsys):
    rec, _ = enrich_from_product_catalog(item(producto="Yogur natural bebible"), CAT)

    def caido(nombres):
        raise RuntimeError("502 upstream")

    assert learn_unknown_products([rec], enrich=caido) == [rec]
    assert rec["categoria"] == NAN and "fallback OpenRouter falló" in capsys.readouterr().err


def test_cache_con_clave_obsoleta_se_recalcula(capsys):
    cat.CACHE_PATH.write_text('{"aceite vegetl": "producto_borrado"}', encoding="utf-8")
    cat._cache = None
    assert find_product("Aceite vegetl") == ("aceite_vegetal", "catalog_fuzzy", 0.963)
    assert "ya no está en el catálogo" in capsys.readouterr().err


def test_catalogo_de_prueba_no_ensucia_la_cache_oficial():
    find_product("Leche enter", CAT)  # fuzzy contra un catálogo pasado por parámetro
    cat.save_cache()
    assert not cat.CACHE_PATH.exists()


def test_13_el_conflicto_con_el_catalogo_queda_registrado():
    unk = Unknowns()
    rec, _ = enrich_from_product_catalog(
        item(producto="Leche entera", vida_util_referencial_dias=15), CAT, unknowns=unk)
    assert rec["vida_util_referencial_dias"] == 15  # el documento manda, siempre
    [c] = [x for x in unk.conflicts if x["field"] == "vida_util_referencial_dias"]
    assert c["document_value"] == 15 and c["catalog_value"] == 10 and c["status"] == "conflict"


def test_16_las_metricas_del_pipeline_reportan_lo_que_pide_el_objetivo_16():
    STATS["products"], STATS["catalog_exact"], STATS["cache"], STATS["sheets_processed"] = 2, 1, 1, 3
    cat.UNKNOWN["yogur natural"] = "Yogur natural"
    linea = pipeline_metrics()
    for esperado in ("sheets_processed=3", "catalog_hits=2", "unknown_products=1",
                     "local_resolution_rate=", "knowledge_reuse_rate=", "openrouter_avoided_calls="):
        assert esperado in linea
