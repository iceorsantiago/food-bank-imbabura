# Kernel Nutritivo - backend / database

PostgreSQL is the persistent source of truth. SQL views expose operational
aggregates; the frontend also builds scoped reports from authenticated API records.

## Running it locally

One command lifts everything (Postgres + schema + seed + API):

```bash
cd backend
docker compose up --build
```

Startup order is enforced: `db` (healthy) → `etl` (one-shot import of
`data/base_banco_alimentos_imbabura.xlsm`, idempotent upsert) → `api`
(only starts if the import exits 0 — fail-closed by design). Smoke test:
`GET localhost:8000/api/salud`, then authenticate before requesting
`GET localhost:8000/api/catalogos` (Fundación only).

Notes:

- `db/schema.sql` is applied via `initdb.d` **only on a fresh volume**.
  To rebuild from scratch: `docker compose down -v && docker compose up --build`.
  Without `-v` the schema is kept and the seed upserts onto existing rows.
- If the workbook fails validation, `etl` exits 1 and the API never
  starts — check `docker compose logs etl`. Validate a new workbook
  without touching the DB: `python etl/import_from_excel.py --validate-only`
  (needs `pip install -r requirements.txt` + the repo `data/` file).
- Native alternative (no Docker): create Postgres yourself, set
  `DATABASE_URL=postgresql://kernel:kernel_dev_password@localhost:5432/kernel_nutritivo`
  in `.env` (see `.env.example`), then `psql ... -f db/schema.sql`,
  `python etl/import_from_excel.py`, `flask --app api.app run -p 8000`.
   Routes: `GET /api/salud`, `GET /api/catalogos?tipo=donantes,productos,organizaciones,lotes`
   (lotes = solo con saldo, para el form de entrega),
   `POST /api/ingresos` (body `{donacion, lotes[], incidencia|null}`,
   same column names as below; one transaction, `409` on duplicate
   id/acta, `400` on rejected CHECK/FK),
   `POST /api/entregas` (body `{entrega, lineas[]}`; the server derives
   `id_donante/id_producto/raciones/valor` from each lote, validates stock
   and chronology, and sums the header rollups; `400` on insufficient
   stock, `409` on duplicate id/comprobante),
   `GET /api/impacto/:idDonante` (`{mensual, categorias}` from
   `v_impacto_donante_mensual` / `v_impacto_donante_categoria` — what the
   donor report asserts, read straight from SQL).
   Frontend: set `VITE_API_URL=http://localhost:8000` (see root
   `.env.example`); it defaults to `http://localhost:8000`. Saving requires the API.

## DBeaver connection

| Field    | Value                    |
|----------|--------------------------|
| Host     | localhost                |
| Port     | 5432                     |
| Database | kernel_nutritivo         |
| User     | kernel                   |
| Password | kernel_dev_password      |

## Schema reference for the frontend team

Everything below reflects `db/schema.sql`. If a column can be `NULL`, forms
should not force it to be filled. IDs (`id_donante`, `id_lote`, ...) are
plain text business keys (e.g. `DON-001`, `LOT-00001`) - the ETL preserves
whatever the source data uses, so a new record's ID needs to follow the same
`PREFIX-####` convention as its table (see each table's ID pattern below) or
just be any unique string if you're generating new ones from the app.

### Tables a form is likely to create or edit

**`donantes`** - benefactor/donor directory. ID pattern: `DON-###`.
| column | type | required | notes |
|---|---|---|---|
| id_donante | text | yes (PK) | |
| nombre_organizacion | text | no | |
| tipo_actor | text | no | free text in source data (`Donante de alimentos`, `Donante y aliado`, `Aliado logistico` observed) |
| sector | text | no | |
| provincia, canton | text | no | |
| periodicidad_informe | text | no | must be one of `Mensual`, `Bimestral`, `Trimestral` |
| formato_preferido | text | no | |
| area_contacto | text | no | |
| email_ficticio | text | no | |
| estado_relacion | text | no | must be one of `Activo`, `En seguimiento` |
| fecha_alta | date | no | |

**`productos`** - food product catalog. ID pattern: `PRO-###`.
| column | type | required | notes |
|---|---|---|---|
| id_producto | text | yes (PK) | |
| categoria, producto | text | no | e.g. `Frutas` / `Banano` |
| tipo_almacenamiento | text | no | `Ambiente`, `Refrigerado`, `Seco` observed |
| unidad_base | text | no | defaults to `kg` |
| vida_util_referencial_dias | integer | no | |
| valor_referencial_usd_kg | numeric | no | |
| observacion_alergenos | text | no | |
| condicion_almacenamiento | text | no | |
| estado | text | no | |

**`organizaciones`** - beneficiary organizations. ID pattern: `ORG-###`.
| column | type | required | notes |
|---|---|---|---|
| id_organizacion | text | yes (PK) | |
| nombre_organizacion, tipo_organizacion | text | no | |
| provincia, canton | text | no | |
| poblacion_prioritaria | text | no | e.g. `Familias`, `Ninez` |
| beneficiarios_estimados | integer | no | |
| prioridad | text | no | free text (`Media`, `Alta` observed) |
| area_contacto, email_ficticio, estado | text | no | |

**`donaciones`** - one recovery/pickup event from a donor. ID pattern: `REC-####`.
| column | type | required | notes |
|---|---|---|---|
| id_donacion | text | yes (PK) | |
| id_donante | text | **yes (FK -> donantes)** | |
| fecha_registro, fecha_retiro | date | no | |
| fecha_recepcion | date | **yes** | |
| canal | text | no | e.g. `Convenio recurrente` |
| motivo_recuperacion | text | no | |
| centro_recepcion | text | no | which warehouse |
| numero_acta | text | no | must be unique if present |
| kg_declarados | numeric | no | |
| estado_donacion | text | no | |
| responsable_recepcion, observaciones | text | no | |

**`lotes`** - the traceability unit: one product batch within a donation. ID pattern: `LOT-#####`.
This is what a QR code identifies.
| column | type | required | notes |
|---|---|---|---|
| id_lote | text | yes (PK) | what the QR encodes |
| id_donacion | text | **yes (FK -> donaciones)** | |
| id_donante | text | **yes (FK -> donantes)** | |
| fecha_recepcion | date | **yes** | |
| id_producto | text | **yes (FK -> productos)** | |
| categoria, producto | text | no | copied from productos at intake, for reporting |
| lote_origen | text | no | |
| fecha_caducidad_preferente | date | no | |
| kg_recibidos, kg_aceptados, kg_descartados | numeric | no | DB enforces `aceptados + descartados = recibidos` |
| motivo_descarte | text | no | |
| unidades_recibidas, peso_unitario_kg, temperatura_recepcion_c | numeric | no | |
| resultado_control_calidad | text | no | must be `Apto` or `Rechazado` |
| ubicacion_almacenamiento | text | no | |
| valor_referencial_usd_kg, valor_recuperado_usd | numeric | no | |
| kg_distribuidos, kg_saldo | numeric | no | rollups - see "read-only" note below |
| estado_lote | text | no | must be `Disponible`, `Distribución parcial`, or `Distribuido` |

**`entregas`** - a delivery event/header, always to exactly one organization. ID pattern: `ENT-#####`.
| column | type | required | notes |
|---|---|---|---|
| id_entrega | text | yes (PK) | |
| fecha_entrega | date | **yes** | |
| id_organizacion | text | **yes (FK -> organizaciones)** | |
| canton, ruta | text | no | |
| responsable_entrega, cargo_receptor | text | no | |
| numero_comprobante | text | no | must be unique if present |
| estado_entrega | text | no | |
| kg_entregados, raciones_estimadas, personas_alcanzadas_estimadas, valor_entregado_usd | numeric | no | rollups - see note below |
| observaciones | text | no | |

**`detalle_entregas`** - **the fact table.** One row per (lote, entrega, org) line item; this is what every report is computed from. A delivery form should really be creating rows here (plus a parent `entregas` row if it's a new delivery event). ID pattern: `DET-######`.
| column | type | required | notes |
|---|---|---|---|
| id_detalle | text | yes (PK) | |
| id_entrega | text | **yes (FK -> entregas)** | |
| fecha_entrega | date | **yes** | copy of entregas.fecha_entrega |
| id_lote | text | **yes (FK -> lotes)** | |
| id_donante | text | **yes (FK -> donantes)** | must equal the lote's own id_donante |
| id_producto | text | **yes (FK -> productos)** | |
| categoria | text | no | |
| id_organizacion | text | **yes (FK -> organizaciones)** | |
| kg_entregados | numeric | **yes** | |
| unidades_equivalentes, raciones_estimadas, valor_entregado_usd | numeric | no | |
| destino_uso | text | no | must be `Canasta alimentaria`, `Consumo directo`, or `Preparación comunitaria` |

**`incidencias`** - an issue attached to exactly one of a lote/donacion/entrega. ID pattern: `INC-####`.
| column | type | required | notes |
|---|---|---|---|
| id_incidencia | text | yes (PK) | |
| id_lote, id_donacion, id_entrega | text | nullable FKs | **exactly one of these three must be filled in** - the form should be "pick what this incident is about" (a batch, a donation, or a delivery), not three separate fields |
| fecha_incidencia | date | no | |
| tipo_incidencia | text | no | free text |
| severidad | text | no | must be `Baja`, `Media`, or `Alta` |
| accion_aplicada | text | no | |
| estado_incidencia | text | no | must be `En seguimiento` or `Cerrada` |
| fecha_cierre | date | no | |
| observaciones | text | no | |

**`eventos_trazabilidad`** - new table: one row per QR scan/checkpoint. This is what the "scan a lote's QR" screen writes to.
| column | type | required | notes |
|---|---|---|---|
| id_evento | bigint | auto (PK) | generated by the DB, don't send it |
| id_lote | text | **yes (FK -> lotes)** | what got scanned |
| id_entrega | text | no (FK -> entregas) | only set this if the scan is tied to a specific delivery |
| tipo_evento | text | **yes** | must be one of `Registro`, `Recepcion`, `Control_calidad`, `Almacenamiento`, `Salida_bodega`, `Entrega`, `Otro` |
| codigo_qr | text | **yes** | the raw scanned code |
| escaneado_en | timestamp | auto | defaults to "now" if not sent |
| ubicacion, responsable, observaciones | text | no | |

### Read-only: don't build forms against these

- `parametros_simulacion` - one row, the ration conversion factor (`kg_por_racion = 0.45`, explicitly a placeholder for this simulation, not a validated formula). Read it if you need the factor; don't let a form edit it casually.
- `v_trazabilidad_detalle`, `v_impacto_donante_mensual`, `v_impacto_donante_categoria`, `v_lote_eventos` - reporting views, already joined and aggregated. **Use these for dashboards and the donor report, not raw table joins.**
- `v_lotes_saldo_calculado`, `v_entregas_totales_calculado` - drift-detection views comparing the imported `kg_distribuidos`/`kg_entregados` rollup columns against a live recount from `detalle_entregas`. Useful for a "data health" admin screen, not for end-user forms.
- `lotes.kg_distribuidos` / `kg_saldo` and `entregas.kg_entregados` / `raciones_estimadas` / `personas_alcanzadas_estimadas` / `valor_entregado_usd` are rollups populated by the ETL. `POST /api/entregas` updates lot totals and creates delivery totals transactionally. Direct SQL inserts outside that endpoint are not maintained by a trigger. If the app inserts a new delivery line after the initial import, re-derive these from `v_lotes_saldo_calculado` / `v_entregas_totales_calculado` rather than trusting the stored column, until/unless we add a trigger.

## QR checkpoints

`POST /api/checkpoints` requires a Foundation bearer session. Send `id_lote`, `codigo_qr` (`KN:<id_lote>` or its raw identifier), `tipo_evento`, `ubicacion`, optional `observaciones` and `id_entrega`. Supported types: `Recepcion`, `Control_calidad`, `Almacenamiento`, `Salida_bodega`, `Entrega`. Delivery confirmation requires a delivery containing that lot. The server assigns `responsable` from the session and `escaneado_en` from its clock. Identical retries within 30 seconds reuse the saved event.

`GET /api/datos` returns `eventos_trazabilidad` within the caller's permitted lot/delivery scope. External roles do not receive event notes or operator identity. Other operational tables still need column-level privacy hardening; see [the audit](../docs/auditoria-ui-trazabilidad.md). A QR confirmation records an operator assertion and does not mutate stock.
