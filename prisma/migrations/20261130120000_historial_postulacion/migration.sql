-- Historial de estados de cada postulación (RF-39). Cada cambio de estado
-- agrega una fila en la misma transacción que el cambio.
CREATE TABLE "historial_postulacion" (
    "id" SERIAL NOT NULL,
    "postulacion_id" INTEGER NOT NULL,
    "estado" "estado_postulacion" NOT NULL,
    "fecha" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historial_postulacion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_historial_postulacion" ON "historial_postulacion"("postulacion_id", "fecha");

ALTER TABLE "historial_postulacion"
ADD CONSTRAINT "fk_historial_postulacion" FOREIGN KEY ("postulacion_id") REFERENCES "postulacion"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Las postulaciones que ya existían: se sabe que arrancaron como ENVIADA en su
-- fecha de postulación. Si hoy están en otro estado, no se sabe cuándo
-- cambiaron, así que ese estado se anota con la fecha de esta migración.
-- Solo se cargan si la postulación todavía no tiene historial, así que se
-- puede correr dos veces sin duplicar nada.
INSERT INTO "historial_postulacion" ("postulacion_id", "estado", "fecha")
SELECT p."id", 'ENVIADA', p."fecha_postulacion"
FROM "postulacion" p
WHERE NOT EXISTS (
    SELECT 1 FROM "historial_postulacion" h WHERE h."postulacion_id" = p."id"
);

INSERT INTO "historial_postulacion" ("postulacion_id", "estado", "fecha")
SELECT p."id", p."estado", CURRENT_TIMESTAMP
FROM "postulacion" p
WHERE p."estado" <> 'ENVIADA'
  AND NOT EXISTS (
    SELECT 1 FROM "historial_postulacion" h
    WHERE h."postulacion_id" = p."id" AND h."estado" = p."estado"
);
