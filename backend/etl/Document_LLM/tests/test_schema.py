from ie.schema import FIELDS, META, NAN, NOTE, normalize

FEW_SHOT = {
    "metadatos_proveedor": {
        "nombre_organizacion": "ASO. DE PRODUCTORES AGROPECUARIOS DE MANABÍ",
        "provincia": "Manabí", "canton": "Portoviejo", "email": "contacto@agromanabi.ec",
        "area_contacto": "NaN", "codigo_qr": "QR_DETECTADO_8823",
    },
    "categoria": "Lácteos", "producto": "Queso Fresco", "tipo_almacenamiento": "Refrigerado",
    "unidad_base": "Kg", "vida_util_referencial_dias": 10, "valor_referencial_usd_kg": 3.50,
    "observacion_alergenos": "Contiene lácteos. Vida útil estimada por categoría",
    "condicion_almacenamiento": "Refrigeración 2-5°C", "kg_recibidos": 50.0,
    "unidades_recibidas": "NaN", "peso_unitario_kg": "NaN", "temperatura_recepcion_c": 4.5,
}


def test_few_shot_output_is_a_fixed_point():
    assert normalize([FEW_SHOT]) == [FEW_SHOT]


def test_fills_all_18_keys_in_order():
    [item] = normalize([{"producto": "Queso Fresco"}])
    assert len(META) + len(FIELDS) == 18
    assert list(item) == ["metadatos_proveedor", *FIELDS]
    assert list(item["metadatos_proveedor"]) == META
    assert item["producto"] == "Queso Fresco"
    assert item["kg_recibidos"] == NAN and item["metadatos_proveedor"]["provincia"] == NAN


def test_empty_null_and_garbage_become_nan_numbers_coerced():
    [item] = normalize([{
        "categoria": "  ", "kg_recibidos": "50,5", "temperatura_recepcion_c": None,
        "unidades_recibidas": "abc", "valor_referencial_usd_kg": 3.5,
        "peso_unitario_kg": float("nan"), "producto": 7,
    }])
    assert item["categoria"] == NAN
    assert item["kg_recibidos"] == 50.5
    assert item["temperatura_recepcion_c"] == NAN
    assert item["unidades_recibidas"] == NAN
    assert item["valor_referencial_usd_kg"] == 3.5
    assert item["peso_unitario_kg"] == NAN
    assert item["producto"] == "7"


def test_metadata_is_merged_and_identical_across_items():
    items = normalize([
        {"metadatos_proveedor": {"nombre_organizacion": "ASO MANABÍ", "email": ""}, "producto": "A"},
        {"metadatos_proveedor": {"email": "x@y.ec"}, "producto": "B"},
        {"metadatos_proveedor": "basura", "producto": "C"},
    ])
    assert items[0]["metadatos_proveedor"] == items[1]["metadatos_proveedor"] == items[2]["metadatos_proveedor"]
    assert items[2]["metadatos_proveedor"]["nombre_organizacion"] == "ASO MANABÍ"
    assert items[0]["metadatos_proveedor"]["email"] == "x@y.ec"
    assert items[0]["metadatos_proveedor"]["codigo_qr"] == NAN


def test_infers_shelf_life_and_appends_note():
    a, b, c, d, e, f = normalize([
        {"categoria": "Lacteos", "observacion_alergenos": "Contiene lácteos."},
        {"categoria": "Conservas"},
        {"categoria": "Carnes", "vida_util_referencial_dias": 3},
        {"categoria": "Bebidas"},
        {"categoria": "Congelados"},
        {"categoria": "Pescados"},
    ])
    assert a["vida_util_referencial_dias"] == 10
    assert a["observacion_alergenos"] == "Contiene lácteos. Vida útil estimada por categoría"
    assert b["vida_util_referencial_dias"] == 365 and b["observacion_alergenos"] == NOTE
    assert c["vida_util_referencial_dias"] == 3 and c["observacion_alergenos"] == NAN
    assert d["vida_util_referencial_dias"] == NAN
    assert e["vida_util_referencial_dias"] == 180 and f["vida_util_referencial_dias"] == 5


def test_note_is_not_duplicated():
    [a] = normalize([{"categoria": "Hortalizas", "observacion_alergenos": NOTE}])
    assert a["vida_util_referencial_dias"] == 7
    assert a["observacion_alergenos"].count(NOTE) == 1


def test_drops_non_dict_items():
    assert normalize([1, "x", None]) == []


def test_valores_con_unidad_pegada_se_leen_como_numero():
    [item] = normalize([{"producto": "Leche", "temperatura_recepcion_c": "4.2 °C",
                         "kg_recibidos": "20 kg", "valor_referencial_usd_kg": "USD 1,70"}])
    assert item["temperatura_recepcion_c"] == 4.2
    assert item["kg_recibidos"] == 20.0
    assert item["valor_referencial_usd_kg"] == 1.70


def test_kg_se_calcula_de_unidades_por_peso_unitario():
    [item] = normalize([{"producto": "Arroz", "unidades_recibidas": "10", "peso_unitario_kg": "2"}])
    assert item["kg_recibidos"] == 20.0


def test_13_el_documento_manda_y_el_desajuste_queda_como_conflicto():
    from ie.unknowns import Unknowns
    unk = Unknowns()
    [item] = normalize([{"producto": "Arroz", "kg_recibidos": "50",
                         "unidades_recibidas": "20", "peso_unitario_kg": "2"}], unknowns=unk)
    assert item["kg_recibidos"] == 50.0  # nunca se corrige un dato explícito
    assert unk.conflicts == [{"field": "kg_recibidos", "producto": "Arroz", "document_value": 50.0,
                              "calculated_value": 40.0, "status": "conflict"}]


def test_12_la_traza_dice_que_columna_alimento_cada_campo():
    trace = []
    normalize([{"producto": "Leche de almendras", "kg_recibidos": "10",
                "_mapping": {"producto": "Nombre_Producto", "kg_recibidos": "Cantidad_Stock"}}],
              trace=trace, origin="column_mapping")
    campos = trace[0]["fields"]
    assert campos["kg_recibidos"]["method"] == "column_mapping"
    assert campos["kg_recibidos"]["mapping"] == "Cantidad_Stock"
    assert "mapping" not in campos["temperatura_recepcion_c"]  # quedó en NaN: no lo alimentó nadie


def test_la_clave_interna_de_traza_no_sale_en_el_json():
    [out] = normalize([{"producto": "Arroz", "_mapping": {"producto": "Col"}}])
    assert list(out) == ["metadatos_proveedor", *FIELDS]
