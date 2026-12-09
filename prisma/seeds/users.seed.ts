import argon2 from 'argon2';

import type { PrismaClient } from '../../src/generated/prisma/client';

export async function seedUsers(prisma: PrismaClient) {
  const demoPassword = process.env.DEMO_PASSWORD;

  if (!demoPassword) {
    throw new Error('Falta configurar DEMO_PASSWORD.');
  }

  const password = await argon2.hash(demoPassword);

  const [admin, usuarioSocio, usuarioDirectivo, usuarioPostulante] =
    await Promise.all([
      prisma.usuario.upsert({
        where: { email: 'admin@ccisj.uy' },
        update: {
          password,
          tipo: 'ADMIN',
          activo: true,
        },
        create: {
          email: 'admin@ccisj.uy',
          password,
          tipo: 'ADMIN',
          activo: true,
        },
      }),

      prisma.usuario.upsert({
        where: { email: 'empresa@ccisj.uy' },
        update: {
          password,
          tipo: 'SOCIO',
          activo: true,
        },
        create: {
          email: 'empresa@ccisj.uy',
          password,
          tipo: 'SOCIO',
          activo: true,
        },
      }),

      prisma.usuario.upsert({
        where: { email: 'directivo@ccisj.uy' },
        update: {
          password,
          tipo: 'SOCIO',
          activo: true,
        },
        create: {
          email: 'directivo@ccisj.uy',
          password,
          tipo: 'SOCIO',
          activo: true,
        },
      }),

      prisma.usuario.upsert({
        where: { email: 'postulante@ccisj.uy' },
        update: {
          password,
          tipo: 'POSTULANTE',
          activo: true,
        },
        create: {
          email: 'postulante@ccisj.uy',
          password,
          tipo: 'POSTULANTE',
          activo: true,
        },
      }),
    ]);

  return {
    admin,
    usuarioSocio,
    usuarioDirectivo,
    usuarioPostulante,
  };
}
