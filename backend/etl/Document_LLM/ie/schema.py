"""Hace cumplir el esquema de 18 variables sobre lo que devuelva el LLM."""
import math
import re
import unicodedata

from .catalog import enrich_from_product_catalog, warn

META = ["nombre_organizacion", "provincia", "canton", "email", "area_contacto", "codigo_qr"]
FIELDS = [
    "categoria", "producto", "tipo_almacenamiento", "unidad_base",
    "vida_util_referencial_dias", "valor_referencial_usd_kg", "observacion_alergenos",
    "condicion_almacenamiento", "kg_recibidos", "unidades_recibidas", "peso_unitario_kg",
    "temperatura_recepcion_c",
]
NUMERIC = {
    "vida_util_referencial_dias", "valor_referencial_usd_kg", "kg_recibidos",
    "unidades_recibidas", "peso_unitario_kg", "temperatura_recepcion_c",
}
_NUM = re.compile(r"-?\d+(?:[.,]\d+)?")
NAN = "NaN"
TOLERANCE = 0.01  # 1%: redondeos del documento no son un conflicto
NOTE = "Vida útil estimada por categoría"
# Regla 5 del prompt; claves sin tildes y en singular (match por substring).
SHELF_LIFE = {"lacteo": 10, "hortaliza": 7, "verdura": 7, "fruta": 7, "carne": 5, "pescado": 5,
              "conserva": 365, "enlatado": 365, "grano": 180, "abarrote": 180, "congelado": 180}


def _fold(s):
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def _clean(v, numeric):
    if v is None or isinstance(v, bool) or (isinstance(v, float) and not math.isfinite(v)):
        return NAN
    if isinstance(v, str):
        v = v.strip()
        if v.lower() in ("", "nan", "null", "none", "n/a"):
            return NAN
    if not numeric:
        return str(v)
    if isinstance(v, (int, float)):
        return v
    try:
        # ponytail: "50,5" -> 50.5; miles con punto ("1.234,5") no soportado, añadir si aparece
        return float(v.replace(",", "."))
    except (ValueError, AttributeError):
        pass
    # Los documentos traen unidades pegadas: "4.2 °C", "20 kg", "USD 1,70".
    m = _NUM.search(v) if isinstance(v, str) else None
    return float(m.group().replace(",", ".")) if m else NAN


def _infer_shelf_life(item):
    if item["vida_util_referencial_dias"] != NAN:
        return
    text = _fold(f'{item["categoria"]} {item["producto"]}')
    for key, days in SHELF_LIFE.items():
        if key in text:
            item["vida_util_referencial_dias"] = days
            obs = item["observacion_alergenos"]
            if obs == NAN:
                item["observacion_alergenos"] = NOTE
            elif NOTE not in obs:
                item["observacion_alergenos"] = f"{obs.rstrip('. ')}. {NOTE}"
            return


def _quantities(item, unknowns=None):
    """kg = unidades x peso_unitario. El documento SIEMPRE manda. -> campo calculado o None.

    Si el documento trae los tres y no cuadran, se conserva el del documento y se
    registra el conflicto: nunca se corrige un dato explícito con un cálculo.
    """
    kg, units, unit_kg = (item[k] for k in ("kg_recibidos", "unidades_recibidas", "peso_unitario_kg"))
    if NAN in (units, unit_kg):
        return None
    computed = round(units * unit_kg, 6)
    if kg == NAN:
        item["kg_recibidos"] = computed
        return "kg_recibidos"
    if abs(kg - computed) > TOLERANCE * max(abs(kg), 1):
        if unknowns is not None:
            unknowns.add("conflicts", {"field": "kg_recibidos", "producto": item["producto"],
                                       "document_value": kg, "calculated_value": computed,
                                       "status": "conflict"})
        warn(f"{item['producto']}: kg_recibidos del documento ({kg}) != unidades x peso unitario ({computed})")
    return None


def _provenance(item, filled, calculated, origin, mapped=()):
    """De dónde salió cada valor: column_mapping / label_mapping / catalog_* / calculated / missing.

    `mapped` dice qué encabezado o etiqueta cruda alimentó el campo (Objetivo 12).
    """
    fields = {}
    for k in FIELDS:
        if k in filled:
            fields[k] = filled[k]
            continue
        method = "calculated" if k in calculated else ("missing" if item[k] == NAN else origin)
        entry = {"field": k, "value": item[k], "method": method}
        if method == origin and k in mapped:
            entry["mapping"] = mapped[k]
        fields[k] = entry
    return {"producto": item["producto"], "fields": fields}


def normalize(items, trace=None, source=None, unknowns=None, origin="document"):
    """Ítems de UN documento -> ítems con las 18 claves y metadatos compartidos.

    `trace` (lista opcional) recibe la procedencia de cada campo, en paralelo a la salida.
    `unknowns` (opcional) recibe conflictos y campos que quedaron en NaN.
    `origin` es el método de traza para los valores que vinieron del documento:
    column_mapping (CSV/Excel), label_mapping (PDF/DOCX) u openrouter (escape).
    """
    out = []
    for raw in items:
        if not isinstance(raw, dict):
            continue
        meta = raw.get("metadatos_proveedor")
        meta = meta if isinstance(meta, dict) else {}
        mapped = raw.get("_mapping")
        mapped = mapped if isinstance(mapped, dict) else {}
        item = {"metadatos_proveedor": {k: _clean(meta.get(k), False) for k in META}}
        item.update({k: _clean(raw.get(k), k in NUMERIC) for k in FIELDS})
        item, filled = enrich_from_product_catalog(item, source_document=source, unknowns=unknowns)
        before = item["vida_util_referencial_dias"]
        _infer_shelf_life(item)  # regla por categoría: solo si el catálogo no lo resolvió
        calculated = {"vida_util_referencial_dias"} if before != item["vida_util_referencial_dias"] else set()
        computed = _quantities(item, unknowns)
        if computed:
            calculated.add(computed)
        if unknowns is not None:
            for k in FIELDS:
                if item[k] == NAN:
                    unknowns.add("missing_fields", k)
        if trace is not None:
            trace.append(_provenance(item, {e["field"]: e for e in filled}, calculated, origin, mapped))
        out.append(item)
    shared = {
        k: next((i["metadatos_proveedor"][k] for i in out if i["metadatos_proveedor"][k] != NAN), NAN)
        for k in META
    }
    for i in out:
        i["metadatos_proveedor"] = dict(shared)
    return out
