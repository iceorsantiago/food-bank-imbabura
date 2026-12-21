"""Catálogo local de productos: rellena campos referenciales sin gastar tokens.

Prioridad (no cambiar sin documentar): documento > catálogo exacto > cálculo
determinista > alias > fuzzy > OpenRouter > NaN.

DESVIACIÓN DOCUMENTADA: alias y fuzzy se aplican ANTES del cálculo determinista
(schema._infer_shelf_life). Razón: el cálculo es una heurística por categoría
("Lácteos" -> 10 días) y un alias identifica el producto concreto ("queso fresco
500 g" -> Queso fresco, 10 días), que es estrictamente más específico. Degradar un
match de producto a favor de la regla por categoría empeoraría el dato. Para
restaurar el orden literal, mover la llamada a _infer_shelf_life antes del
enriquecimiento cuando el método sea catalog_alias/catalog_fuzzy.
"""
import json
import os
import re
import sys
import unicodedata
from collections import Counter
from functools import cache as memo
from difflib import SequenceMatcher
from pathlib import Path

DIR = Path(__file__).parent
CATALOG_PATH = DIR / "catalogo_productos.json"
CACHE_PATH = Path(os.getenv("IE_CATALOG_CACHE", DIR / "catalog_cache.json"))
PENDING_PATH = Path(os.getenv("IE_CATALOG_PENDING", DIR / "catalog_pending.json"))

NAN = "NaN"  # duplicado de schema.NAN para no importar en círculo
# Campos que el catálogo puede completar. valor_referencial_usd_kg queda fuera:
# es un precio, se congela con el tiempo (ver fill_price()).
CATALOG_FIELDS = ("categoria", "tipo_almacenamiento", "unidad_base",
                  "vida_util_referencial_dias", "observacion_alergenos", "condicion_almacenamiento")
PRICE_FIELD = "valor_referencial_usd_kg"

# Umbrales de fuzzy matching (0-100). Centralizados: no repetir números sueltos.
ACCEPT = int(os.getenv("IE_FUZZY_ACCEPT", "94"))      # >= : se acepta solo
AMBIGUOUS = int(os.getenv("IE_FUZZY_AMBIGUOUS", "85"))  # >= : candidato dudoso, no se decide
MIN_GAP = 3  # si el 2º candidato (otro producto) está a menos de esto, es ambiguo

STATS = Counter()
UNKNOWN = {}  # nombre normalizado -> nombre crudo, de los productos que el catálogo no resolvió
_PUNCT = re.compile(r"[^\w%\s]")


def fold(name):
    """'  Precio Unit. ' -> 'precio unit'; sin tildes, sin puntuación, sin singularizar.

    Clave canónica de mappings (ver mappings.Store): los encabezados no sufren
    la deriva de plural que sí tienen los nombres de producto.
    """
    s = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode().lower()
    return " ".join(_PUNCT.sub(" ", s.replace("-", " ").replace("_", " ")).split())


def normalize_product_name(name):
    """'  LECHE  ENTERA ' -> 'leche entera'; 'Papas' -> 'papa'.

    Conserva cifras y unidades ('yogurt natural 1 l') porque pueden distinguir productos.
    """
    return " ".join(_singular(w) for w in fold(name).split())


def _singular(word):
    # ponytail: plural simple vocal+s ('papas'->'papa'), simétrico en catálogo y consulta.
    # 'frejoles'/'panes' quedan para el fuzzy; si aparecen seguido, usar un stemmer.
    return word[:-1] if len(word) > 3 and word.endswith("s") and word[-2] in "aeiou" else word


@memo  # se lee una vez por corrida, no una vez por fila
def load_catalog(path=None):
    return json.loads(Path(path or CATALOG_PATH).read_text(encoding="utf-8"))


def build_index(catalog):
    """{nombre normalizado: (clave, método)}; el exacto gana al alias."""
    index = {}
    for key, entry in catalog.items():
        for name in (key, entry.get("producto_canonico", key)):
            index[normalize_product_name(name)] = (key, "catalog_exact")
    for key, entry in catalog.items():
        for alias in entry.get("aliases", ()):
            n = normalize_product_name(alias)
            owner = index.get(n)
            if owner is None:
                index[n] = (key, "catalog_alias")
            elif owner[0] != key and owner[1] == "catalog_alias":
                warn(f"alias ambiguo {alias!r}: {owner[0]} y {key}; se descarta")
                index[n] = (None, "ambiguous")
    return index


_INDEX = {}


def index(catalog=None):
    """Índice memorizado del catálogo por defecto (o construido al vuelo para uno dado)."""
    if catalog is not None:
        return build_index(catalog)
    if not _INDEX:
        _INDEX.update(build_index(load_catalog()))
    return _INDEX


_warned = set()


def warn(msg):
    if msg not in _warned:  # la misma discrepancia se repite en cada fila del documento
        _warned.add(msg)
        print(f"WARNING: {msg}", file=sys.stderr)


# ---------------------------------------------------------------- cache en disco
_cache = None


def cache():
    global _cache
    if _cache is None:
        try:
            _cache = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            _cache = {}
    return _cache


def save_cache():
    if _cache:
        CACHE_PATH.write_text(json.dumps(_cache, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8")


def find_product(producto, catalog=None):
    """-> (clave o None, método, confianza). Métodos: catalog_exact/alias/fuzzy, ambiguous, unknown."""
    name = normalize_product_name(producto)
    if not name:
        return None, "unknown", 0.0
    idx = index(catalog)
    hit = idx.get(name)
    if hit:
        if hit[0] is None:  # alias en conflicto
            STATS["ambiguous"] += 1
            return None, "ambiguous", 1.0
        STATS[hit[1]] += 1
        return hit[0], hit[1], 1.0

    if catalog is None and name in cache():  # el fuzzy ya se resolvió antes
        key = cache()[name]
        if key and key not in load_catalog():  # cache editable a mano o catálogo cambiado
            warn(f"cache apunta a {key!r}, que ya no está en el catálogo; se recalcula")
            del cache()[name]
        else:
            STATS["cache"] += 1
            if key:
                return key, "catalog_cache", 1.0
            STATS["unknown"] += 1
            return None, "unknown", 0.0

    scored = sorted(
        ((SequenceMatcher(None, name, n).ratio() * 100, k) for n, (k, _) in idx.items() if k),
        key=lambda t: -t[0],
    )
    best, key = scored[0] if scored else (0.0, None)
    rival = next((s for s, k in scored if k != key), 0.0)
    if best >= ACCEPT and best - rival >= MIN_GAP:
        STATS["catalog_fuzzy"] += 1
        remember(name, key, catalog)
        return key, "catalog_fuzzy", round(best / 100, 3)
    if best >= AMBIGUOUS:
        STATS["ambiguous"] += 1
        warn(f"producto ambiguo {producto!r}: {key} ({best:.0f}) vs siguiente ({rival:.0f})")
        return None, "ambiguous", round(best / 100, 3)
    STATS["unknown"] += 1
    remember(name, None, catalog)
    return None, "unknown", round(best / 100, 3)


def remember(name, key, catalog=None):
    if catalog is None:  # la cache es del catálogo oficial; no la ensucian los de prueba
        cache()[name] = key  # se persiste en report()/save_cache()


# ---------------------------------------------------------------- candidatos nuevos
def pending():
    try:
        return json.loads(PENDING_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def add_pending(producto, source_document=None, suggested_product=None, suggested_metadata=None):
    """Guarda un producto desconocido para revisión humana. Nunca toca el catálogo oficial."""
    name = normalize_product_name(producto)
    rows = pending()
    row = next((r for r in rows if r.get("normalized_product") == name), None)
    if row is not None and not suggested_product and not suggested_metadata:
        return row  # ya registrado y sin novedades: no reescribir el archivo
    if row is None:
        row = {"raw_product": str(producto), "normalized_product": name, "suggested_product": None,
               "suggested_metadata": {}, "source_document": source_document, "status": "pending_review"}
        rows.append(row)
    if suggested_product:
        row["suggested_product"] = suggested_product
    if suggested_metadata:
        row["suggested_metadata"] = {**row.get("suggested_metadata", {}), **suggested_metadata}
    PENDING_PATH.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    return row


# ---------------------------------------------------------------- enriquecimiento
def _missing(v):
    return v is None or v == NAN or (isinstance(v, str) and not v.strip())


def _same(a, b):
    """10.0 (así lo deja _clean) y 10 del catálogo no son un conflicto; el texto se compara laxo."""
    try:
        return float(a) == float(b)
    except (TypeError, ValueError):
        return str(a).strip().lower() == str(b).strip().lower()


def fill_price(entry):
    """Precio solo si el catálogo documenta fecha y fuente; si no, se deja NaN."""
    price = entry.get(PRICE_FIELD)
    if isinstance(price, dict) and price.get("reference_date") and price.get("source"):
        return price.get("value")
    return None


def enrich_from_product_catalog(record, catalog=None, source_document=None, unknowns=None):
    """Rellena SOLO los campos ausentes/NaN. -> (record, trace).

    trace: una entrada por campo con {field, value, method, source, product, confidence}.
    Nunca sobrescribe un valor del documento; si difiere del catálogo, avisa.
    """
    trace = []
    producto = record.get("producto", NAN)
    if _missing(producto):
        return record, trace
    STATS["products"] += 1

    key, method, confidence = find_product(producto, catalog)
    if key is None:  # desconocido o ambiguo: candidato a revisión, y a OpenRouter si hace falta
        name = normalize_product_name(producto)
        UNKNOWN[name] = str(producto)
        add_pending(producto, source_document)
        if unknowns is not None:
            bucket = "ambiguous_mappings" if method == "ambiguous" else "unknown_products"
            unknowns.add(bucket, {"raw_product": str(producto), "normalized_product": name,
                                  "reason": method, "confidence": confidence})
        return record, trace

    entry = (catalog or load_catalog())[key]
    source = f"{CATALOG_PATH.name}#{key}"
    canonico = entry.get("producto_canonico", key)
    for field in CATALOG_FIELDS:
        ref = entry.get(field)
        if ref is None:
            continue
        value = record.get(field, NAN)
        if _missing(value):
            record[field] = ref
            STATS["catalog_fills"] += 1
            trace.append({"field": field, "value": ref, "method": method, "source": source,
                          "product": canonico, "confidence": confidence})
        elif not _same(value, ref):
            warn(f"{canonico}: {field} del documento ({value!r}) difiere de la referencia del catálogo ({ref!r})")
            STATS["conflicts"] += 1
            if unknowns is not None:
                unknowns.add("conflicts", {"field": field, "producto": canonico,
                                           "document_value": value, "catalog_value": ref,
                                           "status": "conflict"})

    price = fill_price(entry)
    if price is not None and _missing(record.get(PRICE_FIELD, NAN)):
        record[PRICE_FIELD] = price
        trace.append({"field": PRICE_FIELD, "value": price, "method": method, "source": source,
                      "product": canonico, "confidence": confidence})
    return record, trace


def learn_unknown_products(items, trace=None, source_document=None, enrich=None):
    """Único uso de OpenRouter para datos referenciales: productos fuera del catálogo.

    UNA llamada por corrida con los nombres distintos; lo que el modelo propone se
    guarda como sugerencia en catalog_pending.json, nunca en el catálogo oficial.
    """
    todo = {}
    for i, item in enumerate(items):
        name = normalize_product_name(item.get("producto", ""))
        if name in UNKNOWN and any(_missing(item.get(f, NAN)) for f in CATALOG_FIELDS):
            todo.setdefault(UNKNOWN[name], []).append(i)
    if not todo:
        return items
    if enrich is None:
        from .llm import enrich_products as enrich
    STATS["openrouter_calls"] += 1
    STATS["openrouter_product_calls"] += 1
    try:
        data = enrich(sorted(todo))
    except Exception as e:  # el catálogo ya hizo su trabajo: un fallback caído no tumba la corrida
        warn(f"fallback OpenRouter falló ({e.__class__.__name__}); los desconocidos quedan en NaN")
        return items
    for producto, rows in todo.items():
        meta = data.get(producto)
        if not isinstance(meta, dict):
            continue
        meta = {k: v for k, v in meta.items() if k in CATALOG_FIELDS and not _missing(v)}
        add_pending(producto, source_document, suggested_product=producto, suggested_metadata=meta)
        for i in rows:
            for field, value in meta.items():
                if _missing(items[i].get(field, NAN)):
                    items[i][field] = value
                    STATS["openrouter_fills"] += 1
                    if trace is not None:
                        trace[i]["fields"][field] = {"field": field, "value": value, "method": "openrouter",
                                                     "source": "openrouter", "product": producto,
                                                     "confidence": None}
    return items


def metrics():
    lines = [f"{k}={STATS[k]}" for k in
             ("products", "catalog_exact", "catalog_alias", "catalog_fuzzy", "cache",
              "catalog_fills", "conflicts", "ambiguous", "unknown",
              "openrouter_calls", "openrouter_fills") if STATS[k]]
    lines.append(f"unknown_products={len(UNKNOWN)}")
    return " ".join(lines)


def pipeline_metrics():
    """Métricas del ciclo completo: cuánto se resolvió en local y cuánto se reutilizó."""
    total = STATS["products"]
    local = total - STATS["unknown"] - STATS["ambiguous"]
    hits = STATS["column_mapping_cache_hits"] + STATS["label_mapping_cache_hits"]
    lookups = hits + STATS["unknown_columns"] + STATS["unknown_labels"]
    # Llamadas evitadas: el patrón viejo era 1 llamada por bloque de 10 filas + 1 por hoja.
    avoided = max(0, -(-STATS["local_records"] // 10) - STATS["openrouter_calls"])
    lines = [f"{k}={STATS[k]}" for k in
             ("files_processed", "sheets_processed", "local_records", "column_mapping_cache_hits", "label_mapping_cache_hits",
              "qr_local", "unknown_columns", "unknown_labels", "reprocessed_files",
              "unresolved_after_learning", "openrouter_calls", "openrouter_column_mapping_calls",
              "openrouter_label_mapping_calls", "openrouter_product_calls",
              "openrouter_escape_calls", "prompt_tokens", "completion_tokens") if STATS[k]]
    lines.append(f"catalog_hits={sum(STATS[k] for k in ('catalog_exact', 'catalog_alias', 'catalog_fuzzy', 'cache'))}")
    lines.append(f"unknown_products={len(UNKNOWN)}")
    lines.append(f"local_resolution_rate={100 * local / total:.1f}%" if total else "local_resolution_rate=n/a")
    lines.append(f"knowledge_reuse_rate={100 * hits / lookups:.1f}%" if lookups else "knowledge_reuse_rate=n/a")
    lines.append(f"openrouter_avoided_calls={avoided}")
    return " ".join(lines)


def report():
    if STATS["products"]:
        print(f"catálogo: {metrics()}", file=sys.stderr)
    print(f"pipeline: {pipeline_metrics()}", file=sys.stderr)
    save_cache()
