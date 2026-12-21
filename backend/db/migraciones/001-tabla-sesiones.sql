-- Sesiones múltiples por cuenta, con caducidad.
--
-- Para bases ya creadas: schema.sql solo corre al inicializar el volumen, así
-- que este archivo aplica el mismo cambio sobre una base en marcha.
--
-- Motivo: el token vivía en usuarios.token_sesion, uno solo por cuenta, y cada
-- login sobrescribía el anterior. Dos personas no podían compartir cuenta, y
-- cualquier guion de verificación que entrara con la cuenta de operaciones
-- echaba de la aplicación a quien estuviera demostrando.
--
-- Es idempotente: se puede aplicar dos veces sin romper nada.

BEGIN;

CREATE TABLE IF NOT EXISTS sesiones (
    token      TEXT PRIMARY KEY,
    correo     TEXT NOT NULL REFERENCES usuarios (correo) ON DELETE CASCADE,
    creado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expira_en  TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sesiones_correo ON sesiones (correo);
CREATE INDEX IF NOT EXISTS idx_sesiones_expira ON sesiones (expira_en);

-- Las sesiones que hubiera abiertas se conservan: quien esté dentro sigue
-- dentro, con doce horas por delante, en vez de quedarse fuera por la migración.
INSERT INTO sesiones (token, correo, expira_en)
SELECT token_sesion, correo, now() + interval '12 hours'
  FROM usuarios
 WHERE token_sesion IS NOT NULL
   AND EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_name = 'usuarios' AND column_name = 'token_sesion')
ON CONFLICT (token) DO NOTHING;

ALTER TABLE usuarios DROP COLUMN IF EXISTS token_sesion;

COMMIT;
