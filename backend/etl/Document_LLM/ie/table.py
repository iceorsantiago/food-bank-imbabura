"""Ruta LOCAL para CSV/Excel: cero llamadas al LLM.

PRINCIPIO DE DISEÑO: el modelo no debe procesar repetidamente los datos. Aquí las
filas se convierten SIEMPRE en código, usando mappings ya aprendidos. Lo único que
puede necesitar al modelo es el significado de un encabezado nuevo, y eso se
reporta en `unknowns.unknown_columns` para que resolver.py lo aprenda UNA vez.
"""
import re
import sys

from .mappings import COLUMNS, MISS
from .schema import META

SAMPLES = 3  # valores de ejemplo por columna desconocida: contexto mínimo para el modelo
PLACEHOLDER = re.compile(r"^Unnamed: \d+$")  # pandas rellena así las hojas sin encabezado
MIN_SCHEMA_KEYS = 2  # claves reconocidas que hacen de una tabla una recepción plausible


def samples(df, col):
    """Hasta 3 valores distintos y no vacíos: suficiente para reconocer la columna."""
    values = df[col].dropna().astype(str).str.strip()
    return list(dict.fromkeys(values[values != ""]))[:SAMPLES]


def map_header(df, unknowns=None, preguntar=None):
    """Encabezados -> {columna: clave}, usando solo la memoria local. -> (mapping, desconocidas).

    Las columnas nunca vistas van a unknowns.unknown_columns con nombre, dtype y
    3 muestras. Dos columnas que apuntan a la misma clave son ambiguas: no se decide.

    `preguntar` fuerza o impide reportar las desconocidas; por defecto decide la
    heurística de abajo.
    """
    mapping, unknown, used = {}, [], {}
    for col in df.columns:
        if PLACEHOLDER.match(str(col)):
            continue  # no es un encabezado: preguntar por él sería gastar tokens en ruido
        target = COLUMNS.get(col)
        if target is MISS:
            unknown.append(col)
        elif target is None:
            continue  # conocida y sin correspondencia en el esquema
        elif target in used:
            if unknowns is not None:
                unknowns.add("ambiguous_mappings", {
                    "target": target, "candidates": [used[target], col],
                    "reason": "dos columnas apuntan a la misma clave"})
        else:
            used[target] = col
            mapping[col] = target
    # Solo se pregunta por las hojas que parecen de recepción: o tienen producto, o
    # reconocemos al menos MIN_SCHEMA_KEYS claves del esquema. Entregas, Incidencias o un
    # diccionario de datos mapean 0 claves y no gastan un solo token; en cambio un donante
    # nuevo que llama "Artículo" a su producto SÍ pregunta, que es justo cuando hace falta
    # aprender: sin esto la tabla entera se descartaba en silencio.
    if preguntar is None:
        preguntar = "producto" in mapping.values() or len(mapping) >= MIN_SCHEMA_KEYS
    if unknowns is not None and preguntar:
        for col in unknown:
            unknowns.add("unknown_columns", {
                "column": str(col), "samples": samples(df, col), "dtype": str(df[col].dtype)})
    return mapping, unknown


def rows_to_items(df, mapping):
    if "producto" not in mapping.values():
        return []  # sin columna de producto no es una tabla de ítems (p. ej. Entregas, Catalogos)
    items = []
    for row in df.to_dict("records"):
        item = {"metadatos_proveedor": {}, "_mapping": {}}
        for col, key in mapping.items():
            target = item["metadatos_proveedor"] if key in META else item
            target[key] = row[col]
            item["_mapping"][key] = str(col)  # traza: qué encabezado alimentó el campo
        items.append(item)
    return items


def table_items(path, unknowns=None):
    """CSV/XLSX/XLSM -> ítems crudos. Cero tokens, siempre."""
    from .catalog import STATS
    from .load import frames  # import local: load.py importa pandas/pdfplumber, pesados

    items = []
    for name, df in frames(path).items():
        STATS["sheets_processed"] += 1
        df = df.dropna(how="all")
        if df.empty:
            continue
        mapping, unknown = map_header(df, unknowns)
        rows = rows_to_items(df, mapping)
        items += rows
        print(f"  {name}: {len(rows)} ítem(s) de {len(df)} fila(s); "
              f"{len(mapping)} columna(s) mapeada(s), {len(unknown)} desconocida(s)", file=sys.stderr)
    return items


# ---------------------------------------------------------------- tablas dentro de documentos
# load.py aplana las tablas de PDF y DOCX a filas "celda | celda | celda". Leerlas
# aquí, con la MISMA memoria de encabezados que el CSV, es lo que evita mandar el
# documento entero al modelo.
def pipe_tables(text):
    """Texto con filas 'a | b | c' -> [DataFrame]. Una tabla necesita encabezado y ≥1 fila."""
    import pandas as pd

    tables, block = [], []
    for line in text.splitlines() + [""]:  # el "" final cierra el último bloque
        if "|" in line:
            block.append([c.strip() for c in line.strip().strip("|").split("|")])
            continue
        if len(block) >= 2:
            head = block[0]
            ancho = len(head)
            if all(head) and len(set(head)) == ancho:  # encabezado sin celdas vacías ni repetidas
                rows = [(r + [""] * ancho)[:ancho] for r in block[1:]]
                tables.append(pd.DataFrame(rows, columns=head).replace({"": None}))  # el dict evita el replace(method=) legacy
        block = []
    return tables


def text_table_items(chunks, unknowns=None):
    """Tablas de PDF/DOCX -> ítems. Cero tokens: usa mappings_columnas.json."""
    items = []
    for chunk in chunks:
        for df in pipe_tables(chunk["text"]):
            # preguntar=True: en un acta la tabla ES la recepción. Provincia y cantón
            # viven en el membrete, no en la tabla, así que la heurística de map_header
            # (que cuenta claves reconocidas EN LA TABLA) nunca se dispararía y el acta
            # entera se perdería. Un bloque con pipes que no sea una recepción se
            # descarta igual en rows_to_items, que exige columna de producto.
            mapping, _ = map_header(df, unknowns, preguntar=True)
            items += rows_to_items(df, mapping)
    return items
