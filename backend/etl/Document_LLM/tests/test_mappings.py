"""Memoria local de mappings: lo aprendido una vez no se vuelve a preguntar."""
import json

from ie.mappings import LABELS, MISS, label_items, label_pairs, pending_knowledge
from ie.unknowns import Unknowns

TEXTO = """Centro receptor: Fundación San Pedro
Lugar: Ibarra
Temp. ingreso: 4.2 °C
Producto: Leche entera
Cantidad: 20
Telefono: 06-123456
| Arroz | 10 | 1.70 |"""


def test_store_distingue_desconocido_de_irrelevante(store_vacio):
    assert store_vacio.get("Precio Unit.") is MISS
    store_vacio.learn("Precio Unit.", "valor_referencial_usd_kg")
    store_vacio.learn("ID_Fila", None)
    assert store_vacio.get("Precio Unit.") == "valor_referencial_usd_kg"
    assert store_vacio.get("ID_Fila") is None  # conocida y sin destino: no se vuelve a preguntar


def test_5_la_clave_es_normalizada_asi_que_tolera_formato(store_vacio):
    store_vacio.learn("Precio Unit.", "valor_referencial_usd_kg")
    for variante in ("precio unit", "PRECIO  UNIT.", "Precio_Unit", "Précio Unit."):
        assert store_vacio.get(variante) == "valor_referencial_usd_kg"


def test_8_mapping_invalido_del_llm_es_rechazado(store_vacio):
    assert store_vacio.learn("Columna X", "campo_inventado") is False
    assert store_vacio.get("Columna X") is MISS  # no se guardó nada


def test_store_no_pisa_un_mapping_ya_aprendido(store_vacio):
    store_vacio.learn("Cantidad", "unidades_recibidas")
    assert store_vacio.learn("Cantidad", "kg_recibidos") is False
    assert store_vacio.get("Cantidad") == "unidades_recibidas"


def test_store_persiste_y_relee(store_vacio):
    store_vacio.learn("Peso x unidad", "peso_unitario_kg")
    store_vacio.save()
    assert json.loads(store_vacio.path.read_text(encoding="utf-8")) == {"peso x unidad": "peso_unitario_kg"}


def test_label_pairs_detecta_pares_y_no_filas_de_tabla():
    etiquetas = [l for l, _, _ in label_pairs(TEXTO)]
    assert etiquetas == ["Centro receptor", "Lugar", "Temp. ingreso", "Producto", "Cantidad", "Telefono"]


def test_10_etiqueta_conocida_se_extrae_en_local():
    unk = Unknowns()
    [item] = label_items([{"text": TEXTO, "images": []}], unk)
    assert item["producto"] == "Leche entera"
    assert item["unidades_recibidas"] == "20"
    assert item["metadatos_proveedor"]["canton"] == "Ibarra"  # "Lugar" está en la semilla


def test_11_etiqueta_desconocida_va_a_unknowns_con_contexto_minimo():
    unk = Unknowns()
    LABELS._data.pop("centro receptor", None)
    label_items([{"text": TEXTO, "images": []}], unk)
    [entrada] = [u for u in unk.unknown_labels if u["label"] == "Centro receptor"]
    assert entrada == {"label": "Centro receptor", "value": "Fundación San Pedro",
                       "context": "Centro receptor: Fundación San Pedro"}
    assert "Telefono" not in [u["label"] for u in unk.unknown_labels]  # ruido ya mapeado a null


def test_9_sugerencia_dudosa_queda_en_knowledge_pending(tmp_path, monkeypatch):
    import ie.mappings as m
    monkeypatch.setattr(m, "PENDING_PATH", tmp_path / "k.json")
    pending_knowledge({"source": "Codigo raro", "proposed": "no_existe", "status": "pending_review"})
    [fila] = json.loads((tmp_path / "k.json").read_text(encoding="utf-8"))
    assert fila["status"] == "pending_review"
