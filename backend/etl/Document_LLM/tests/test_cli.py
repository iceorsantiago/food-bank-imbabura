import json

from ie import __main__ as cli


def _csv(tmp_path, name, header="Producto,Categ.\n", row="Queso Fresco,Lácteos\n"):
    f = tmp_path / name
    f.write_text(header + row, encoding="utf-8")
    return f


def test_24_stdout_es_solo_json_de_18_campos(tmp_path, capsys):
    cli.main([str(_csv(tmp_path, "a.csv")), "--rondas", "0"])
    out = capsys.readouterr().out
    assert out.lstrip().startswith("[") and out.rstrip().endswith("]")
    [item] = json.loads(out)
    assert len(item) == 13 and len(item["metadatos_proveedor"]) == 6  # 12 campos + 6 metadatos
    assert item["producto"] == "Queso Fresco" and item["vida_util_referencial_dias"] == 10


def test_26_logs_solo_por_stderr(tmp_path, capsys):
    cli.main([str(_csv(tmp_path, "a.csv")), "--rondas", "0"])
    cap = capsys.readouterr()
    json.loads(cap.out)  # stdout parsea: ni una línea de log se coló
    assert "pipeline:" in cap.err


def test_metadatos_no_se_mezclan_entre_documentos(tmp_path):
    a = _csv(tmp_path, "a.csv", "Producto,Correo\n", "Queso Fresco,a@x.ec\n")
    b = _csv(tmp_path, "b.csv", "Producto,Correo\n", "Papa,b@x.ec\n")
    out = tmp_path / "o.json"
    cli.main([str(a), str(b), "--rondas", "0", "-o", str(out)])
    data = json.loads(out.read_text(encoding="utf-8"))
    assert [d["metadatos_proveedor"]["email"] for d in data] == ["a@x.ec", "b@x.ec"]


def test_25_trace_y_unknowns_a_disco(tmp_path):
    f = _csv(tmp_path, "a.csv", "Producto,Columna_Rara\n", "Queso Fresco,7\n")
    trace, unk = tmp_path / "t.json", tmp_path / "u.json"
    cli.main([str(f), "--rondas", "0", "--trace", str(trace), "--unknowns", str(unk), "-o", str(tmp_path / "o.json")])
    [t] = json.loads(trace.read_text(encoding="utf-8"))
    assert t["fields"]["producto"]["method"] == "column_mapping"
    assert t["fields"]["categoria"]["method"].startswith("catalog_")
    cols = json.loads(unk.read_text(encoding="utf-8"))["unknown_columns"]
    assert [c["column"] for c in cols] == ["Columna_Rara"] and cols[0]["samples"] == ["7"]
