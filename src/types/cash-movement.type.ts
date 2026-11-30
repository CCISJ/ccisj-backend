import type { TipoMovimientoCaja } from '@/generated/prisma/enums';

export type CreateManualCashMovementData = {
  tipo: TipoMovimientoCaja;
  categoriaId: number;
  concepto: string;
  importe: number;
  fecha: Date;
  observaciones?: string;
  registradoPorId: number;
};

export type CashMovementFilters = {
  desde?: Date;
  hasta?: Date;
  tipo?: 'INGRESO' | 'EGRESO';
  categoriaId?: number;
  buscar?: string;
  // Solo los ingresos por pagos de cuota de ese socio (RF-63). Los movimientos
  // manuales no tienen socio, así que con este filtro no aparecen.
  socioId?: number;
};
