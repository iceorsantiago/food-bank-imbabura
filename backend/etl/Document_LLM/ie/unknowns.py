"""Lo que el procesamiento local NO pudo resolver, en categorías explícitas.

PRINCIPIO DE DISEÑO: OpenRouter no debe procesar repetidamente los datos.
OpenRouter debe enseñar al pipeline a interpretar estructuras desconocidas para
que futuras ejecuciones se resuelvan localmente.

Esta estructura es el ÚNICO insumo que viaja al modelo. Si algo no está aquí,
no se envía.
"""
import json
from dataclasses import dataclass, field, fields

BUCKETS = ("missing_fields", "unknown_columns", "unknown_labels",
           "unknown_products", "ambiguous_mappings", "conflicts")


@dataclass
class Unknowns:
    """Un bucket por tipo de desconocido; ver BUCKETS.

    missing_fields      claves del esquema que siguen en NaN tras el proceso local
    unknown_columns     columnas de CSV/XLSX cuyo significado no conocemos
    unknown_labels      etiquetas `label: valor` de PDF/DOCX/OCR sin mapear
    unknown_products    productos fuera de catalogo_productos.json
    ambiguous_mappings  dos o más destinos plausibles: el sistema NO decide
    conflicts           dos fuentes dan valores distintos para el mismo campo
    """

    missing_fields: list = field(default_factory=list)
    unknown_columns: list = field(default_factory=list)
    unknown_labels: list = field(default_factory=list)
    unknown_products: list = field(default_factory=list)
    ambiguous_mappings: list = field(default_factory=list)
    conflicts: list = field(default_factory=list)

    def add(self, bucket, entry):
        """Agrega sin duplicar: la misma columna desconocida aparece en cada fila."""
        rows = getattr(self, bucket)
        if entry not in rows:
            rows.append(entry)
        return entry

    def __bool__(self):
        return any(getattr(self, f.name) for f in fields(self))

    def asdict(self):
        return {f.name: getattr(self, f.name) for f in fields(self)}

    def __str__(self):
        counts = {k: len(v) for k, v in self.asdict().items() if v}
        return json.dumps(counts, ensure_ascii=False) if counts else "{}"
