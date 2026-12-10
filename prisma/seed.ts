import { PrismaPg } from '@prisma/adapter-pg';
import 'dotenv/config';

import { PrismaClient } from '../src/generated/prisma/client';
import { seedApplicants } from './seeds/applicants.seed';
import { seedCashMovements } from './seeds/cash-movements.seed';
import { seedCashCategories } from './seeds/cash.seed';
import { seedCategories } from './seeds/categories.seed';
import { seedFeeConfiguration } from './seeds/fees.seed';
import { seedFiles } from './seeds/files.seed';
import { seedGestiones } from './seeds/gestiones.seed';
import { seedMembers } from './seeds/members.seed';
import { seedNotifications } from './seeds/notifications.seed';
import { seedOffers } from './seeds/offers.seed';
import { seedPayments } from './seeds/payments.seed';
import { seedUsers } from './seeds/users.seed';
import { getDatabaseTarget, validateStorageTarget } from './utils/demo-target';

if (
  process.env.NODE_ENV === 'production' ||
  process.env.ALLOW_DEMO_SEED !== 'true'
) {
  throw new Error(
    'Seed de demostración bloqueado. Requiere ALLOW_DEMO_SEED=true y entorno no productivo.',
  );
}

if (!process.env.DB_URL) {
  throw new Error('Falta DB_URL.');
}

if (!process.env.DEMO_PASSWORD) {
  throw new Error('Falta DEMO_PASSWORD.');
}

if (!process.env.DEMO_DIRECTIVO_EMAIL?.trim()) {
  throw new Error('Falta DEMO_DIRECTIVO_EMAIL.');
}

const adapter = new PrismaPg({
  connectionString: process.env.DB_URL,
});

const prisma = new PrismaClient({ adapter });

async function main() {
  if (process.env.DEMO_SEED_STORAGE === 'true') {
    const { target } = getDatabaseTarget();

    if (process.env.DEMO_DB_TARGET !== target) {
      throw new Error('El destino de PostgreSQL no fue confirmado.');
    }

    validateStorageTarget(process.env.DEMO_STORAGE_TARGET);
  }

  console.log('Iniciando seed de demostración CCISJ...');

  const users = await seedUsers(prisma);

  await seedMembers(prisma, users.usuarioSocio.id, users.usuarioDirectivo.id);

  await seedCategories(prisma);

  const { postulantes } = await seedApplicants(
    prisma,
    users.usuarioPostulante.id,
  );

  await seedCashCategories(prisma);

  await seedFeeConfiguration(prisma);
  await seedPayments(prisma);
  await seedCashMovements(prisma);

  await seedOffers(prisma, postulantes);

  await seedGestiones(prisma, users.admin.id);
  await seedNotifications(prisma, users.admin.id);

  await seedFiles(prisma);

  console.log('\nSeed ejecutado correctamente.');

  console.log('\nUsuarios principales:');
  console.log('Administrador: admin@ccisj.uy');
  console.log('Socio común: empresa@ccisj.uy');
  console.log('Socio directivo: directivo@ccisj.uy');
  console.log('Postulante: postulante@ccisj.uy');
  console.log(`Barraca San José: ${process.env.DEMO_DIRECTIVO_EMAIL}`);

  console.log('Contraseña: la configurada en DEMO_PASSWORD.');
}

async function run() {
  try {
    await main();
  } catch (error) {
    console.error('Error ejecutando seed:', error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void run();
