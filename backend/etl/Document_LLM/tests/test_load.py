import base64
import zipfile

import pandas as pd
import pytest
from PIL import Image

from ie.load import TABULAR_CHUNK, load

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def test_csv_is_chunked_and_every_chunk_keeps_header(tmp_path):
    f = tmp_path / "r.csv"
    rows = TABULAR_CHUNK + 5
    f.write_text("﻿Producto,Kg\n" + "".join(f"P{i},{i}\n" for i in range(rows)), encoding="utf-8")
    chunks = load(f)
    assert len(chunks) == 2
    assert all(c["text"].count("Producto,Kg") == 1 for c in chunks)
    assert "﻿" not in chunks[0]["text"]
    assert f"P{rows - 1},{rows - 1}" in chunks[1]["text"]
    assert chunks[0]["images"] == []


def test_excel_reads_every_sheet(tmp_path):
    f = tmp_path / "b.xlsx"
    with pd.ExcelWriter(f) as w:
        pd.DataFrame({"producto": ["Queso"]}).to_excel(w, sheet_name="Productos", index=False)
        pd.DataFrame({"kg": [1]}).to_excel(w, sheet_name="Lotes", index=False)
    texts = [c["text"] for c in load(f)]
    assert any("[HOJA Productos]" in t and "Queso" in t for t in texts)
    assert any("[HOJA Lotes]" in t for t in texts)


def test_docx_puts_header_before_body_and_flattens_tables(tmp_path):
    f = tmp_path / "a.docx"
    cell = lambda t: f"<w:tc><w:p><w:r><w:t>{t}</w:t></w:r></w:p></w:tc>"
    with zipfile.ZipFile(f, "w") as z:
        z.writestr("word/header1.xml", f"<w:hdr {W}><w:p><w:r><w:t>ASO. MANAB&#205;</w:t></w:r></w:p></w:hdr>")
        z.writestr("word/document.xml",
                   f"<w:document {W}><w:body><w:tbl><w:tr>{cell('Queso')}{cell('50')}</w:tr></w:tbl></w:body></w:document>")
    [c] = load(f)
    assert c["text"].index("ASO. MANABÍ") < c["text"].index("Queso")
    assert "Queso | 50" in c["text"]
    assert c["images"] == []


def test_image_becomes_data_url(tmp_path):
    f = tmp_path / "foto.png"
    Image.new("RGB", (4, 4)).save(f)
    [c] = load(f)
    assert c["images"][0].startswith("data:image/png;base64,")
    base64.b64decode(c["images"][0].split(",", 1)[1])


def test_scanned_pdf_sends_page_image(tmp_path):
    f = tmp_path / "scan.pdf"
    Image.new("RGB", (200, 200), "white").save(f)  # PDF sin capa de texto
    [c] = load(f)
    assert "[PÁGINA 1]" in c["text"]
    assert len(c["images"]) == 1 and c["images"][0].startswith("data:image/png;base64,")


def test_unsupported_extension(tmp_path):
    f = tmp_path / "x.txt"
    f.write_text("hola")
    with pytest.raises(ValueError, match="no soportado"):
        load(f)


def test_docx_respeta_el_salto_de_linea_dentro_de_un_parrafo(tmp_path):
    """Word usa <w:br/> para los saltos de un membrete. Sin esto las etiquetas se
    pegan entre sí ('...Antonio AnteProvincia: Imbabura') y solo se lee la primera."""
    f = tmp_path / "acta.docx"
    with zipfile.ZipFile(f, "w") as z:
        z.writestr("word/document.xml",
                   f"<w:document {W}><w:body><w:p><w:r>"
                   "<w:t>Organismo donante: ASO. ANTONIO ANTE</w:t><w:br/>"
                   "<w:t>Provincia: Imbabura</w:t><w:br/>"
                   "<w:t>Grados al ingreso: 6.5 &#176;C</w:t>"
                   "</w:r></w:p></w:body></w:document>")
    [c] = load(f)
    lineas = [l.strip() for l in c["text"].splitlines() if l.strip()]
    assert "Organismo donante: ASO. ANTONIO ANTE" in lineas
    assert "Provincia: Imbabura" in lineas
    assert "Grados al ingreso: 6.5 °C" in lineas
