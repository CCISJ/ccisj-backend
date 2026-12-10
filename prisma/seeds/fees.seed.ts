import type { PrismaClient } from '../../src/generated/prisma/client';
import { uruguayToday } from '../../src/utils/date';

export async function seedFeeConfiguration(prisma: PrismaClient) {
  const importeBase = 760;
  const ahora = uruguayToday();

  const anio = ahora.getUTCFullYear();
  const mes = ahora.getUTCMonth();

  const vigenciaDesde = new Date(Date.UTC(anio, mes - 11, 1));

  await prisma.configuracionCuota.upsert({
    where: {
      vigenciaDesde,
    },
    update: {
      importeBase,
    },
    create: {
      importeBase,
      vigenciaDesde,
    },
  });

  const socios = await prisma.socio.findMany({
    select: { id: true },
  });

  const cuotas = socios.flatMap((socio) =>
    Array.from({ length: 11 }, (_, indice) => {
      const desplazamiento = 11 - indice;

      const periodoDesde = new Date(Date.UTC(anio, mes - desplazamiento, 1));

      const periodoHasta = new Date(
        Date.UTC(anio, mes - desplazamiento + 1, 0),
      );

      const fechaVencimiento = new Date(
        Date.UTC(anio, mes - desplazamiento + 2, 0),
      );

      return {
        socioId: socio.id,
        periodoDesde,
        periodoHasta,
        fechaVencimiento,
        importeBase,
        importeAjustes: 0,
        importeTotal: importeBase,
        estado: 'PENDIENTE' as const,
      };
    }),
  );

  const TAMANIO_LOTE = 200;
  let creadas = 0;

  for (let i = 0; i < cuotas.length; i += TAMANIO_LOTE) {
    const lote = cuotas.slice(i, i + TAMANIO_LOTE);

    const resultado = await prisma.cuota.createMany({
      data: lote,
      skipDuplicates: true,
    });

    creadas += resultado.count;
  }

  const socioAjuste = await prisma.socio.findFirstOrThrow({
    where: {
      razonSocial: 'Empresa de Prueba SRL',
    },
    select: {
      id: true,
    },
  });

  const fechaDesde = new Date(Date.UTC(anio, mes, 1));
  const fechaHasta = new Date(Date.UTC(anio, mes + 1, 0));

  const ajusteExistente = await prisma.ajusteCuotaSocio.findFirst({
    where: {
      socioId: socioAjuste.id,
      tipo: 'DESCUENTO',
      fechaDesde,
      fechaHasta,
      motivo: 'Bonificación especial de cuota social',
    },
  });

  const datosAjuste = {
    socioId: socioAjuste.id,
    tipo: 'DESCUENTO' as const,
    importe: 100,
    fechaDesde,
    fechaHasta,
    motivo: 'Bonificación especial de cuota social',
    activo: true,
  };

  if (ajusteExistente) {
    await prisma.ajusteCuotaSocio.update({
      where: {
        id: ajusteExistente.id,
      },
      data: datosAjuste,
    });
  } else {
    await prisma.ajusteCuotaSocio.create({
      data: datosAjuste,
    });
  }

  console.log('Ajuste individual de cuota preparado.');

  console.log(
    `Seed de cuotas: ${creadas} creadas, ` +
      `${cuotas.length - creadas} ya existentes.`,
  );
}
