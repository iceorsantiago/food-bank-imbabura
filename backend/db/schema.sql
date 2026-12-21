-- Kernel Nutritivo - core PostgreSQL schema
-- Source of truth for traceability + donor-report data. Modeled directly on the
-- organizers' workbook (base_banco_alimentos_imbabura.xlsm) and its own data
-- dictionary (sheet "Diccionario") and catalog of controlled values (sheet "Catalogos").
--
-- Design notes (read before changing constraints):
-- * Primary keys reuse the workbook's own business keys (DON-001, LOT-00001, ...)
--   instead of surrogate serials, so every row stays traceable back to the source
--   file and to whatever report cites it.
-- * CHECK-constrained enums are only added for fields the workbook's "Catalogos"
--   sheet explicitly declares as a closed list. Fields that look categorical but
--   were never declared as closed (canal, motivo_recuperacion, tipo_organizacion...)
--   are left as free TEXT on purpose - we don't know their full domain yet.
-- * NOT NULL is applied only where the data dictionary marks a field "requerido: Si".
--   Fields marked "Depende" are left nullable.
-- * detalle_entregas is the fact table. Every report metric must be derivable from
--   it (see the views at the bottom) - never compute totals in application code.

BEGIN;

-- =========================================================================
-- Reference / parameter table
-- =========================================================================

-- Small config table so conversion factors used in report math live in the
-- database (queryable, auditable) instead of being hardcoded in app code.
CREATE TABLE parametros_simulacion (
    clave       TEXT PRIMARY KEY,
    valor       NUMERIC NOT NULL,
    descripcion TEXT
);

INSERT INTO parametros_simulacion (clave, valor, descripcion) VALUES
    ('kg_por_racion', 0.45,
     'Kilogramos equivalentes a una racion. Supuesto ficticio usado solo para '
     'esta simulacion (fuente: hoja Catalogos del workbook original), no una '
     'formula validada por la Fundacion.');

-- =========================================================================
-- Master data
-- =========================================================================

CREATE TABLE donantes (
    id_donante           TEXT PRIMARY KEY,
    nombre_organizacion  TEXT,
    tipo_actor           TEXT,
    sector               TEXT,
    provincia            TEXT,
    canton               TEXT,
    periodicidad_informe TEXT CHECK (periodicidad_informe IN ('Mensual', 'Bimestral', 'Trimestral')),
    formato_preferido    TEXT,
    area_contacto        TEXT,
    email_ficticio       TEXT,
    estado_relacion      TEXT CHECK (estado_relacion IN ('Activo', 'En seguimiento')),
    fecha_alta           DATE
);

CREATE TABLE productos (
    id_producto                 TEXT PRIMARY KEY,
    categoria                   TEXT,
    producto                    TEXT,
    tipo_almacenamiento         TEXT,
    unidad_base                 TEXT DEFAULT 'kg',
    vida_util_referencial_dias  INTEGER CHECK (vida_util_referencial_dias >= 0),
    valor_referencial_usd_kg    NUMERIC(12, 3) CHECK (valor_referencial_usd_kg >= 0),
    observacion_alergenos       TEXT,
    condicion_almacenamiento    TEXT,
    estado                      TEXT
);

CREATE TABLE organizaciones (
    id_organizacion         TEXT PRIMARY KEY,
    nombre_organizacion     TEXT,
    tipo_organizacion       TEXT,
    provincia               TEXT,
    canton                  TEXT,
    poblacion_prioritaria   TEXT,
    beneficiarios_estimados INTEGER CHECK (beneficiarios_estimados >= 0),
    prioridad               TEXT,
    area_contacto           TEXT,
    email_ficticio          TEXT,
    estado                  TEXT
);

-- =========================================================================
-- Recovery side: Donacion (event) -> Lote (per-product batch)
-- =========================================================================

CREATE TABLE donaciones (
    id_donacion            TEXT PRIMARY KEY,
    id_donante             TEXT NOT NULL REFERENCES donantes (id_donante),
    fecha_registro         DATE,
    fecha_retiro           DATE,
    fecha_recepcion        DATE NOT NULL,
    canal                  TEXT,
    motivo_recuperacion    TEXT,
    centro_recepcion       TEXT,
    numero_acta            TEXT UNIQUE,
    kg_declarados          NUMERIC(12, 3) CHECK (kg_declarados >= 0),
    estado_donacion        TEXT,
    responsable_recepcion  TEXT,
    observaciones          TEXT
);

CREATE INDEX idx_donaciones_id_donante ON donaciones (id_donante);
CREATE INDEX idx_donaciones_fecha_recepcion ON donaciones (fecha_recepcion);

-- Lotes is the main traceability unit: every QR/checkpoint event, every
-- delivery line, and every incident that isn't at the donation/delivery
-- header level hangs off id_lote.
CREATE TABLE lotes (
    id_lote                       TEXT PRIMARY KEY,
    id_donacion                   TEXT NOT NULL REFERENCES donaciones (id_donacion),
    id_donante                    TEXT NOT NULL REFERENCES donantes (id_donante),
    fecha_recepcion               DATE NOT NULL,
    id_producto                   TEXT NOT NULL REFERENCES productos (id_producto),
    categoria                     TEXT,  -- denormalized copy of productos.categoria, kept for reporting (see header note)
    producto                      TEXT,  -- denormalized copy of productos.producto, kept for reporting
    lote_origen                   TEXT,
    fecha_caducidad_preferente    DATE,
    kg_recibidos                  NUMERIC(12, 3) CHECK (kg_recibidos >= 0),
    kg_aceptados                  NUMERIC(12, 3) CHECK (kg_aceptados >= 0),
    kg_descartados                NUMERIC(12, 3) CHECK (kg_descartados >= 0),
    motivo_descarte               TEXT,
    unidades_recibidas            NUMERIC(12, 2),
    peso_unitario_kg              NUMERIC(10, 4),
    temperatura_recepcion_c       NUMERIC(5, 2),
    resultado_control_calidad     TEXT CHECK (resultado_control_calidad IN ('Apto', 'Rechazado')),
    ubicacion_almacenamiento      TEXT,
    valor_referencial_usd_kg      NUMERIC(12, 3),
    valor_recuperado_usd          NUMERIC(12, 3),
    -- kg_distribuidos / kg_saldo are the workbook's own rollup fields, imported
    -- as-is at ETL time. They are NOT trigger-maintained: v_lotes_saldo_calculado
    -- below recomputes the same numbers live from detalle_entregas so drift is
    -- always detectable with a single query, without adding live-update triggers.
    kg_distribuidos               NUMERIC(12, 3) DEFAULT 0 CHECK (kg_distribuidos >= 0),
    kg_saldo                      NUMERIC(12, 3) DEFAULT 0,
    estado_lote                   TEXT CHECK (estado_lote IN ('Disponible', 'Distribución parcial', 'Distribuido')),
    CONSTRAINT chk_lotes_balance_recibido
        CHECK (abs(COALESCE(kg_aceptados, 0) + COALESCE(kg_descartados, 0) - COALESCE(kg_recibidos, 0)) < 0.01)
);

CREATE INDEX idx_lotes_id_donacion ON lotes (id_donacion);
CREATE INDEX idx_lotes_id_donante ON lotes (id_donante);
CREATE INDEX idx_lotes_id_producto ON lotes (id_producto);
CREATE INDEX idx_lotes_fecha_recepcion ON lotes (fecha_recepcion);

-- =========================================================================
-- Distribution side: Entrega (delivery header/event) -> Detalle_entregas (fact table)
-- =========================================================================

-- Delivery header/event. Kept exactly as in the workbook: one Entrega goes to
-- exactly one organizacion, but (confirmed against the sample data) a single
-- Entrega can bundle line items from MORE THAN ONE donor. That is precisely
-- why donor attribution must never be computed from this table - see
-- detalle_entregas below and v_impacto_donante_mensual.
CREATE TABLE entregas (
    id_entrega                     TEXT PRIMARY KEY,
    fecha_entrega                  DATE NOT NULL,
    id_organizacion                TEXT NOT NULL REFERENCES organizaciones (id_organizacion),
    canton                         TEXT,
    ruta                           TEXT,
    responsable_entrega            TEXT,
    cargo_receptor                 TEXT,
    numero_comprobante             TEXT UNIQUE,
    estado_entrega                 TEXT,
    -- Rollup fields, imported as-is; see v_entregas_totales_calculado for the
    -- live recomputation from detalle_entregas.
    kg_entregados                  NUMERIC(12, 3) CHECK (kg_entregados >= 0),
    raciones_estimadas             INTEGER CHECK (raciones_estimadas >= 0),
    personas_alcanzadas_estimadas  INTEGER CHECK (personas_alcanzadas_estimadas >= 0),
    valor_entregado_usd            NUMERIC(12, 3) CHECK (valor_entregado_usd >= 0),
    observaciones                  TEXT
);

CREATE INDEX idx_entregas_id_organizacion ON entregas (id_organizacion);
CREATE INDEX idx_entregas_fecha_entrega ON entregas (fecha_entrega);

-- THE FACT TABLE. Every report (donor impact, kg, raciones, USD value,
-- traceability) is computed FROM THIS TABLE, joined to its dimensions.
-- Never aggregate donor totals from `entregas` - a single entrega can carry
-- more than one donor's product (verified against the sample workbook: 19 of
-- 910 entregas mix donors), so donor attribution only holds at this grain.
CREATE TABLE detalle_entregas (
    id_detalle              TEXT PRIMARY KEY,
    id_entrega               TEXT NOT NULL REFERENCES entregas (id_entrega),
    fecha_entrega             DATE NOT NULL,  -- denormalized copy of entregas.fecha_entrega, kept for time-series queries without a join
    id_lote                   TEXT NOT NULL REFERENCES lotes (id_lote),
    id_donante                TEXT NOT NULL REFERENCES donantes (id_donante),  -- denormalized; ETL validates it always equals lotes.id_donante for the same id_lote
    id_producto               TEXT NOT NULL REFERENCES productos (id_producto),
    categoria                 TEXT,  -- denormalized copy of productos.categoria
    id_organizacion           TEXT NOT NULL REFERENCES organizaciones (id_organizacion),
    kg_entregados             NUMERIC(12, 3) NOT NULL CHECK (kg_entregados >= 0),
    unidades_equivalentes     NUMERIC(12, 2) CHECK (unidades_equivalentes >= 0),
    raciones_estimadas        INTEGER CHECK (raciones_estimadas >= 0),
    valor_entregado_usd       NUMERIC(12, 3) CHECK (valor_entregado_usd >= 0),
    destino_uso               TEXT CHECK (destino_uso IN ('Canasta alimentaria', 'Consumo directo', 'Preparación comunitaria'))
);

CREATE INDEX idx_detalle_id_entrega ON detalle_entregas (id_entrega);
CREATE INDEX idx_detalle_id_lote ON detalle_entregas (id_lote);
CREATE INDEX idx_detalle_id_donante ON detalle_entregas (id_donante);
CREATE INDEX idx_detalle_id_producto ON detalle_entregas (id_producto);
CREATE INDEX idx_detalle_id_organizacion ON detalle_entregas (id_organizacion);
CREATE INDEX idx_detalle_fecha_entrega ON detalle_entregas (fecha_entrega);

-- =========================================================================
-- Incidencias - redesigned: three nullable FKs instead of tipo_entidad + id_entidad
-- =========================================================================

CREATE TABLE incidencias (
    id_incidencia      TEXT PRIMARY KEY,
    id_lote            TEXT REFERENCES lotes (id_lote),
    id_donacion        TEXT REFERENCES donaciones (id_donacion),
    id_entrega         TEXT REFERENCES entregas (id_entrega),
    fecha_incidencia   DATE,
    tipo_incidencia    TEXT,
    severidad          TEXT CHECK (severidad IN ('Baja', 'Media', 'Alta')),
    accion_aplicada    TEXT,
    estado_incidencia  TEXT CHECK (estado_incidencia IN ('En seguimiento', 'Cerrada')),
    fecha_cierre       DATE,
    observaciones      TEXT,
    CONSTRAINT chk_incidencias_un_solo_padre CHECK (
        (id_lote IS NOT NULL)::int
      + (id_donacion IS NOT NULL)::int
      + (id_entrega IS NOT NULL)::int
        = 1
    )
);

CREATE INDEX idx_incidencias_id_lote ON incidencias (id_lote);
CREATE INDEX idx_incidencias_id_donacion ON incidencias (id_donacion);
CREATE INDEX idx_incidencias_id_entrega ON incidencias (id_entrega);

-- =========================================================================
-- New: eventos_trazabilidad - QR / checkpoint scan log
-- =========================================================================

-- Every QR scan is its own row. A lote accumulates one row per checkpoint
-- (registered, received, quality-checked, stored, shipped, delivered, ...),
-- so its full physical journey is a simple ORDER BY escaneado_en query - no
-- other table needs to change shape as new checkpoint types get added.
CREATE TABLE eventos_trazabilidad (
    id_evento       BIGSERIAL PRIMARY KEY,
    id_lote         TEXT NOT NULL REFERENCES lotes (id_lote),
    id_entrega      TEXT REFERENCES entregas (id_entrega),  -- populated only for checkpoints tied to a specific delivery (e.g. 'Entrega' scans)
    tipo_evento     TEXT NOT NULL CHECK (tipo_evento IN (
                        'Registro', 'Recepcion', 'Control_calidad',
                        'Almacenamiento', 'Salida_bodega', 'Entrega', 'Otro'
                    )),
    codigo_qr       TEXT NOT NULL,
    escaneado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
    ubicacion       TEXT,
    responsable     TEXT,
    observaciones   TEXT
);

CREATE INDEX idx_eventos_id_lote ON eventos_trazabilidad (id_lote);
CREATE INDEX idx_eventos_escaneado_en ON eventos_trazabilidad (escaneado_en);

-- =========================================================================
-- Usuarios y roles (cuentas con uno de los 3 roles de policy.js)
-- =========================================================================

-- Un rol por cuenta. sujeto_id es DON-### (benefactor) u ORG-### (organizacion).
-- Sin FK: una columna no puede referenciar dos tablas; la existencia se valida
-- en api/app.py con entidad_existe(), igual que donante/producto en ingresos.
CREATE TABLE usuarios (
    correo       TEXT PRIMARY KEY,
    nombre       TEXT NOT NULL,
    rol          TEXT NOT NULL CHECK (rol IN ('fundacion', 'benefactor', 'organizacion')),
    sujeto_id    TEXT,
    hash_clave   TEXT NOT NULL,
    creado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_usuarios_sujeto CHECK (
        (rol = 'fundacion' AND sujeto_id IS NULL) OR
        (rol IN ('benefactor', 'organizacion') AND sujeto_id IS NOT NULL)
    )
);

-- Sesiones: varias vivas a la vez por cuenta, y con caducidad.
--
-- Antes el token vivía en una columna de usuarios, una sola por cuenta, así que
-- cada login mataba el anterior. Eso significa que dos personas del equipo no
-- pueden usar la misma cuenta, y que cualquier guion de verificación que entre
-- con la cuenta de operaciones echa de la aplicación a quien esté demostrando
-- en ese momento. Pasó, y por eso existe esta tabla.
--
-- ON DELETE CASCADE: borrar la cuenta cierra sus sesiones. Sin él quedarían
-- tokens apuntando a un usuario que ya no existe.
CREATE TABLE sesiones (
    token      TEXT PRIMARY KEY,
    correo     TEXT NOT NULL REFERENCES usuarios (correo) ON DELETE CASCADE,
    creado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expira_en  TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_sesiones_correo ON sesiones (correo);
CREATE INDEX idx_sesiones_expira ON sesiones (expira_en);

-- =========================================================================
-- Metadatos del modelo: catálogos de valores y diccionario de campos.
-- Espejan las hojas Catalogos/Diccionario del libro (ver src/lib/ingest/schema.js)
-- y se cargan con cada subida, como el resto de las tablas.
-- =========================================================================

CREATE TABLE catalogos (
    catalogo       TEXT NOT NULL,
    codigo_o_valor TEXT NOT NULL,
    descripcion    TEXT,
    PRIMARY KEY (catalogo, codigo_o_valor)
);

CREATE TABLE diccionario (
    tabla      TEXT NOT NULL,
    campo      TEXT NOT NULL,
    tipo       TEXT,
    requerido  TEXT,
    definicion TEXT,
    PRIMARY KEY (tabla, campo)
);

-- =========================================================================
-- Reporting views - all totals/aggregations/donor attribution live here,
-- computed in SQL, so the API layer and the frontend never do report math.
-- =========================================================================

-- Fact grain, fully enriched with dimension names. Every number in every
-- report can be traced back to the id_detalle rows behind it via this view.
CREATE VIEW v_trazabilidad_detalle AS
SELECT
    de.id_detalle,
    de.id_entrega,
    e.fecha_entrega,
    e.canton                       AS canton_entrega,
    de.id_lote,
    l.id_donacion,
    l.fecha_recepcion              AS fecha_recepcion_lote,
    de.id_donante,
    d.nombre_organizacion          AS donante_nombre,
    d.tipo_actor                   AS donante_tipo,
    de.id_producto,
    p.producto,
    de.categoria,
    de.id_organizacion,
    o.nombre_organizacion          AS organizacion_nombre,
    o.tipo_organizacion,
    de.kg_entregados,
    de.unidades_equivalentes,
    de.raciones_estimadas,
    de.valor_entregado_usd,
    de.destino_uso
FROM detalle_entregas de
JOIN entregas e       ON e.id_entrega = de.id_entrega
JOIN lotes l          ON l.id_lote = de.id_lote
JOIN donantes d       ON d.id_donante = de.id_donante
JOIN productos p      ON p.id_producto = de.id_producto
JOIN organizaciones o ON o.id_organizacion = de.id_organizacion;

-- THE donor-report data source: kg / raciones / USD value per donor per
-- month, plus reach (distinct orgs/lotes). This is what "generate the
-- automatic report for benefactor X" should SELECT from.
CREATE VIEW v_impacto_donante_mensual AS
SELECT
    id_donante,
    donante_nombre,
    date_trunc('month', fecha_entrega)::date AS periodo,
    COUNT(*)                             AS lineas_entrega,
    COUNT(DISTINCT id_organizacion)      AS organizaciones_alcanzadas,
    COUNT(DISTINCT id_lote)              AS lotes_involucrados,
    SUM(kg_entregados)                   AS kg_entregados_total,
    SUM(raciones_estimadas)              AS raciones_estimadas_total,
    SUM(valor_entregado_usd)             AS valor_entregado_usd_total
FROM v_trazabilidad_detalle
GROUP BY id_donante, donante_nombre, date_trunc('month', fecha_entrega);

-- Same donor impact, broken down by product category instead of month -
-- useful for a "what kinds of food did this donor's contribution become"
-- section of the report.
CREATE VIEW v_impacto_donante_categoria AS
SELECT
    id_donante,
    donante_nombre,
    categoria,
    SUM(kg_entregados)         AS kg_entregados_total,
    SUM(raciones_estimadas)    AS raciones_estimadas_total,
    SUM(valor_entregado_usd)   AS valor_entregado_usd_total
FROM v_trazabilidad_detalle
GROUP BY id_donante, donante_nombre, categoria;

-- Cross-check view: recomputes lotes.kg_distribuidos / kg_saldo live from
-- detalle_entregas. If a row here disagrees with the imported column, the
-- ETL data or a manual edit has drifted - run this after any manual insert.
CREATE VIEW v_lotes_saldo_calculado AS
SELECT
    l.id_lote,
    l.kg_aceptados,
    l.kg_distribuidos                              AS kg_distribuidos_importado,
    COALESCE(SUM(de.kg_entregados), 0)             AS kg_distribuidos_calculado,
    l.kg_saldo                                      AS kg_saldo_importado,
    l.kg_aceptados - COALESCE(SUM(de.kg_entregados), 0) AS kg_saldo_calculado
FROM lotes l
LEFT JOIN detalle_entregas de ON de.id_lote = l.id_lote
GROUP BY l.id_lote, l.kg_aceptados, l.kg_distribuidos, l.kg_saldo;

-- Same cross-check for entregas rollups.
CREATE VIEW v_entregas_totales_calculado AS
SELECT
    e.id_entrega,
    e.kg_entregados                        AS kg_entregados_importado,
    COALESCE(SUM(de.kg_entregados), 0)     AS kg_entregados_calculado,
    e.raciones_estimadas                   AS raciones_estimadas_importado,
    COALESCE(SUM(de.raciones_estimadas), 0) AS raciones_estimadas_calculado,
    e.valor_entregado_usd                  AS valor_entregado_usd_importado,
    COALESCE(SUM(de.valor_entregado_usd), 0) AS valor_entregado_usd_calculado
FROM entregas e
LEFT JOIN detalle_entregas de ON de.id_entrega = e.id_entrega
GROUP BY e.id_entrega, e.kg_entregados, e.raciones_estimadas, e.valor_entregado_usd;

-- Full checkpoint history per lote, oldest first - the "scan this QR, see
-- the batch's whole journey" query.
CREATE VIEW v_lote_eventos AS
SELECT
    l.id_lote,
    l.id_donante,
    l.id_producto,
    l.estado_lote,
    ev.id_evento,
    ev.tipo_evento,
    ev.codigo_qr,
    ev.escaneado_en,
    ev.ubicacion,
    ev.responsable
FROM lotes l
LEFT JOIN eventos_trazabilidad ev ON ev.id_lote = l.id_lote
ORDER BY l.id_lote, ev.escaneado_en;

COMMIT;
