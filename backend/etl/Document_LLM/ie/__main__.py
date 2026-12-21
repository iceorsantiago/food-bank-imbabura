"""CLI. Orquesta el ciclo: local -> unknowns -> aprender -> local -> JSON.

PRINCIPIO DE DISEÑO: el LLM no debe procesar repetidamente los datos. El LLM debe
enseñar al pipeline a interpretar estructuras desconocidas para que futuras
ejecuciones se resuelvan localmente.
"""
import argparse
import json
import sys
from pathlib import Path

from .catalog import report
from .resolver import MAX_LEARNING_ROUNDS, escape_to_llm, learn_missing_knowledge, run
from .unknowns import Unknowns


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python -m ie", description="Documentos de recepción -> JSON de 18 variables.")
    ap.add_argument("files", nargs="+", help="PDF, XLSX/XLSM, DOCX, CSV o imagen")
    ap.add_argument("-o", "--out", help="archivo JSON de salida (por defecto stdout)")
    ap.add_argument("--trace", help="archivo JSON con la procedencia de cada valor")
    ap.add_argument("--unknowns", help="archivo JSON con lo que no se pudo resolver en local")
    ap.add_argument("--rondas", type=int, default=MAX_LEARNING_ROUNDS,
                    help="rondas de aprendizaje por archivo (0 = solo local, sin tokens)")
    ap.add_argument("--sin-fallback", action="store_true", help="equivale a --rondas 0")
    args = ap.parse_args(argv)
    rondas = 0 if args.sin_fallback else args.rondas

    result, trace, pendiente = [], [], Unknowns()
    for f in args.files:
        print(f"{f}:", file=sys.stderr)
        items, tr, unknowns = run(f, rondas)
        escape = escape_to_llm(f, items) if rondas else None
        if escape:
            items, tr = escape
        result += items
        trace += tr
        for bucket, rows in unknowns.asdict().items():
            for row in rows:
                pendiente.add(bucket, row)
        print(f"  sin resolver en local: {unknowns}", file=sys.stderr)

    if rondas:  # productos desconocidos de TODA la corrida: una sola llamada agrupada
        learn_missing_knowledge(result, trace)
    report()

    text = json.dumps(result, ensure_ascii=False, indent=2)
    if args.trace:
        Path(args.trace).write_text(json.dumps(trace, ensure_ascii=False, indent=2), encoding="utf-8")
    if args.unknowns:
        Path(args.unknowns).write_text(json.dumps(pendiente.asdict(), ensure_ascii=False, indent=2),
                                       encoding="utf-8")
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")
    else:
        print(text)


if __name__ == "__main__":
    main()
