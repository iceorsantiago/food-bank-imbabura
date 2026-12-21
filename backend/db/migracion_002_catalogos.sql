-- Migración 002: metadatos del modelo (idempotente para DEV sin recrear volumen).
CREATE TABLE IF NOT EXISTS catalogos (
    catalogo       TEXT NOT NULL,
    codigo_o_valor TEXT NOT NULL,
    descripcion    TEXT,
    PRIMARY KEY (catalogo, codigo_o_valor)
);
CREATE TABLE IF NOT EXISTS diccionario (
    tabla      TEXT NOT NULL,
    campo      TEXT NOT NULL,
    tipo       TEXT,
    requerido  TEXT,
    definicion TEXT,
    PRIMARY KEY (tabla, campo)
);
