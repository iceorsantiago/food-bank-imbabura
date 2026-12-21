-- Migración 001: tabla usuarios (idempotente para DEV sin recrear volumen).
CREATE TABLE IF NOT EXISTS usuarios (
    correo       TEXT PRIMARY KEY,
    nombre       TEXT NOT NULL,
    rol          TEXT NOT NULL CHECK (rol IN ('fundacion', 'benefactor', 'organizacion')),
    sujeto_id    TEXT,
    hash_clave   TEXT NOT NULL,
    token_sesion TEXT UNIQUE,
    creado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_usuarios_sujeto CHECK (
        (rol = 'fundacion' AND sujeto_id IS NULL) OR
        (rol IN ('benefactor', 'organizacion') AND sujeto_id IS NOT NULL)
    )
);
