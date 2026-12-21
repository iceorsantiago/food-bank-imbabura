"""Demostración EN VIVO de cómo el diccionario aprende y deja de gastar tokens.

    python demo_aprendizaje.py

Corre los 3 CSV sintéticos de `Datasets/sinteticos/` dos veces contra el modelo real:

    FASE 1  diccionario virgen   -> paga por las cabeceras que no conoce
    FASE 2  diccionario entrenado -> cero llamadas, todo local

La memoria de la demo vive en `demo/memoria/` (copia sembrada del diccionario del
repo) y se reinicia en cada ejecución, así que el resultado es reproducible y el
diccionario oficial del repo no se toca.
"""
import csv
import json
import os
import shutil
import sys
import time
from pathlib import Path

RAIZ = Path(__file__).parent
DEMO, SINT = RAIZ / "demo", RAIZ / "Datasets" / "sinteticos"
MEM, RES = DEMO / "memoria", DEMO / "resultados"
ARCHIVOS = sorted(SINT.glob("*.csv"))

# Solo se reinicia lo propio: `demo/benchmark/` es de benchmark.py y no se toca.
for d in (MEM, RES):
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
for origen, destino in (("mappings_columnas.json", "columnas.json"), ("mappings_labels.json", "labels.json")):
    shutil.copy(RAIZ / "ie" / origen, MEM / destino)
(MEM / "catalog_pending.json").write_text("[]", encoding="utf-8")
(MEM / "knowledge_pending.json").write_text("[]", encoding="utf-8")
os.environ.update(
    IE_MAPPINGS_COLUMNS=str(MEM / "columnas.json"), IE_MAPPINGS_LABELS=str(MEM / "labels.json"),
    IE_CATALOG_PENDING=str(MEM / "catalog_pending.json"), IE_CATALOG_CACHE=str(MEM / "cache.json"),
    IE_KNOWLEDGE_PENDING=str(MEM / "knowledge_pending.json"))

sys.path.insert(0, str(RAIZ))
from ie import llm, resolver                                    # noqa: E402  (tras fijar el entorno)
from ie.catalog import STATS, pipeline_metrics, save_cache      # noqa: E402
from ie.mappings import COLUMNS, MISS                           # noqa: E402
from ie.schema import FIELDS, META                              # noqa: E402

LLAMADAS = []


def espiar(nombre):
    """Envuelve una llamada real al modelo para contarla y registrar qué viajó."""
    real = getattr(llm, nombre)

    def envoltura(entrada, *a, **k):
        t0 = time.time()
        salida = real(entrada, *a, **k)
        LLAMADAS.append({"tipo": nombre, "entrada": entrada, "salida": salida,
                         "seg": round(time.time() - t0, 2)})
        return salida

    setattr(llm, nombre, envoltura)


for n in ("map_columns", "map_labels", "enrich_products"):
    espiar(n)


def desconocidas(path):
    with open(path, encoding="utf-8-sig") as f:
        return [c for c in next(csv.reader(f)) if COLUMNS.get(c) is MISS]


def diccionario():
    return json.loads((MEM / "columnas.json").read_text(encoding="utf-8"))


def corrida(fase, path):
    antes_llamadas, antes_dicc = len(LLAMADAS), set(diccionario())
    desc = desconocidas(path)
    items, trace, unk = resolver.run(path)
    nuevas = {k: v for k, v in diccionario().items() if k not in antes_dicc}
    fila = {
        "fase": fase, "archivo": path.name,
        "columnas_desconocidas_al_entrar": len(desc),
        "llamadas_al_modelo": len(LLAMADAS) - antes_llamadas,
        "mappings_aprendidos": len(nuevas),
        "items_extraidos": len(items),
        "kg_totales": round(sum(i["kg_recibidos"] for i in items
                                if isinstance(i["kg_recibidos"], (int, float))), 2),
        "tamano_diccionario": len(diccionario()),
        "unknown_products": len(unk.unknown_products),
    }
    print(f"  [{fase}] {path.name:42} desconocidas={fila['columnas_desconocidas_al_entrar']}  "
          f"llamadas={fila['llamadas_al_modelo']}  aprendido={fila['mappings_aprendidos']}  "
          f"ítems={fila['items_extraidos']}", file=sys.stderr)
    return fila, items, nuevas


def main():
    corridas, aprendido, salida = [], [], []
    for fase in ("1-virgen", "2-entrenado"):
        print(f"\n═══ FASE {fase} ═══", file=sys.stderr)
        for path in ARCHIVOS:
            fila, items, nuevas = corrida(fase, path)
            corridas.append(fila)
            aprendido += [{"fase": fase, "archivo": path.name, "columna_cruda": k,
                           "clave_del_esquema": v if v is not None else "(ninguna)"}
                          for k, v in sorted(nuevas.items())]
            if fase == "2-entrenado":
                salida += [{"archivo_origen": path.name, **i["metadatos_proveedor"],
                            **{k: i[k] for k in FIELDS}} for i in items]

    print("\n═══ productos fuera del catálogo: UNA llamada agrupada ═══", file=sys.stderr)
    n = len(LLAMADAS)
    resolver.learn_missing_knowledge(salida)
    print(f"  llamadas={len(LLAMADAS) - n}", file=sys.stderr)

    def escribir(nombre, filas, campos):
        with open(RES / nombre, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=campos)
            w.writeheader()
            w.writerows(filas)
        print(f"  {RES / nombre}  ({len(filas)} filas)", file=sys.stderr)

    print("\n═══ resultados ═══", file=sys.stderr)
    escribir("corridas.csv", corridas, list(corridas[0]))
    escribir("diccionario_aprendido.csv", aprendido, ["fase", "archivo", "columna_cruda", "clave_del_esquema"])
    escribir("salida_18_variables.csv", salida, ["archivo_origen", *META, *FIELDS])
    escribir("llamadas_al_modelo.csv",
             [{"n": i + 1, "tipo": c["tipo"], "segundos": c["seg"],
               "entrada": json.dumps(c["entrada"], ensure_ascii=False)[:400],
               "salida": json.dumps(c["salida"], ensure_ascii=False)[:400]}
              for i, c in enumerate(LLAMADAS)],
             ["n", "tipo", "segundos", "entrada", "salida"])
    (RES / "pendientes_revision_humana.json").write_text(
        (MEM / "catalog_pending.json").read_text(encoding="utf-8"), encoding="utf-8")

    save_cache()
    print(f"\ntotal de llamadas al modelo en toda la demo: {len(LLAMADAS)}", file=sys.stderr)
    print(f"pipeline: {pipeline_metrics()}", file=sys.stderr)


if __name__ == "__main__":
    main()
