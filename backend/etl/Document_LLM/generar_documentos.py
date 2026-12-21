"""Genera los documentos sintéticos de `Datasets/sinteticos/` en 4 formatos.

    python generar_documentos.py

Una sola fuente de verdad (DONANTES) produce XLSX, DOCX y PDF. Por eso el
benchmark puede medir exactitud: sabe exactamente qué debía salir.

Usa pandoc y libreoffice, que son herramientas de generación: NO son dependencias
del pipeline y no están en requirements.txt.
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pandas as pd

SINT = Path(__file__).parent / "Datasets" / "sinteticos"

# (producto, unidades, peso_unitario_kg, precio_usd_kg)
DONANTES = [
    {"id": "donante_d_panaderia_atuntaqui", "formato": "xlsx",
     "org": "Panadería Atuntaqui Cía. Ltda.", "provincia": "Imbabura", "canton": "Atuntaqui",
     "temp": 21.0, "email": "donaciones@panatuntaqui.ec", "area": "Producción",
     "etiquetas": {"org": "Entidad que dona", "provincia": "Provincia", "canton": "Cantón",
                   "email": "Correo institucional", "area": "Área que entrega"},
     "cabeceras": {"producto": "Ítem donado", "unidades": "Cajas recibidas",
                   "peso": "Kg por caja", "precio": "Costo ref. por kg", "temp": "Temp. al recibir"},
     "filas": [("Pan", 120, 0.45, 0.60), ("Galletas", 200, 0.25, 0.85), ("Harina de maíz", 40, 25, 1.20),
               ("Avena", 60, 0.5, 1.05), ("Quinua", 15, 30, 3.40)]},

    {"id": "donante_e_finca_urcuqui", "formato": "pdf-con-bordes",
     "org": "Finca Santa Marta de Urcuquí", "provincia": "Imbabura", "canton": "Urcuquí",
     "temp": 17.4, "email": "acopio@santamarta.ec", "area": "Bodega de acopio",
     "etiquetas": {"org": "Entidad remitente", "provincia": "Provincia", "canton": "Cantón",
                   "email": "Correo de contacto", "area": "Área responsable",
                   "temp": "Termómetro de ingreso"},
     "cabeceras": {"producto": "Denominación del ítem", "unidades": "Sacos recibidos",
                   "peso": "Peso por saco (kg)", "precio": "Precio referencia USD"},
     "filas": [("Papa", 30, 25, 0.44), ("Yuca", 18, 30, 0.50), ("Camote", 22, 25, 0.52),
               ("Zanahoria", 26, 20, 0.38), ("Cebolla paiteña", 14, 22, 0.55)]},

    {"id": "donante_f_asociacion_antonio_ante", "formato": "docx",
     "org": "Asociación Agrícola Antonio Ante", "provincia": "Imbabura", "canton": "Antonio Ante",
     "temp": 6.5, "email": "contacto@agroantonioante.ec", "area": "Recepción de frío",
     "etiquetas": {"org": "Organismo donante", "provincia": "Provincia", "canton": "Lugar de origen",
                   "email": "Correo de contacto", "area": "Área responsable",
                   "temp": "Grados al ingreso"},
     "cabeceras": {"producto": "Producto entregado", "unidades": "Fundas",
                   "peso": "Kg por funda", "precio": "Referencia USD/kg"},
     "filas": [("Brócoli", 40, 12, 0.72), ("Lechuga", 55, 8, 0.45), ("Mora", 30, 5, 2.80),
               ("Tomate riñón", 35, 18, 0.65), ("Pimiento", 25, 10, 0.80)]},

    # Mismo contenido que E, pero con la tabla SIN líneas: pdfplumber no la reconoce
    # como tabla y la ruta local no consigue productos. Es el caso que obliga al escape.
    {"id": "donante_g_acta_sin_bordes", "formato": "pdf-sin-bordes",
     "org": "Finca Santa Marta de Urcuquí", "provincia": "Imbabura", "canton": "Urcuquí",
     "temp": 17.4, "email": "acopio@santamarta.ec", "area": "Bodega de acopio",
     "etiquetas": {"org": "Entidad remitente", "provincia": "Provincia", "canton": "Cantón",
                   "email": "Correo de contacto", "area": "Área responsable",
                   "temp": "Termómetro de ingreso"},
     "cabeceras": {"producto": "Denominación del ítem", "unidades": "Sacos recibidos",
                   "peso": "Peso por saco (kg)", "precio": "Precio referencia USD"},
     "filas": [("Papa", 30, 25, 0.44), ("Yuca", 18, 30, 0.50), ("Camote", 22, 25, 0.52),
               ("Zanahoria", 26, 20, 0.38), ("Cebolla paiteña", 14, 22, 0.55)]},
]


def verdad(d):
    """Lo que el pipeline DEBE extraer de este documento. El benchmark mide contra esto."""
    return [{"nombre_organizacion": d["org"], "provincia": d["provincia"], "canton": d["canton"],
             "producto": p, "unidades_recibidas": float(u), "peso_unitario_kg": float(pk),
             "valor_referencial_usd_kg": float(v), "kg_recibidos": round(u * pk, 6),
             "temperatura_recepcion_c": float(d["temp"])}
            for p, u, pk, v in d["filas"]]


def _tabla(d):
    c = d["cabeceras"]
    cols = [c["producto"], c["unidades"], c["peso"], c["precio"]]
    return cols, [[p, u, pk, v] for p, u, pk, v in d["filas"]]


def _membrete(d):
    e = d["etiquetas"]
    pares = [(e["org"], d["org"]), (e["provincia"], d["provincia"]), (e["canton"], d["canton"]),
             (e["email"], d["email"]), (e["area"], d["area"])]
    if "temp" in e:
        pares.append((e["temp"], f'{d["temp"]} °C'))
    return pares


def _correr(cmd, cwd):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"falló {cmd[0]}: {r.stderr[:400]}")


def escribir_xlsx(d, destino):
    cols, filas = _tabla(d)
    c = d["cabeceras"]
    extra = {**{k: v for k, v in _membrete(d)}, c["temp"]: d["temp"]}
    df = pd.DataFrame([dict(zip(cols, f), **extra) for f in filas])
    df.to_excel(destino, sheet_name="Recepcion", index=False)


def escribir_docx(d, destino):
    cols, filas = _tabla(d)
    md = ["**ACTA DE RECEPCIÓN DE DONACIÓN**", ""]
    md += [f"{k}: {v}  " for k, v in _membrete(d)] + [""]
    md += ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    md += ["| " + " | ".join(str(x) for x in f) + " |" for f in filas]
    tmp = destino.parent / f"{destino.stem}.md"
    tmp.write_text("\n".join(md), encoding="utf-8")
    _correr(["pandoc", tmp.name, "-o", destino.name], destino.parent)
    tmp.unlink()


def escribir_pdf(d, destino, bordes):
    cols, filas = _tabla(d)
    borde = ' border="1" cellpadding="5" style="border-collapse:collapse"' if bordes else ' cellpadding="5"'
    html = ['<html><head><meta charset="utf-8"></head><body style="font-family:sans-serif">',
            "<h3>ACTA DE RECEPCIÓN DE DONACIÓN</h3><p>"]
    html += [f"{k}: {v}<br>" for k, v in _membrete(d)]
    html += ["</p>", f"<table{borde}><tr>"] + [f"<td>{c}</td>" for c in cols] + ["</tr>"]
    for f in filas:
        html += ["<tr>"] + [f"<td>{x}</td>" for x in f] + ["</tr>"]
    html += ["</table></body></html>"]
    tmp = destino.parent / f"{destino.stem}.html"
    tmp.write_text("\n".join(html), encoding="utf-8")
    _correr(["soffice", "--headless", "--convert-to", "pdf", tmp.name, "--outdir", "."], destino.parent)
    tmp.unlink()


def main():
    SINT.mkdir(parents=True, exist_ok=True)
    if not (shutil.which("pandoc") and shutil.which("soffice")):
        sys.exit("hacen falta pandoc y libreoffice para generar DOCX/PDF")
    verdades = {}
    for d in DONANTES:
        ext = d["formato"].split("-")[0]
        destino = SINT / f'{d["id"]}.{ext}'
        {"xlsx": escribir_xlsx, "docx": escribir_docx}.get(
            ext, lambda dd, de: escribir_pdf(dd, de, bordes="con-bordes" in dd["formato"]))(d, destino)
        verdades[destino.name] = verdad(d)
        print(f'  {destino.name:44} {d["formato"]:16} {len(d["filas"])} filas', file=sys.stderr)
    (SINT / "verdad.json").write_text(json.dumps(verdades, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"  {SINT / 'verdad.json'} (ground truth del benchmark)", file=sys.stderr)


if __name__ == "__main__":
    main()
