"""Nuestro pipeline contra la LÍNEA BASE `documento -> LLM -> todas las filas`.

    python benchmark.py

Mide, por archivo y por sistema: segundos, peticiones al modelo, tokens realmente
gastados (los que reporta el proveedor, no una estimación), ítems extraídos y
exactitud contra `Datasets/sinteticos/verdad.json`.

Los tres sistemas comparados:

  nuestro-frio      diccionario recién sembrado: paga por las cabeceras nuevas
  nuestro-caliente  diccionario ya entrenado: cero peticiones
  linea-base        `llm.extract()`, el documento entero al modelo, cada vez

Para aislar exactamente lo que aporta el DICCIONARIO, los tres pasan después por
el mismo `schema.normalize` (catálogo, reglas y cálculos). La única diferencia es
quién interpreta la estructura: el diccionario o el modelo.
"""
import csv
import json
import os
import shutil
import sys
import time
from pathlib import Path

RAIZ = Path(__file__).parent
SINT, BENCH = RAIZ / "Datasets" / "sinteticos", RAIZ / "demo" / "benchmark"
MEM, RES = BENCH / "memoria", BENCH / "resultados"
shutil.rmtree(BENCH, ignore_errors=True)
MEM.mkdir(parents=True), RES.mkdir(parents=True)
os.environ.update(
    IE_MAPPINGS_COLUMNS=str(MEM / "columnas.json"), IE_MAPPINGS_LABELS=str(MEM / "labels.json"),
    IE_CATALOG_PENDING=str(MEM / "catalog_pending.json"), IE_CATALOG_CACHE=str(MEM / "cache.json"),
    IE_KNOWLEDGE_PENDING=str(MEM / "knowledge_pending.json"))

sys.path.insert(0, str(RAIZ))
from ie import llm, resolver                                    # noqa: E402
from ie.catalog import STATS, normalize_product_name            # noqa: E402
from ie.load import load                                        # noqa: E402
from ie.mappings import COLUMNS, LABELS                         # noqa: E402
from ie.schema import NAN, normalize                            # noqa: E402

ARCHIVOS = sorted(p for p in SINT.iterdir() if p.suffix.lower() in (".csv", ".xlsx", ".docx", ".pdf"))
VERDAD = json.loads((SINT / "verdad.json").read_text(encoding="utf-8"))
CAMPOS = ("nombre_organizacion", "provincia", "canton", "producto", "unidades_recibidas",
          "peso_unitario_kg", "valor_referencial_usd_kg", "kg_recibidos", "temperatura_recepcion_c")
META = ("nombre_organizacion", "provincia", "canton")
PETICIONES = []


def instrumentar():
    """Cuenta TODAS las peticiones HTTP al modelo, incluidos los reintentos."""
    completions = llm._client().chat.completions
    real = completions.create

    def create(**kw):
        PETICIONES.append(kw.get("model"))
        return real(**kw)

    completions.create = create


def sembrar():
    """Diccionario virgen: copia del oficial del repo. El del repo no se toca."""
    for origen, destino in (("mappings_columnas.json", "columnas.json"),
                            ("mappings_labels.json", "labels.json")):
        shutil.copy(RAIZ / "ie" / origen, MEM / destino)
    for s, n in ((COLUMNS, "columnas.json"), (LABELS, "labels.json")):
        s.path, s._data, s._dirty = MEM / n, None, False
    for f in ("catalog_pending.json", "knowledge_pending.json"):
        (MEM / f).write_text("[]", encoding="utf-8")


def igual(a, b):
    if a == NAN or a is None:
        return False
    try:
        return abs(float(a) - float(b)) <= 0.01 * max(abs(float(b)), 1)
    except (TypeError, ValueError):
        return normalize_product_name(a) == normalize_product_name(b)


def exactitud(items, esperados):
    """Empareja por producto y cuenta campos correctos. -> (aciertos, total, filas_encontradas)."""
    if not esperados:
        return None, None, None
    por_producto = {normalize_product_name(i["producto"]): i for i in items if i["producto"] != NAN}
    aciertos = total = encontradas = 0
    for esp in esperados:
        total += len(CAMPOS)
        item = por_producto.get(normalize_product_name(esp["producto"]))
        if item is None:
            continue
        encontradas += 1
        for c in CAMPOS:
            valor = item["metadatos_proveedor"][c] if c in META else item[c]
            aciertos += igual(valor, esp[c])
    return aciertos, total, encontradas


def medir(sistema, path, accion):
    t0, p0 = time.perf_counter(), len(PETICIONES)
    tok0 = (STATS["prompt_tokens"], STATS["completion_tokens"])
    try:
        items = accion()
        error = ""
    except Exception as e:
        items, error = [], f"{type(e).__name__}: {e}"[:120]
    seg = round(time.perf_counter() - t0, 2)
    ac, tot, enc = exactitud(items, VERDAD.get(path.name))
    fila = {
        "archivo": path.name, "formato": path.suffix.lstrip("."), "sistema": sistema,
        "segundos": seg, "peticiones_al_modelo": len(PETICIONES) - p0,
        "prompt_tokens": STATS["prompt_tokens"] - tok0[0],
        "completion_tokens": STATS["completion_tokens"] - tok0[1],
        "items": len(items),
        "filas_esperadas": len(VERDAD.get(path.name, [])) or "",
        "filas_encontradas": enc if enc is not None else "",
        "campos_correctos": ac if ac is not None else "",
        "campos_evaluados": tot if tot is not None else "",
        "exactitud_pct": round(100 * ac / tot, 1) if tot else "",
        "error": error,
    }
    print(f"  {sistema:17} {path.name:42} {seg:6.2f}s  peticiones={fila['peticiones_al_modelo']}  "
          f"tokens={fila['prompt_tokens']}+{fila['completion_tokens']}  ítems={len(items)}  "
          f"exactitud={fila['exactitud_pct']}{'  ' + error if error else ''}", file=sys.stderr)
    return fila


def nuestro(path):
    """Exactamente lo que hace el CLI: proceso local, una ronda de aprendizaje y,
    si aun así no salió ni un producto, el escape al modelo."""
    items, _, _ = resolver.run(path)
    escape = resolver.escape_to_llm(path, items)
    return escape[0] if escape else items


def linea_base(path):
    """El patrón que este pipeline evita: el documento entero al modelo, cada vez."""
    return normalize(llm.extract(load(path)), source=str(path), origin="openrouter")


def main():
    instrumentar()
    filas = []
    for path in ARCHIVOS:
        print(f"\n─── {path.name} ───", file=sys.stderr)
        sembrar()
        filas.append(medir("nuestro-frio", path, lambda p=path: nuestro(p)))
        filas.append(medir("nuestro-caliente", path, lambda p=path: nuestro(p)))
        filas.append(medir("linea-base", path, lambda p=path: linea_base(p)))

    with open(RES / "benchmark.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(filas[0]))
        w.writeheader()
        w.writerows(filas)

    resumen = []
    for sistema in ("nuestro-frio", "nuestro-caliente", "linea-base"):
        g = [f for f in filas if f["sistema"] == sistema]
        ev = sum(f["campos_evaluados"] or 0 for f in g)
        resumen.append({
            "sistema": sistema, "archivos": len(g),
            "segundos_total": round(sum(f["segundos"] for f in g), 2),
            "peticiones_al_modelo": sum(f["peticiones_al_modelo"] for f in g),
            "prompt_tokens": sum(f["prompt_tokens"] for f in g),
            "completion_tokens": sum(f["completion_tokens"] for f in g),
            "items": sum(f["items"] for f in g),
            "exactitud_pct": round(100 * sum(f["campos_correctos"] or 0 for f in g) / ev, 1) if ev else "",
            "errores": sum(1 for f in g if f["error"]),
        })
    with open(RES / "benchmark_resumen.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(resumen[0]))
        w.writeheader()
        w.writerows(resumen)

    print("\n═══ RESUMEN ═══", file=sys.stderr)
    for r in resumen:
        print(f"  {r['sistema']:17} {r['segundos_total']:7.2f}s  peticiones={r['peticiones_al_modelo']:3}  "
              f"tokens={r['prompt_tokens']}+{r['completion_tokens']:<6}  ítems={r['items']:3}  "
              f"exactitud={r['exactitud_pct']}%  errores={r['errores']}", file=sys.stderr)
    print(f"\n  {RES}/benchmark.csv y benchmark_resumen.csv", file=sys.stderr)


if __name__ == "__main__":
    main()
