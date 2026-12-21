"""El ciclo completo: local -> unknowns -> el modelo APRENDE -> local otra vez.

El criterio de éxito del refactor: lo entendido una vez no vuelve a gastar tokens.
"""
import json

import pytest

from ie import llm, resolver
from ie.catalog import STATS
from ie.mappings import COLUMNS, LABELS

CSV = "Producto,Cant. recibida,Peso x unidad,Precio Unit.\nArroz,10,1,1.70\nLeche,20,0.5,1.25\nQueso,5,0.4,6.20\n"
RESPUESTA = {"Peso x unidad": "peso_unitario_kg", "Precio Unit.": "valor_referencial_usd_kg"}


@pytest.fixture
def espia(monkeypatch):
    """Cuenta e inspecciona cada llamada al modelo."""
    llamadas = []

    def falso_columns(rows, known=None):
        llamadas.append(("columns", rows))
        return dict(RESPUESTA)

    def falso_labels(rows):
        llamadas.append(("labels", rows))
        return {"Centro receptor": "nombre_organizacion", "Temp. ingreso": "temperatura_recepcion_c"}

    monkeypatch.setattr(llm, "map_columns", falso_columns)
    monkeypatch.setattr(llm, "map_labels", falso_labels)
    return llamadas


def csv(tmp_path, texto=CSV, name="lotes.csv"):
    f = tmp_path / name
    f.write_text(texto, encoding="utf-8")
    return f


# ------------------------------------------------------------------ CSV/XLSX
def test_1_todas_las_columnas_conocidas_cero_llamadas(tmp_path, espia):
    f = csv(tmp_path, "Producto,Categoria,kg_recibidos\nArroz,Granos,10\n")
    items, _, unk = resolver.run(f)
    assert espia == [] and not unk.unknown_columns
    assert items[0]["kg_recibidos"] == 10.0


def test_2_una_columna_desconocida_una_sola_llamada(tmp_path, espia):
    COLUMNS._data.pop("peso x unidad"), COLUMNS._data.pop("precio unit")
    resolver.run(csv(tmp_path))
    assert [tipo for tipo, _ in espia] == ["columns"]


def test_6_7_el_modelo_recibe_muestras_no_filas(tmp_path, espia):
    COLUMNS._data.pop("peso x unidad"), COLUMNS._data.pop("precio unit")
    resolver.run(csv(tmp_path))
    [(_, rows)] = espia
    assert {r["column"] for r in rows} == {"Peso x unidad", "Precio Unit."}
    assert all(len(r["samples"]) <= 3 for r in rows)
    assert all("Arroz" not in json.dumps(r) for r in rows)  # ni un nombre de producto viaja


def test_3_4_5_lo_aprendido_se_guarda_y_la_segunda_corrida_es_gratis(tmp_path, espia):
    COLUMNS._data.pop("peso x unidad"), COLUMNS._data.pop("precio unit")
    f = csv(tmp_path)
    items, _, unk = resolver.run(f)
    assert len(espia) == 1
    # 3: quedó en disco    4: la reejecución local ya usó el mapping
    assert json.loads(COLUMNS.path.read_text(encoding="utf-8"))["precio unit"] == "valor_referencial_usd_kg"
    assert items[0]["peso_unitario_kg"] == 1.0 and items[0]["valor_referencial_usd_kg"] == 1.70
    assert not unk.unknown_columns
    # 5: misma corrida equivalente, cero llamadas nuevas
    resolver.run(f)
    assert len(espia) == 1


def test_8_mapping_invalido_se_rechaza_y_no_se_guarda(tmp_path, monkeypatch):
    monkeypatch.setattr(llm, "map_columns", lambda rows, known=None: {"Peso x unidad": "campo_inventado"})
    monkeypatch.setattr(llm, "map_labels", lambda rows: {})
    COLUMNS._data.pop("peso x unidad")
    resolver.run(csv(tmp_path, "Producto,Peso x unidad\nArroz,1\n"))
    from ie.mappings import MISS
    assert COLUMNS.get("Peso x unidad") is MISS


def test_9_mapping_fuera_del_esquema_queda_en_pending(tmp_path, monkeypatch):
    import ie.mappings as m
    monkeypatch.setattr(m, "PENDING_PATH", tmp_path / "k.json")
    monkeypatch.setattr(llm, "map_columns", lambda rows, known=None: {"Peso x unidad": "campo_inventado"})
    monkeypatch.setattr(llm, "map_labels", lambda rows: {})
    COLUMNS._data.pop("peso x unidad")
    resolver.run(csv(tmp_path, "Producto,Peso x unidad\nArroz,1\n"))
    [fila] = json.loads((tmp_path / "k.json").read_text(encoding="utf-8"))
    assert fila["proposed"] == "campo_inventado" and fila["status"] == "pending_review"


# ------------------------------------------------------------------ PDF/DOCX (texto)
DOC = """Centro receptor: Fundación San Pedro
Lugar: Ibarra
Temp. ingreso: 4.2 °C
Producto: Leche entera
Cantidad: 20
"""


def docx_falso(monkeypatch, texto=DOC):
    monkeypatch.setattr(resolver, "TABULAR", ())  # fuerza la ruta de texto
    monkeypatch.setitem(__import__("sys").modules, "_x", None)
    import ie.load as load
    monkeypatch.setattr(load, "load", lambda p: [{"text": texto, "images": []}])
    monkeypatch.setattr(load, "read_qr", lambda p: None)


def test_12_13_14_label_desconocida_se_aprende_y_luego_es_gratis(tmp_path, monkeypatch, espia):
    LABELS._data.pop("centro receptor"), LABELS._data.pop("temp ingreso")
    docx_falso(monkeypatch)
    f = tmp_path / "acta.docx"
    f.write_text("x")
    items, trace, unk = resolver.run(f)
    assert [tipo for tipo, _ in espia] == ["labels"]
    # 13: reprocesado local con el mapping nuevo
    assert items[0]["metadatos_proveedor"]["nombre_organizacion"] == "Fundación San Pedro"
    assert items[0]["temperatura_recepcion_c"] == 4.2
    assert trace[0]["fields"]["temperatura_recepcion_c"]["method"] == "label_mapping"
    # 14: otro documento con las mismas etiquetas no gasta nada
    resolver.run(f)
    assert len(espia) == 1


def test_15_el_modelo_solo_recibe_la_etiqueta_su_valor_y_su_linea(tmp_path, monkeypatch, espia):
    LABELS._data.pop("centro receptor"), LABELS._data.pop("temp ingreso")
    docx_falso(monkeypatch)
    f = tmp_path / "acta.docx"
    f.write_text("x")
    resolver.run(f)
    [(_, rows)] = espia
    assert {r["label"] for r in rows} == {"Centro receptor", "Temp. ingreso"}
    assert all(set(r) == {"label", "value", "context"} for r in rows)


# ------------------------------------------------------------------ reejecución
def test_21_22_23_maximo_una_ronda_y_sin_bucles(tmp_path, monkeypatch):
    llamadas = []

    def nunca_aprende(rows, known=None):
        llamadas.append(rows)
        return {}  # el modelo no resuelve nada: no debe reintentarse

    monkeypatch.setattr(llm, "map_columns", nunca_aprende)
    monkeypatch.setattr(llm, "map_labels", lambda rows: {})
    COLUMNS._data.pop("peso x unidad"), COLUMNS._data.pop("precio unit")
    items, _, unk = resolver.run(csv(tmp_path))
    assert len(llamadas) == 1                      # 21: una sola ronda
    assert unk.unknown_columns                     # 22: lo no resuelto sigue reportado
    assert items[0]["peso_unitario_kg"] == "NaN"   # 22: y el campo queda en NaN
    assert STATS["reprocessed_files"] == 0         # 23: no se reprocesó en vano


def test_rondas_cero_no_toca_el_modelo(tmp_path, espia):
    COLUMNS._data.pop("peso x unidad")
    resolver.run(csv(tmp_path), max_learning_rounds=0)
    assert espia == []


def test_el_modelo_caido_no_tumba_la_corrida(tmp_path, monkeypatch):
    def boom(rows, known=None):
        raise RuntimeError("503")

    monkeypatch.setattr(llm, "map_columns", boom)
    monkeypatch.setattr(llm, "map_labels", lambda rows: {})
    COLUMNS._data.pop("peso x unidad")
    items, _, _ = resolver.run(csv(tmp_path))
    assert items[0]["producto"] == "Arroz"  # lo local sobrevive


PDF_CON_TABLA = """Centro receptor: Fundación San Pedro
Lugar: Ibarra
Temp. ingreso: 4.2 °C

Producto | Cantidad | Peso x unidad
Leche entera | 20 | 0.5
Arroz | 10 | 1
"""


def test_pdf_con_membrete_y_tabla_da_una_fila_por_producto_sin_tokens(tmp_path, monkeypatch, espia):
    docx_falso(monkeypatch, PDF_CON_TABLA)
    f = tmp_path / "acta.pdf"
    f.write_text("x")
    items, trace, _ = resolver.run(f)
    assert espia == []                                                    # cero llamadas al modelo
    assert [i["producto"] for i in items] == ["Leche entera", "Arroz"]
    assert all(i["temperatura_recepcion_c"] == 4.2 for i in items)        # el membrete se propaga
    assert all(i["metadatos_proveedor"]["canton"] == "Ibarra" for i in items)
    assert items[0]["unidades_recibidas"] == 20.0 and items[0]["peso_unitario_kg"] == 0.5
    assert items[0]["kg_recibidos"] == 10.0                               # 20 x 0.5, calculado
    assert trace[0]["fields"]["unidades_recibidas"]["mapping"] == "Cantidad"


def test_qr_local_sobrevive_cuando_el_documento_va_entero_al_modelo(tmp_path, monkeypatch):
    import ie.load as load
    monkeypatch.setattr(load, "load", lambda p: [{"text": "[IMAGEN] acta.png", "images": []}])
    monkeypatch.setattr(load, "read_qr", lambda p: "QR-8821")
    monkeypatch.setattr(llm, "extract", lambda chunks: [{"producto": "Arroz", "kg_recibidos": 10}])
    f = tmp_path / "acta.png"
    f.write_bytes(b"x")
    items, _ = resolver.escape_to_llm(f, [])
    assert items[0]["producto"] == "Arroz"
    assert items[0]["metadatos_proveedor"]["codigo_qr"] == "QR-8821"  # no se gastó visión en el QR


def test_el_escape_se_dispara_si_no_hay_ni_un_producto(tmp_path, monkeypatch):
    """Un PDF cuyo membrete se leyó pero cuya tabla no: 1 ítem sin producto no es un documento resuelto."""
    from ie.schema import normalize
    import ie.load as load
    monkeypatch.setattr(load, "load", lambda p: [{"text": "x", "images": []}])
    monkeypatch.setattr(load, "read_qr", lambda p: None)
    monkeypatch.setattr(llm, "extract", lambda chunks: [{"producto": "Papa", "kg_recibidos": 5}])
    f = tmp_path / "acta.pdf"
    f.write_text("x")
    solo_membrete = normalize([{"metadatos_proveedor": {"canton": "Urcuquí"}}])
    items, _ = resolver.escape_to_llm(f, solo_membrete)
    assert items[0]["producto"] == "Papa"


def test_el_escape_no_se_dispara_si_la_extraccion_local_ya_dio_productos(tmp_path):
    from ie.schema import normalize
    f = tmp_path / "acta.pdf"
    f.write_text("x")
    assert resolver.escape_to_llm(f, normalize([{"producto": "Papa"}])) is None
