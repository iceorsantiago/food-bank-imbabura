"""Controlled ETL: loads the Banco de Alimentos Imbabura workbook into PostgreSQL.

Two-phase, fail-closed import:
  1. Validate in memory (duplicate PKs, broken FKs, numeric-balance checks)
     against the raw workbook. Any violation aborts before touching the DB.
  2. Truncate and reload every table, in dependency order, inside one
     transaction. Postgres' own constraints (schema.sql) are a second,
     independent line of defense - if phase 1 misses something, the insert
     itself will fail and the transaction rolls back.

Usage:
    python import_from_excel.py --workbook ../../data/base_banco_alimentos_imbabura.xlsm
    (reads the Postgres connection string from --dsn, or the DATABASE_URL env var)

    python import_from_excel.py --validate-only
    (runs phase 1 only, no DB connection required - useful to sanity-check a
    new/updated workbook before anyone touches the database)
"""
import argparse
import datetime
import math
import os
import re
import sys
from pathlib import Path

import pandas as pd

DEFAULT_WORKBOOK = Path(__file__).resolve().parents[2] / "data" / "base_banco_alimentos_imbabura.xlsm"


def none_if_nan(v):
    if v is None:
        return None
    if isinstance(v, float) and math.isnan(v):
        return None
    if pd.isna(v):
        return None
    return v


#: Origen del calendario de Excel. Es 30/12/1899 y no 31/12: Excel arrastra el
#: bug de Lotus que da por bueno un 29 de febrero de 1900 que nunca existio.
EXCEL_EPOCH = datetime.date(1899, 12, 30)


def to_date(v):
    """Convierte a date lo que traiga la celda, o falla diciendo por que.

    pd.Timestamp(46000) no devuelve una fecha de 2025: lee el numero como
    nanosegundos desde 1970 y devuelve 1970-01-01. Un libro guardado con las
    fechas como numero de serie -cosa que pasa al reexportarlo desde otra
    herramienta- entraba entero con todas las fechas en la epoca, sin un solo
    aviso, y el sistema seguia calculando dias en bodega sobre esa mentira.
    Mejor rechazar el libro que importarlo mal.
    """
    v = none_if_nan(v)
    if v is None:
        return None
    if isinstance(v, pd.Timestamp):
        return v.date()
    if isinstance(v, datetime.datetime):
        return v.date()
    if isinstance(v, datetime.date):
        return v
    if isinstance(v, bool):
        raise ValueError(f"Fecha invalida: {v!r}")
    if isinstance(v, (int, float)) or hasattr(v, "dtype"):
        serie = float(v)
        # 1 = 31/12/1899; 100000 llega al ano 2173. Fuera de ahi no es una fecha.
        if not 1 <= serie <= 100000:
            raise ValueError(f"Numero fuera del rango de fechas de Excel: {v!r}")
        return EXCEL_EPOCH + datetime.timedelta(days=int(serie))
    texto = str(v).strip()
    if not texto:
        return None
    # ISO primero, porque no es ambiguo: con dayfirst, "2026-03-01" se leeria
    # como 3 de enero. El resto (dd/mm/aaaa, que es como escribe el libro) si
    # necesita dayfirst, o "01/03/2026" entraria como 3 de enero.
    iso = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", texto)
    if iso:
        try:
            return datetime.date(int(iso.group(1)), int(iso.group(2)), int(iso.group(3)))
        except ValueError as e:
            raise ValueError(f"Fecha ilegible: {v!r}") from e
    ts = pd.to_datetime(texto, dayfirst=True, errors="coerce")
    if pd.isna(ts):
        raise ValueError(f"Fecha ilegible: {v!r}")
    return ts.date()


def load_sheets(workbook_path: Path) -> dict[str, pd.DataFrame]:
    print(f"Reading {workbook_path} ...")
    sheets = pd.read_excel(workbook_path, sheet_name=None, engine="openpyxl")
    required = ["Donantes", "Productos", "Donaciones", "Lotes", "Organizaciones",
                "Entregas", "Detalle_entregas", "Incidencias"]
    missing = [s for s in required if s not in sheets]
    if missing:
        raise ValueError(f"Workbook is missing expected sheet(s): {missing}")
    return sheets


def validate(sheets: dict[str, pd.DataFrame]) -> list[str]:
    """Returns a list of human-readable problems. Empty list == safe to import."""
    problems = []

    donantes = sheets["Donantes"]
    productos = sheets["Productos"]
    donaciones = sheets["Donaciones"]
    lotes = sheets["Lotes"]
    orgs = sheets["Organizaciones"]
    entregas = sheets["Entregas"]
    detalle = sheets["Detalle_entregas"]
    incid = sheets["Incidencias"]

    pk_checks = [
        (donantes, "id_donante", "Donantes"),
        (productos, "id_producto", "Productos"),
        (donaciones, "id_donacion", "Donaciones"),
        (lotes, "id_lote", "Lotes"),
        (orgs, "id_organizacion", "Organizaciones"),
        (entregas, "id_entrega", "Entregas"),
        (detalle, "id_detalle", "Detalle_entregas"),
        (incid, "id_incidencia", "Incidencias"),
    ]
    for df, key, name in pk_checks:
        dups = df[key][df[key].duplicated()].tolist()
        nulls = int(df[key].isna().sum())
        if dups:
            problems.append(f"{name}.{key}: duplicate values {dups}")
        if nulls:
            problems.append(f"{name}.{key}: {nulls} null primary key(s)")

    fk_checks = [
        (donaciones, "id_donante", donantes["id_donante"], "Donaciones.id_donante -> Donantes"),
        (lotes, "id_donacion", donaciones["id_donacion"], "Lotes.id_donacion -> Donaciones"),
        (lotes, "id_donante", donantes["id_donante"], "Lotes.id_donante -> Donantes"),
        (lotes, "id_producto", productos["id_producto"], "Lotes.id_producto -> Productos"),
        (entregas, "id_organizacion", orgs["id_organizacion"], "Entregas.id_organizacion -> Organizaciones"),
        (detalle, "id_entrega", entregas["id_entrega"], "Detalle_entregas.id_entrega -> Entregas"),
        (detalle, "id_lote", lotes["id_lote"], "Detalle_entregas.id_lote -> Lotes"),
        (detalle, "id_donante", donantes["id_donante"], "Detalle_entregas.id_donante -> Donantes"),
        (detalle, "id_producto", productos["id_producto"], "Detalle_entregas.id_producto -> Productos"),
        (detalle, "id_organizacion", orgs["id_organizacion"], "Detalle_entregas.id_organizacion -> Organizaciones"),
    ]
    for df, col, parent_series, label in fk_checks:
        bad = df[~df[col].isin(parent_series)]
        if len(bad):
            problems.append(f"{label}: {len(bad)} row(s) with unresolved reference, e.g. {bad[col].head(3).tolist()}")

    # Detalle_entregas.id_donante must always match the id_donante already
    # recorded on the lote it references (denormalized-but-must-agree field).
    merged = detalle.merge(lotes[["id_lote", "id_donante"]], on="id_lote", suffixes=("_det", "_lote"))
    mismatch = merged[merged.id_donante_det != merged.id_donante_lote]
    if len(mismatch):
        problems.append(f"Detalle_entregas.id_donante disagrees with Lotes.id_donante for {len(mismatch)} row(s)")

    # Incidencias.tipo_entidad must resolve against the matching parent table.
    parent_map = {"Lote": (lotes, "id_lote"), "Donacion": (donaciones, "id_donacion"),
                  "Donación": (donaciones, "id_donacion"), "Entrega": (entregas, "id_entrega")}
    unknown_tipos = set(incid["tipo_entidad"].unique()) - set(parent_map.keys())
    if unknown_tipos:
        problems.append(f"Incidencias.tipo_entidad has unrecognized value(s): {unknown_tipos}")
    for tipo, (parent_df, parent_key) in parent_map.items():
        sub = incid[incid.tipo_entidad == tipo]
        bad = sub[~sub.id_entidad.isin(parent_df[parent_key])]
        if len(bad):
            problems.append(f"Incidencias with tipo_entidad={tipo}: {len(bad)} row(s) with unresolved id_entidad")

    # Numeric balance checks on Lotes.
    calc = (lotes.kg_recibidos - lotes.kg_descartados - lotes.kg_aceptados).abs()
    bad_rows = lotes[calc > 0.01]
    if len(bad_rows):
        problems.append(f"Lotes: kg_recibidos != kg_descartados + kg_aceptados for {len(bad_rows)} row(s)")

    dist_sum = detalle.groupby("id_lote").kg_entregados.sum()
    lote_declared = lotes.set_index("id_lote")["kg_distribuidos"]
    diff = (dist_sum.reindex(lote_declared.index).fillna(0) - lote_declared).abs()
    bad_rows = diff[diff > 0.5]
    if len(bad_rows):
        problems.append(f"Lotes.kg_distribuidos disagrees with sum(Detalle_entregas.kg_entregados) for {len(bad_rows)} lote(s)")

    return problems


def incidencias_parent_columns(row) -> tuple:
    """Maps the workbook's tipo_entidad/id_entidad pair onto the redesigned
    (id_lote, id_donacion, id_entrega) nullable-FK columns."""
    tipo = row["tipo_entidad"]
    entidad = row["id_entidad"]
    if tipo == "Lote":
        return entidad, None, None
    if tipo in ("Donacion", "Donación"):
        return None, entidad, None
    if tipo == "Entrega":
        return None, None, entidad
    raise ValueError(f"Unrecognized tipo_entidad: {tipo!r}")


TABLE_ORDER = ["donantes", "productos", "organizaciones", "donaciones", "lotes",
               "entregas", "detalle_entregas", "incidencias", "catalogos", "diccionario"]


def upsert(cur, table: str, pk_cols: list[str], columns: list[str], rows: list[tuple]) -> None:
    """INSERT ... ON CONFLICT (pk) DO UPDATE for every non-key column.

    Deliberately NOT a truncate-and-reload: this table may be referenced by
    eventos_trazabilidad (QR scan history), which is operational data created
    after import and must survive re-running this script on an updated
    workbook. Upserting also means re-running the ETL is always safe.
    Note: rows removed from the workbook are NOT deleted from the database by
    this script - only added or updated. Delete those manually if needed.
    """
    import psycopg2.extras as pgx

    update_cols = [c for c in columns if c not in pk_cols]
    set_clause = ", ".join(f"{c} = EXCLUDED.{c}" for c in update_cols)
    sql = f"""
        INSERT INTO {table} ({', '.join(columns)})
        VALUES %s
        ON CONFLICT ({', '.join(pk_cols)}) DO UPDATE SET {set_clause}
    """
    pgx.execute_values(cur, sql, rows)


def run_import(sheets: dict[str, pd.DataFrame], dsn: str) -> dict[str, int]:
    """Importa las hojas validadas y devuelve conteos por tabla."""
    import psycopg2

    conn = psycopg2.connect(dsn)
    conn.set_client_encoding("UTF8")
    try:
        with conn:
            with conn.cursor() as cur:
                donantes = sheets["Donantes"]
                upsert(cur, "donantes", ["id_donante"],
                       ["id_donante", "nombre_organizacion", "tipo_actor", "sector", "provincia",
                        "canton", "periodicidad_informe", "formato_preferido", "area_contacto",
                        "email_ficticio", "estado_relacion", "fecha_alta"],
                       [(r.id_donante, r.nombre_organizacion, r.tipo_actor, r.sector, r.provincia,
                         r.canton, r.periodicidad_informe, r.formato_preferido, r.area_contacto,
                         r.email_ficticio, r.estado_relacion, to_date(r.fecha_alta))
                        for r in donantes.itertuples()])

                productos = sheets["Productos"]
                upsert(cur, "productos", ["id_producto"],
                       ["id_producto", "categoria", "producto", "tipo_almacenamiento", "unidad_base",
                        "vida_util_referencial_dias", "valor_referencial_usd_kg",
                        "observacion_alergenos", "condicion_almacenamiento", "estado"],
                       [(r.id_producto, r.categoria, r.producto, r.tipo_almacenamiento, r.unidad_base,
                         none_if_nan(r.vida_util_referencial_dias), none_if_nan(r.valor_referencial_usd_kg),
                         r.observacion_alergenos, r.condicion_almacenamiento, r.estado)
                        for r in productos.itertuples()])

                orgs = sheets["Organizaciones"]
                upsert(cur, "organizaciones", ["id_organizacion"],
                       ["id_organizacion", "nombre_organizacion", "tipo_organizacion", "provincia",
                        "canton", "poblacion_prioritaria", "beneficiarios_estimados", "prioridad",
                        "area_contacto", "email_ficticio", "estado"],
                       [(r.id_organizacion, r.nombre_organizacion, r.tipo_organizacion, r.provincia,
                         r.canton, r.poblacion_prioritaria, none_if_nan(r.beneficiarios_estimados),
                         r.prioridad, r.area_contacto, r.email_ficticio, r.estado)
                        for r in orgs.itertuples()])

                donaciones = sheets["Donaciones"]
                upsert(cur, "donaciones", ["id_donacion"],
                       ["id_donacion", "id_donante", "fecha_registro", "fecha_retiro", "fecha_recepcion",
                        "canal", "motivo_recuperacion", "centro_recepcion", "numero_acta",
                        "kg_declarados", "estado_donacion", "responsable_recepcion", "observaciones"],
                       [(r.id_donacion, r.id_donante, to_date(r.fecha_registro), to_date(r.fecha_retiro),
                         to_date(r.fecha_recepcion), r.canal, r.motivo_recuperacion, r.centro_recepcion,
                         r.numero_acta, none_if_nan(r.kg_declarados), r.estado_donacion,
                         r.responsable_recepcion, r.observaciones)
                        for r in donaciones.itertuples()])

                lotes = sheets["Lotes"]
                upsert(cur, "lotes", ["id_lote"],
                       ["id_lote", "id_donacion", "id_donante", "fecha_recepcion", "id_producto",
                        "categoria", "producto", "lote_origen", "fecha_caducidad_preferente",
                        "kg_recibidos", "kg_aceptados", "kg_descartados", "motivo_descarte",
                        "unidades_recibidas", "peso_unitario_kg", "temperatura_recepcion_c",
                        "resultado_control_calidad", "ubicacion_almacenamiento",
                        "valor_referencial_usd_kg", "valor_recuperado_usd", "kg_distribuidos",
                        "kg_saldo", "estado_lote"],
                       [(r.id_lote, r.id_donacion, r.id_donante, to_date(r.fecha_recepcion), r.id_producto,
                         r.categoria, r.producto, r.lote_origen, to_date(r.fecha_caducidad_preferente),
                         none_if_nan(r.kg_recibidos), none_if_nan(r.kg_aceptados), none_if_nan(r.kg_descartados),
                         r.motivo_descarte, none_if_nan(r.unidades_recibidas), none_if_nan(r.peso_unitario_kg),
                         none_if_nan(r.temperatura_recepcion_c), r.resultado_control_calidad,
                         r.ubicacion_almacenamiento, none_if_nan(r.valor_referencial_usd_kg),
                         none_if_nan(r.valor_recuperado_usd), none_if_nan(r.kg_distribuidos),
                         none_if_nan(r.kg_saldo), r.estado_lote)
                        for r in lotes.itertuples()])

                entregas = sheets["Entregas"]
                upsert(cur, "entregas", ["id_entrega"],
                       ["id_entrega", "fecha_entrega", "id_organizacion", "canton", "ruta",
                        "responsable_entrega", "cargo_receptor", "numero_comprobante", "estado_entrega",
                        "kg_entregados", "raciones_estimadas", "personas_alcanzadas_estimadas",
                        "valor_entregado_usd", "observaciones"],
                       [(r.id_entrega, to_date(r.fecha_entrega), r.id_organizacion, r.canton, r.ruta,
                         r.responsable_entrega, r.cargo_receptor, r.numero_comprobante, r.estado_entrega,
                         none_if_nan(r.kg_entregados), none_if_nan(r.raciones_estimadas),
                         none_if_nan(r.personas_alcanzadas_estimadas), none_if_nan(r.valor_entregado_usd),
                         r.observaciones)
                        for r in entregas.itertuples()])

                detalle = sheets["Detalle_entregas"]
                upsert(cur, "detalle_entregas", ["id_detalle"],
                       ["id_detalle", "id_entrega", "fecha_entrega", "id_lote", "id_donante",
                        "id_producto", "categoria", "id_organizacion", "kg_entregados",
                        "unidades_equivalentes", "raciones_estimadas", "valor_entregado_usd", "destino_uso"],
                       [(r.id_detalle, r.id_entrega, to_date(r.fecha_entrega), r.id_lote, r.id_donante,
                         r.id_producto, r.categoria, r.id_organizacion, none_if_nan(r.kg_entregados),
                         none_if_nan(r.unidades_equivalentes), none_if_nan(r.raciones_estimadas),
                         none_if_nan(r.valor_entregado_usd), r.destino_uso)
                        for r in detalle.itertuples()])

                incid = sheets["Incidencias"]
                incid_rows = []
                for r in incid.itertuples():
                    id_lote, id_donacion, id_entrega = incidencias_parent_columns(
                        {"tipo_entidad": r.tipo_entidad, "id_entidad": r.id_entidad}
                    )
                    incid_rows.append((r.id_incidencia, id_lote, id_donacion, id_entrega,
                                        to_date(r.fecha_incidencia), r.tipo_incidencia, r.severidad,
                                        r.accion_aplicada, r.estado_incidencia, to_date(r.fecha_cierre),
                                        r.observaciones))
                upsert(cur, "incidencias", ["id_incidencia"],
                       ["id_incidencia", "id_lote", "id_donacion", "id_entrega", "fecha_incidencia",
                        "tipo_incidencia", "severidad", "accion_aplicada", "estado_incidencia",
                        "fecha_cierre", "observaciones"],
                       incid_rows)

                # Hojas de metadatos (opcionales en el libro): catálogos de
                # valores y diccionario de campos. Upsert por su PK compuesta.
                # .get() porque el libro puede no traer las columnas opcionales.
                catalogos = sheets.get("Catalogos")
                if catalogos is not None:
                    upsert(cur, "catalogos", ["catalogo", "codigo_o_valor"],
                           ["catalogo", "codigo_o_valor", "descripcion"],
                           [(f.get("catalogo"), f.get("codigo_o_valor"),
                             none_if_nan(f.get("descripcion")))
                            for f in (r._asdict() for r in catalogos.itertuples())])
                diccionario = sheets.get("Diccionario")
                if diccionario is not None:
                    upsert(cur, "diccionario", ["tabla", "campo"],
                           ["tabla", "campo", "tipo", "requerido", "definicion"],
                           [(f.get("tabla"), f.get("campo"), none_if_nan(f.get("tipo")),
                             none_if_nan(f.get("requerido")), none_if_nan(f.get("definicion")))
                            for f in (r._asdict() for r in diccionario.itertuples())])

                print("Import committed. Row counts:")
                conteos = {}
                for table in TABLE_ORDER:
                    cur.execute(f"SELECT count(*) FROM {table};")
                    conteos[table] = cur.fetchone()[0]
                    print(f"  {table}: {conteos[table]}")

                print("\nCross-check (should print 0 rows each - any output means drift):")
                cur.execute("SELECT * FROM v_lotes_saldo_calculado "
                            "WHERE abs(kg_distribuidos_importado - kg_distribuidos_calculado) > 0.5;")
                print(f"  v_lotes_saldo_calculado drift: {len(cur.fetchall())}")
                cur.execute("SELECT * FROM v_entregas_totales_calculado "
                            "WHERE abs(kg_entregados_importado - kg_entregados_calculado) > 0.5;")
                print(f"  v_entregas_totales_calculado drift: {len(cur.fetchall())}")
                return conteos
    finally:
        conn.close()


def cargar_workbook(workbook_path: Path, dsn: str) -> dict[str, int]:
    """Pipeline completo reutilizable por POST /api/carga.

    Lee, valida en memoria (fail-closed: cualquier problema aborta antes de
    tocar la DB) e importa. Devuelve conteos por tabla. Lanza ValueError con
    la lista de problemas si el libro no es válido.
    """
    sheets = load_sheets(Path(workbook_path))
    problems = validate(sheets)
    if problems:
        raise ValueError("; ".join(problems[:20]))
    if not dsn:
        raise ValueError("Falta DATABASE_URL.")
    return run_import(sheets, dsn)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--workbook", type=Path, default=DEFAULT_WORKBOOK,
                         help=f"Path to the .xlsm workbook (default: {DEFAULT_WORKBOOK})")
    parser.add_argument("--dsn", default=os.environ.get("DATABASE_URL"),
                         help="PostgreSQL connection string. Defaults to $DATABASE_URL.")
    parser.add_argument("--validate-only", action="store_true",
                         help="Run validation only, do not connect to any database.")
    args = parser.parse_args()

    if not args.workbook.exists():
        raise SystemExit(f"Workbook not found: {args.workbook}")

    try:
        sheets = load_sheets(args.workbook)
    except ValueError as e:
        raise SystemExit(str(e))

    print("Validating workbook (primary keys, foreign keys, numeric balances) ...")
    problems = validate(sheets)
    if problems:
        print(f"\n{len(problems)} problem(s) found - aborting import:\n")
        for p in problems:
            print(f"  - {p}")
        sys.exit(1)
    print("Validation passed: no duplicate keys, no broken references, all balances reconcile.")

    if args.validate_only:
        return

    if not args.dsn:
        raise SystemExit("No PostgreSQL DSN given. Pass --dsn or set the DATABASE_URL env var, "
                          "e.g. postgresql://user:password@localhost:5432/kernel_nutritivo")

    run_import(sheets, args.dsn)


if __name__ == "__main__":
    main()
