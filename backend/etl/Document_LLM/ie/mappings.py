"""Memoria local de mappings: nombre crudo -> clave del esquema.

PRINCIPIO DE DISEÑO: OpenRouter no debe procesar repetidamente los datos.
OpenRouter debe enseñar al pipeline a interpretar estructuras desconocidas para
que futuras ejecuciones se resuelvan localmente.

Dos memorias separadas y persistentes:
  COLUMNS  encabezados de CSV/XLSX  -> mappings_columnas.json
  LABELS   etiquetas de PDF/DOCX/OCR -> mappings_labels.json

Una vez aprendido, "Precio Unit." cuesta 0 tokens para siempre.
"""
import json
import os
import re
import sys
from pathlib import Path

from .catalog import STATS, fold, warn
from .schema import FIELDS, META

DIR = Path(__file__).parent
VALID = set(META) | set(FIELDS)
MISS = object()  # "nunca visto", distinto de None ("visto y no corresponde a nada")

_logged = set()


class Store:
    """{nombre normalizado: clave del esquema o None}, respaldado por un JSON."""

    def __init__(self, path, kind):
        self.path, self.kind = Path(path), kind  # kind: COLUMN_MAPPING / LABEL_MAPPING
        self._data, self._dirty = None, False

    def data(self):
        if self._data is None:
            try:
                self._data = json.loads(self.path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                self._data = {}
        return self._data

    def get(self, raw):
        """-> clave del esquema, None (irrelevante) o MISS (desconocido)."""
        value = self.data().get(fold(raw), MISS)
        if value is not MISS:
            STATS[f"{self.kind.lower()}_cache_hits"] += 1
            self._log(f"cache hit: {raw} -> {value}")
        return value

    def learn(self, raw, target):
        """Guarda un mapping validado. -> True si se aceptó."""
        if target is not None and target not in VALID:
            warn(f"{self.kind}: {target!r} no es clave del esquema; se descarta {raw!r}")
            return False
        key = fold(raw)
        if not key:
            return False
        old = self.data().get(key, MISS)
        if old is not MISS and old != target:
            warn(f"{self.kind}: {raw!r} ya apunta a {old!r}; se ignora la propuesta {target!r}")
            return False
        if old is not MISS:
            return False  # ya lo sabíamos, nada que escribir
        self._data[key] = target
        self._dirty = True
        self._log(f"aprendido: {raw} -> {target}")
        return True

    def save(self):
        if self._dirty:
            self.path.write_text(
                json.dumps(self._data, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8")
            self._dirty = False

    def _log(self, msg):
        line = f"{self.kind} {msg}"
        if line not in _logged:  # el mismo encabezado se consulta en cada hoja/fila
            _logged.add(line)
            print(line, file=sys.stderr)


COLUMNS = Store(os.getenv("IE_MAPPINGS_COLUMNS", DIR / "mappings_columnas.json"), "COLUMN_MAPPING")
LABELS = Store(os.getenv("IE_MAPPINGS_LABELS", DIR / "mappings_labels.json"), "LABEL_MAPPING")


def save_all():
    COLUMNS.save()
    LABELS.save()


# ---------------------------------------------------------------- etiquetas de texto
# ponytail: solo pares "Etiqueta: valor" en una línea. Tablas dentro del PDF y
# formularios en varias columnas quedan para el escape a llm.extract().
_PAIR = re.compile(r"^[\s•*\-]*([^\s:|][^:\n|]{1,39}?)\s*:[ \t]*(\S[^\n]*?)[ \t]*$", re.M)


def label_pairs(text):
    """Texto plano -> [(etiqueta, valor, línea completa)]."""
    return [(m.group(1).strip(), m.group(2).strip(), m.group(0).strip()) for m in _PAIR.finditer(text)]


def label_items(chunks, unknowns=None):
    """Bloques de texto -> [ítem] usando solo mappings ya conocidos.

    Las etiquetas sin mapear van a unknowns.unknown_labels con contexto mínimo
    (etiqueta, valor y la línea donde aparece). Cero tokens.
    """
    item = {"metadatos_proveedor": {}, "_mapping": {}}
    for chunk in chunks:
        for label, value, line in label_pairs(chunk["text"]):
            target = LABELS.get(label)
            if target is MISS:
                if unknowns is not None:
                    unknowns.add("unknown_labels", {"label": label, "value": value, "context": line})
                continue
            if target is None:
                continue
            dest = item["metadatos_proveedor"] if target in META else item
            if target not in dest:  # la primera aparición manda
                dest[target] = value
                item["_mapping"][target] = label
    return [item] if item["_mapping"] else []


# ---------------------------------------------------------------- revisión humana
PENDING_PATH = Path(os.getenv("IE_KNOWLEDGE_PENDING", DIR / "knowledge_pending.json"))


def pending_knowledge(entry):
    """Sugerencia del modelo que NO es conocimiento seguro -> revisión humana.

    Nada de aquí entra en la memoria activa: se promueve a mano.
    """
    try:
        rows = json.loads(PENDING_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        rows = []
    if entry not in rows:
        rows.append(entry)
        PENDING_PATH.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    return entry
