"""Archivo heterogéneo -> bloques {"text", "images"} listos para el LLM."""
import base64
import html
import io
import mimetypes
import re
import zipfile
from pathlib import Path

import pandas as pd
import pdfplumber

TABULAR_CHUNK = 10  # filas por llamada; los modelos free tardan ~30 s/fila
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp", ".gif"}


def _data_url(data, mime):
    return f"data:{mime};base64,{base64.b64encode(data).decode()}"


def frames(path):
    """CSV/Excel -> {nombre_hoja: DataFrame}."""
    p = Path(path)
    if p.suffix.lower() == ".csv":
        return {p.name: pd.read_csv(p, dtype=str, encoding="utf-8-sig")}
    return pd.read_excel(p, sheet_name=None, dtype=str)


def _chunks(name, df):
    df = df.dropna(how="all")
    return [
        {"text": f"[HOJA {name}] filas {i + 1}-{i + len(part)}\n{part.to_csv(index=False)}", "images": []}
        for i in range(0, len(df), TABULAR_CHUNK)
        for part in [df.iloc[i:i + TABULAR_CHUNK]]
    ]


def _pdf(path):
    # ponytail: todo el PDF en un solo bloque (membrete + tablas juntos); partir por páginas si excede el contexto
    texts, images = [], []
    with pdfplumber.open(path) as pdf:
        for n, page in enumerate(pdf.pages, 1):
            text = page.extract_text() or ""
            tables = "\n\n".join(
                "\n".join(" | ".join(c or "" for c in row) for row in t) for t in page.extract_tables()
            )
            texts.append(f"[PÁGINA {n}]\n{text}\n{tables}".strip())
            if n == 1 or len(text.strip()) < 20:  # pág. 1 (logos/QR) y páginas escaneadas van como imagen
                buf = io.BytesIO()
                page.to_image(resolution=150).original.save(buf, "PNG")
                images.append(_data_url(buf.getvalue(), "image/png"))
    return [{"text": "\n\n".join(texts), "images": images}]


def _docx(path):
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        parts = (sorted(n for n in names if re.fullmatch(r"word/header\d*\.xml", n))
                 + ["word/document.xml"]
                 + sorted(n for n in names if re.fullmatch(r"word/footer\d*\.xml", n)))
        xml = "\n".join(z.read(n).decode("utf-8") for n in parts)
    # <w:br/> y <w:cr/> son los saltos de línea DENTRO de un párrafo: es como Word
    # escribe un membrete. Sin esto las etiquetas se pegan y solo se lee la primera.
    xml = re.sub(r"<w:(?:br|cr)\b[^>]*/?>", "\n", xml)
    xml = re.sub(r"</w:p>\s*</w:tc>", " | ", xml)
    xml = re.sub(r"</w:tr>|</w:p>", "\n", xml)
    return html.unescape(re.sub(r"<[^>]+>", "", xml))


def load(path):
    p = Path(path)
    ext = p.suffix.lower()
    if ext in (".csv", ".xlsx", ".xlsm"):
        return [c for name, df in frames(p).items() for c in _chunks(name, df)]
    if ext == ".pdf":
        return _pdf(p)
    if ext == ".docx":
        return [{"text": _docx(p), "images": []}]
    if ext in IMAGE_EXT:
        return [{"text": f"[IMAGEN] {p.name}", "images": [_data_url(p.read_bytes(), mimetypes.guess_type(p.name)[0])]}]
    raise ValueError(f"Formato no soportado: {ext}")


def read_qr(path):
    """Lee el QR con OpenCV, en local. -> texto o None.

    Gastar una llamada a un modelo de visión solo para leer un QR es exactamente
    el patrón que este pipeline evita.
    """
    import cv2
    import numpy as np

    p = Path(path)
    ext = p.suffix.lower()
    images = []
    if ext in IMAGE_EXT:
        images = [cv2.imread(str(p))]
    elif ext == ".pdf":
        with pdfplumber.open(p) as pdf:
            for page in pdf.pages[:2]:  # el QR vive en la cabecera o el pie de la primera hoja
                images.append(cv2.cvtColor(np.array(page.to_image(resolution=200).original), cv2.COLOR_RGB2BGR))
    detector = cv2.QRCodeDetector()
    for img in images:
        if img is None:
            continue
        text, *_ = detector.detectAndDecode(img)
        if text:
            return text
    return None
