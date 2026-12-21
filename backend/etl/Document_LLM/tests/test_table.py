"""CSV/Excel: se procesan SIEMPRE en local. Estos tests fallan si vuelve el LLM masivo."""
import pandas as pd

from ie.catalog import STATS
from ie.mappings import COLUMNS
from ie.table import map_header, pipe_tables, rows_to_items, samples, table_items, text_table_items
from ie.unknowns import Unknowns

DF = pd.DataFrame({
    "Nombre_Producto": ["Queso fresco", "Papa"],
    "Categoria": ["Lácteos", "Tubérculos"],
    "Cantidad_Stock": ["50,5", "12"],
    "Nombre_Proveedor": ["Costa Azul", "Costa Azul"],
    "ID_Producto": ["x", "y"],
})
MAPPING = {
    "Nombre_Producto": "producto", "Categoria": "categoria",
    "Cantidad_Stock": "kg_recibidos", "Nombre_Proveedor": "nombre_organizacion",
}


def test_1_todas_las_columnas_conocidas_no_dejan_desconocidos():
    unk = Unknowns()
    mapping, desconocidas = map_header(DF, unk)
    assert mapping == MAPPING            # ID_Producto está mapeada a null: se ignora
    assert desconocidas == [] and not unk.unknown_columns


def test_2_columna_desconocida_se_reporta_con_contexto_minimo():
    df = DF.assign(**{"Peso x kilo raro": ["1", "0.5"]})
    unk = Unknowns()
    mapping, desconocidas = map_header(df, unk)
    assert desconocidas == ["Peso x kilo raro"] and mapping == MAPPING
    [entrada] = unk.unknown_columns
    # pandas < 3 reports text columns as "object"; pandas >= 3 as "str".
    assert entrada["dtype"] in ("object", "str")
    assert {k: v for k, v in entrada.items() if k != "dtype"} == {"column": "Peso x kilo raro", "samples": ["1", "0.5"]}


def test_7_solo_se_reportan_hasta_3_muestras_distintas():
    df = pd.DataFrame({"Zzz_rara": [str(i % 4) for i in range(40)]})
    assert samples(df, "Zzz_rara") == ["0", "1", "2"]


def test_dos_columnas_a_la_misma_clave_son_ambiguas_y_no_se_decide():
    df = pd.DataFrame({"producto": ["a"], "Nombre_Producto": ["b"]})
    unk = Unknowns()
    mapping, _ = map_header(df, unk)
    assert mapping == {"producto": "producto"}  # la primera gana, la segunda no pisa
    assert unk.ambiguous_mappings[0]["target"] == "producto"


def test_rows_to_items_separa_metadatos_de_campos():
    items = rows_to_items(DF, MAPPING)
    assert len(items) == 2
    assert items[0]["producto"] == "Queso fresco"
    assert items[0]["kg_recibidos"] == "50,5"  # schema.normalize lo convierte a 50.5
    assert items[0]["metadatos_proveedor"] == {"nombre_organizacion": "Costa Azul"}
    assert "ID_Producto" not in items[0]


def test_tabla_sin_columna_de_producto_se_descarta():
    assert rows_to_items(DF, {"Categoria": "categoria"}) == []


def test_table_items_recorre_todas_las_hojas_sin_tokens(tmp_path):
    f = tmp_path / "b.xlsx"
    with pd.ExcelWriter(f) as w:
        DF.to_excel(w, sheet_name="Lotes", index=False)
        pd.DataFrame({"id_entrega": ["ENT-1"]}).to_excel(w, sheet_name="Entregas", index=False)
    assert [i["producto"] for i in table_items(f)] == ["Queso fresco", "Papa"]  # Entregas se descarta


def test_4_mapping_aprendido_se_usa_en_la_siguiente_pasada(tmp_path):
    df = pd.DataFrame({"Nombre_Producto": ["Papa"], "Precio de la caja": ["3.5"]})
    assert map_header(df)[1] == ["Precio de la caja"]
    COLUMNS.learn("Precio de la caja", "valor_referencial_usd_kg")
    mapping, desconocidas = map_header(df)
    assert desconocidas == [] and mapping["Precio de la caja"] == "valor_referencial_usd_kg"


def test_rows_to_items_anota_que_columna_alimento_cada_campo():
    [primero, _] = rows_to_items(DF, MAPPING)
    assert primero["_mapping"]["producto"] == "Nombre_Producto"
    assert primero["_mapping"]["nombre_organizacion"] == "Nombre_Proveedor"


PDF = """Centro receptor: Fundación San Pedro
Ciudad: Ibarra

Producto | Cantidad | Peso x unidad
Leche entera | 20 | 0.5
Arroz | 10 | 1
"""


def test_tabla_dentro_de_un_pdf_se_lee_en_local_con_la_memoria_de_columnas():
    unk = Unknowns()
    items = text_table_items([{"text": PDF, "images": []}], unk)
    assert [i["producto"] for i in items] == ["Leche entera", "Arroz"]
    assert items[0]["unidades_recibidas"] == "20" and items[0]["peso_unitario_kg"] == "0.5"
    assert not unk.unknown_columns  # los tres encabezados ya están en la memoria


def test_un_par_etiqueta_valor_no_es_una_tabla():
    assert pipe_tables("Centro receptor: Fundación San Pedro\nCiudad: Ibarra\n") == []


def test_se_cuenta_cada_hoja_procesada(tmp_path):
    f = tmp_path / "c.xlsx"
    with pd.ExcelWriter(f) as w:
        DF.to_excel(w, sheet_name="Lotes", index=False)
        DF.to_excel(w, sheet_name="Lotes2", index=False)
    table_items(f)
    assert STATS["sheets_processed"] == 2


def test_tabla_de_recepcion_con_columna_de_producto_rara_si_pregunta():
    """Un donante nuevo que llama 'Artículo' al producto debe poder aprenderse."""
    df = pd.DataFrame({"Provincia": ["Imbabura"], "Cantón": ["Pimampiro"],
                       "Artículo": ["Papa"], "Bultos entregados": ["40"]})
    unk = Unknowns()
    map_header(df, unk)
    assert {e["column"] for e in unk.unknown_columns} == {"Artículo", "Bultos entregados"}


def test_una_tabla_que_no_es_de_recepcion_no_gasta_tokens():
    df = pd.DataFrame({"id_entrega": ["ENT-1"], "estado": ["ok"], "Ruta asignada": ["R-3"]})
    unk = Unknowns()
    map_header(df, unk)
    assert unk.unknown_columns == []  # cero claves del esquema: no es una recepción


def test_una_tabla_dentro_de_un_documento_siempre_pregunta():
    """En un acta la tabla ES la recepción: provincia y cantón están en el membrete,
    así que la tabla puede no reconocer ni una cabecera y aun así hay que aprenderla."""
    texto = ("Entidad remitente: Finca Santa Marta\n\n"
             "Denominación del ítem | Sacos recibidos | Peso por saco (kg)\n"
             "Papa | 30 | 25\n")
    unk = Unknowns()
    text_table_items([{"text": texto, "images": []}], unk)
    assert {e["column"] for e in unk.unknown_columns} == {
        "Denominación del ítem", "Sacos recibidos", "Peso por saco (kg)"}
