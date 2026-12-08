import { prisma } from '@/config/prisma';
import {
  CashMovementFilters,
  CreateManualCashMovementData,
} from '@/types/cash-movement.type';
import { escapeLike } from '@/utils/like';

export async function createCashMovement(data: CreateManualCashMovementData) {
  return prisma.movimientoCaja.create({
    data,
    include: {
      categoria: true,
      registradoPor: {
        select: {
          id: true,
          email: true,
          tipo: true,
        },
      },
    },
  });
}

export async function findCashMovementById(id: number) {
  return prisma.movimientoCaja.findUnique({
    where: { id },
    include: {
      categoria: true,
      registradoPor: {
        select: {
          id: true,
          email: true,
          tipo: true,
        },
      },
      pagoCuota: {
        include: {
          socio: {
            select: {
              id: true,
              razonSocial: true,
            },
          },
        },
      },
    },
  });
}

export async function findCashMovements(filters: CashMovementFilters = {}) {
  return prisma.movimientoCaja.findMany({
    where: {
      fecha: {
        gte: filters.desde,
        lte: filters.hasta,
      },
      tipo: filters.tipo,
      categoriaId: filters.categoriaId,
      ...(filters.socioId !== undefined && {
        pagoCuota: { socioId: filters.socioId },
      }),
      ...(filters.buscar && {
        OR: [
          {
            concepto: {
              contains: escapeLike(filters.buscar),
              mode: 'insensitive',
            },
          },
          {
            pagoCuota: {
              socio: {
                razonSocial: {
                  contains: escapeLike(filters.buscar),
                  mode: 'insensitive',
                },
              },
            },
          },
        ],
      }),
    },
    orderBy: [{ fecha: 'desc' }, { fechaCreacion: 'desc' }],
    include: {
      categoria: true,
      registradoPor: {
        select: {
          id: true,
          email: true,
          tipo: true,
        },
      },
      pagoCuota: {
        include: {
          socio: {
            select: {
              id: true,
              razonSocial: true,
            },
          },
        },
      },
    },
  });
}

export async function getCashSummary(startDate: Date, endDate: Date) {
  return prisma.movimientoCaja.groupBy({
    by: ['tipo'],
    where: {
      anulado: false,
      fecha: {
        gte: startDate,
        lt: endDate,
      },
    },
    _sum: {
      importe: true,
    },
    _count: {
      id: true,
    },
  });
}

export async function cancelCashMovement(
  id: number,
  userId: number,
  reason: string,
) {
  return prisma.$transaction(async (tx) => {
    const result = await tx.movimientoCaja.updateMany({
      where: {
        id,
        anulado: false,
        pagoCuotaId: null,
      },
      data: {
        anulado: true,
        fechaAnulacion: new Date(),
        anuladoPorId: userId,
        motivoAnulacion: reason,
      },
    });

    if (result.count !== 1) {
      throw new Error(
        'El movimiento ya está anulado o no puede anularse desde caja',
      );
    }

    return tx.movimientoCaja.findUniqueOrThrow({
      where: { id },
      include: {
        categoria: true,
        registradoPor: {
          select: {
            id: true,
            email: true,
            tipo: true,
          },
        },
        anuladoPor: {
          select: {
            id: true,
            email: true,
            tipo: true,
          },
        },
      },
    });
  });
}

export async function updateCashMovementReceipt(
  id: number,
  comprobanteUrl: string,
) {
  return prisma.movimientoCaja.update({
    where: { id },
    data: { comprobanteUrl },
  });
}
