"""El ciclo de aprendizaje incremental.

PRINCIPIO DE DISEÑO: el LLM no debe procesar repetidamente los datos. El LLM debe
enseñar al pipeline a interpretar estructuras desconocidas para que futuras
ejecuciones se resuelvan localmente.

    archivo -> proceso local -> unknowns -> LLM aprende el mapping
            -> memoria local -> proceso local otra vez -> JSON

Como máximo UNA ronda automática por archivo (MAX_LEARNING_ROUNDS). Lo que siga sin
resolverse queda en NaN o en pending_review: nunca se entra en un bucle
LLM -> reprocesar -> LLM.
"""
import sys
from pathlib import Path

from .catalog import STATS, learn_unknown_products, warn
from .mappings import COLUMNS, LABELS, VALID, label_items, pending_knowledge, save_all
from .schema import NAN, normalize
from .table import table_items, text_table_items
from .unknowns import Unknowns

MAX_LEARNING_ROUNDS = 1
TABULAR = (".csv", ".xlsx", ".xlsm")


DICTS = ("metadatos_proveedor", "_mapping")


def _blank(v):
    return v is None or v != v or (isinstance(v, str) and not v.strip())  # v != v atrapa el NaN de pandas


def _merge(head, row):
    """La fila de la tabla manda; el membrete rellena lo que la fila no trae."""
    item = {k: v for k, v in head.items() if k not in DICTS}
    mapping = dict(head.get("_mapping", {}))
    for key, value in row.items():
        if key in DICTS or _blank(value):
            continue
        item[key] = value
        if key in row["_mapping"]:
            mapping[key] = row["_mapping"][key]
    item["metadatos_proveedor"] = {
        **head.get("metadatos_proveedor", {}),
        **{k: v for k, v in row.get("metadatos_proveedor", {}).items() if not _blank(v)}}
    item["_mapping"] = mapping
    return item


def process_locally(path):
    """Archivo -> (ítems normalizados, traza, unknowns). CERO llamadas al modelo."""
    unknowns, trace = Unknowns(), []
    if Path(path).suffix.lower() in TABULAR:
        items, origin = table_items(path, unknowns), "column_mapping"
    else:
        from .load import load, read_qr

        chunks = load(path)
        membrete = label_items(chunks, unknowns)      # pares "Etiqueta: valor"
        filas = text_table_items(chunks, unknowns)    # tablas aplanadas a "a | b | c"
        head = membrete[0] if membrete else {}
        items = [_merge(head, fila) for fila in filas] if filas else membrete
        # ponytail: un solo `origin` por documento. En un documento mixto un campo del
        # membrete queda etiquetado column_mapping; la clave `mapping` de la traza sigue
        # nombrando la etiqueta real. Pasar a origin por campo si esto estorba al depurar.
        origin = "column_mapping" if filas else "label_mapping"
        qr = read_qr(path)
        if qr and items:
            STATS["qr_local"] += 1
            items[0]["metadatos_proveedor"].setdefault("codigo_qr", qr)
    return normalize(items, trace=trace, source=str(path), unknowns=unknowns, origin=origin), trace, unknowns


def _apply(store, proposals, unknowns):
    """Guarda solo el conocimiento SEGURO. -> True si algo cambió la memoria.

    Un mapping estructural se acepta si el destino pertenece al esquema y no
    choca con lo ya aprendido. Cualquier otra cosa va a knowledge_pending.json.
    """
    changed = False
    for raw, target in proposals.items():
        if target is not None and (not isinstance(target, str) or target not in VALID):
            unknowns.add("ambiguous_mappings", {"source": str(raw), "proposed": target,
                                                "reason": "destino fuera del esquema de 18 claves"})
            pending_knowledge({"kind": store.kind, "source": str(raw), "proposed": target,
                               "reason": "destino fuera del esquema", "status": "pending_review"})
            continue
        nuevo = store.learn(raw, target)
        if nuevo and target is None:
            # Un null evita volver a preguntar, pero es una NEGACIÓN del modelo: si se
            # equivoca, el campo se pierde en todas las corridas futuras. Queda anotado.
            pending_knowledge({"kind": store.kind, "source": str(raw), "proposed": None,
                               "reason": "el modelo dice que no corresponde a ninguna clave",
                               "status": "pending_review"})
        changed = nuevo or changed
    return changed


def resolve_unknowns(unknowns, map_columns=None, map_labels=None):
    """Manda al modelo SOLO los desconocidos estructurales. -> True si conviene reprocesar.

    Dos llamadas como máximo (columnas y etiquetas), con contexto mínimo: nombre,
    tipo y 3 muestras. Nunca las filas.
    """
    if map_columns is None or map_labels is None:
        from .llm import map_columns as mc, map_labels as ml

        map_columns, map_labels = map_columns or mc, map_labels or ml
    changed = False
    for bucket, call, stat in (("unknown_columns", map_columns, "openrouter_column_mapping_calls"),
                               ("unknown_labels", map_labels, "openrouter_label_mapping_calls")):
        rows = getattr(unknowns, bucket)
        if not rows:
            continue
        STATS[stat] += 1
        STATS["openrouter_calls"] += 1
        store = COLUMNS if bucket == "unknown_columns" else LABELS
        try:
            proposals = call(rows)
        except Exception as e:  # el proceso local ya hizo su trabajo: un fallback caído no lo tumba
            warn(f"aprendizaje de {bucket} falló ({e.__class__.__name__}); quedan sin resolver")
            continue
        changed = _apply(store, proposals, unknowns) or changed
    save_all()
    return changed


def run(path, max_learning_rounds=MAX_LEARNING_ROUNDS):
    """Proceso local -> (a lo sumo) una ronda de aprendizaje -> proceso local otra vez."""
    STATS["files_processed"] += 1
    items, trace, unknowns = process_locally(path)
    for _ in range(max_learning_rounds):
        if not (unknowns.unknown_columns or unknowns.unknown_labels):
            break
        if not resolve_unknowns(unknowns):
            break  # no se aprendió nada nuevo: reprocesar daría lo mismo
        print(f"{path}: conocimiento nuevo, reprocesando en local", file=sys.stderr)
        items, trace, unknowns = process_locally(path)
        STATS["reprocessed_files"] += 1
    STATS["local_records"] += len(items)  # solo la pasada final: reprocesar no duplica el conteo
    STATS["unknown_columns"] += len(unknowns.unknown_columns)
    STATS["unknown_labels"] += len(unknowns.unknown_labels)
    STATS["unresolved_after_learning"] += len(unknowns.unknown_columns) + len(unknowns.unknown_labels)
    return items, trace, unknowns


def escape_to_llm(path, items):
    """ÚLTIMO RECURSO: el documento no es tabular ni tiene etiquetas reconocibles.

    Manda el documento entero al modelo, que es el patrón que este refactor evita.
    Solo se dispara cuando el proceso local no consiguió ni un producto.
    """
    from .llm import extract
    from .load import load, read_qr

    # Un membrete leído pero sin una sola fila de producto NO es un documento resuelto:
    # pasa con los PDF cuya tabla no tiene líneas y pdfplumber no la reconoce como tabla.
    if any(i["producto"] != NAN for i in items) or Path(path).suffix.lower() in TABULAR:
        return None
    warn(f"{path}: la extracción local no encontró productos; se manda el documento al modelo")
    STATS["openrouter_escape_calls"] += 1
    trace = []
    out = normalize(extract(load(path)), trace=trace, source=str(path), origin="openrouter")
    qr = read_qr(path)  # el QR se lee en local aunque el resto vaya al modelo
    if qr:
        STATS["qr_local"] += 1
        for item in out:
            if item["metadatos_proveedor"]["codigo_qr"] == NAN:
                item["metadatos_proveedor"]["codigo_qr"] = qr
    return out, trace


def learn_missing_knowledge(items, trace=None, source_document=None):
    """Productos desconocidos de TODA la corrida -> UNA llamada agrupada -> pending_review.

    Sustituye conceptualmente a fill_missing_with_llm: el modelo propone datos
    referenciales, nunca se promueven solos al catálogo.
    """
    return learn_unknown_products(items, trace=trace, source_document=source_document)
