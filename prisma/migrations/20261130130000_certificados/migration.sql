-- Certificados (RF-17): cada PDF del postulante dice si es su CV o un
-- certificado. Los que ya estaban subidos son CV, que es lo que eran.
CREATE TYPE "tipo_archivo_cv" AS ENUM ('CV', 'CERTIFICADO');

ALTER TABLE "cv" ADD COLUMN "tipo" "tipo_archivo_cv" NOT NULL DEFAULT 'CV';
