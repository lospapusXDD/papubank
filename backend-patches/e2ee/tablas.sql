-- Cifrado de extremo a extremo: SOLO AÑADE. No toca messages, pw_group_messages ni ninguna tabla que ya exista.
-- Correr en papusbank y en sunlitbank, después de la copia. Se puede correr dos veces sin daño.
BEGIN;
CREATE TABLE IF NOT EXISTS e2ee_config (
  id         int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  encendido  boolean NOT NULL DEFAULT false,   -- para todos
  medios     boolean NOT NULL DEFAULT false,   -- true cuando /papuwhats/media acepte archivos cifrados
  piloto     text[]  NOT NULL DEFAULT '{}'     -- nicks que lo prueban antes
);
INSERT INTO e2ee_config (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS e2ee_claves (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nick           text NOT NULL,                -- en minúscula
  huella         text NOT NULL UNIQUE,
  clave          text NOT NULL,                -- pública
  creada_en      timestamptz NOT NULL DEFAULT now(),
  reemplazada_en timestamptz                   -- las viejas se quedan: sirven para comprobar mensajes viejos
);
CREATE UNIQUE INDEX IF NOT EXISTS e2ee_claves_activa ON e2ee_claves (nick) WHERE reemplazada_en IS NULL;
CREATE INDEX IF NOT EXISTS e2ee_claves_nick ON e2ee_claves (nick);

CREATE TABLE IF NOT EXISTS e2ee_respaldos (
  nick           text PRIMARY KEY,
  huella         text NOT NULL,
  caja           text NOT NULL,                -- privada cifrada con el código; el servidor no puede abrirla
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS e2ee_reportes (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  de         text NOT NULL,
  sobre      text NOT NULL,
  mensaje_id bigint NOT NULL,
  grupo_id   bigint,
  texto      text NOT NULL,                    -- tal como está en la base (cifrado)
  escrito_en timestamptz,
  motivo     text NOT NULL,
  prueba     text,                             -- llave de ese único mensaje, la entrega quien reporta
  creado_en  timestamptz NOT NULL DEFAULT now()
);
COMMIT;
