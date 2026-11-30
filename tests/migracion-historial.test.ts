import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { prisma } from '../src/config/prisma';
import { createApplicant, createMember, deleteUsers } from './session';

/**
 * La migración 20261130120000 crea el historial de estados de las
 * postulaciones (RF-39) y le carga uno a las que ya existían. Se prueba la
 * carga con el SQL real de la migración, dentro de una transacción que se
 * deshace al final: no cambia nada de lo que usan los demás tests.
 */
const MIGRACION = readFileSync(
  join(
    __dirname,
    '../prisma/migrations/20261130120000_historial_postulacion/migration.sql',
  ),
  'utf8',
);

/**
 * Solo los INSERT de la carga inicial: la tabla ya existe en la base de
 * pruebas. Se corren de a uno porque la conexión no acepta varias sentencias
 * en un mismo pedido.
 */
const CARGA_INICIAL = MIGRACION.slice(
  MIGRACION.indexOf('-- Las postulaciones que ya existían'),
)
  .split(';')
  .map((sentencia) =>
    sentencia
      .split('\n')
      .filter((linea) => !linea.trim().startsWith('--'))
      .join('\n')
      .trim(),
  )
  .filter(Boolean);

class Deshacer extends Error {}

describe('Migración: historial de las postulaciones existentes', () => {
  let member: Awaited<ReturnType<typeof createMember>>;
  let applicants: Awaited<ReturnType<typeof createApplicant>>[];
  let ofertaId: number;

  beforeAll(async () => {
    member = await createMember();
    applicants = await Promise.all([createApplicant(), createApplicant()]);

    const oferta = await prisma.oferta.create({
      data: {
        socioId: member.socioId,
        creadaPor: member.userId,
        titulo: 'Oferta para la migración del historial',
        descripcion: 'Oferta de prueba',
      },
    });

    ofertaId = oferta.id;
  });

  afterAll(async () => {
    await prisma.oferta.deleteMany({ where: { id: ofertaId } });
    await deleteUsers([member.userId, ...applicants.map((a) => a.userId)]);
  });

  it('las que existían arrancan como ENVIADA y suman su estado actual, sin duplicar', async () => {
    expect(CARGA_INICIAL).toHaveLength(2);

    await expect(
      prisma.$transaction(async (tx) => {
        // Postulaciones "viejas": se crean sin historial, como antes.
        const fecha = new Date('2026-10-01T12:00:00Z');
        const [enviada, seleccionada] = await Promise.all([
          tx.postulacion.create({
            data: {
              ofertaId,
              postulanteId: applicants[0]!.postulanteId,
              fechaPostulacion: fecha,
            },
          }),
          tx.postulacion.create({
            data: {
              ofertaId,
              postulanteId: applicants[1]!.postulanteId,
              fechaPostulacion: fecha,
              estado: 'SELECCIONADO',
            },
          }),
        ]);

        const historial = () =>
          tx.historialPostulacion.findMany({
            where: { postulacionId: { in: [enviada.id, seleccionada.id] } },
            orderBy: [{ postulacionId: 'asc' }, { id: 'asc' }],
            select: { postulacionId: true, estado: true, fecha: true },
          });

        for (const sentencia of CARGA_INICIAL) {
          await tx.$executeRawUnsafe(sentencia);
        }

        const despues = await historial();

        expect(despues.map((h) => [h.postulacionId, h.estado])).toEqual([
          [enviada.id, 'ENVIADA'],
          [seleccionada.id, 'ENVIADA'],
          [seleccionada.id, 'SELECCIONADO'],
        ]);

        // ENVIADA con su fecha de postulación.
        expect(despues[0]!.fecha).toEqual(fecha);

        // Correrla otra vez no agrega nada.
        for (const sentencia of CARGA_INICIAL) {
          await tx.$executeRawUnsafe(sentencia);
        }

        expect(await historial()).toEqual(despues);

        throw new Deshacer();
      }),
    ).rejects.toBeInstanceOf(Deshacer);
  });
});
