import type { PrismaClient } from '../../src/generated/prisma/client';

const gestiones = [
  {
    titulo: 'Renovación de habilitaciones comerciales',
    categoria: 'Trámites municipales',
    descripcion:
      'Se pone a disposición de la directiva información sobre la renovación de habilitaciones comerciales. Se recomienda revisar la documentación de cada empresa y consultar los requisitos vigentes ante la Intendencia.',
  },
  {
    titulo: 'Resumen de reunión de directiva de noviembre',
    categoria: 'Reuniones',
    descripcion:
      'Durante la reunión se analizaron las actividades del último trimestre, la situación de las cuotas sociales y las propuestas de capacitación para los comercios asociados. Se acordó continuar trabajando en iniciativas de promoción comercial.',
  },
  {
    titulo: 'Planificación de campaña comercial de fin de año',
    categoria: 'Actividades comerciales',
    descripcion:
      'Propuesta de campaña para promover las compras en comercios locales durante diciembre. Se plantea coordinar acciones de difusión, promociones y participación de las empresas asociadas.',
  },
  {
    titulo: 'Informe de situación económica',
    categoria: 'Informes',
    descripcion:
      'Resumen de los ingresos por cuotas sociales, gastos operativos y recursos disponibles para las próximas actividades institucionales. Documento destinado al análisis de la directiva.',
  },
  {
    titulo: 'Programa de capacitación para socios',
    categoria: 'Capacitaciones',
    descripcion:
      'Propuesta de talleres sobre atención al cliente, herramientas digitales, gestión comercial y administración de pequeñas empresas. Se evaluará el interés de los socios para definir fechas y contenidos.',
  },
  {
    titulo: 'Convenios y beneficios para empresas asociadas',
    categoria: 'Convenios',
    descripcion:
      'Relevamiento de posibles acuerdos con instituciones y proveedores para ofrecer beneficios a las empresas asociadas. Se analizarán las condiciones y alternativas disponibles en próximas reuniones.',
  },
];

export async function seedGestiones(prisma: PrismaClient, adminId: number) {
  let creadas = 0;

  for (const gestion of gestiones) {
    const existente = await prisma.gestion.findFirst({
      where: {
        titulo: gestion.titulo,
      },
      select: {
        id: true,
      },
    });

    if (existente) {
      await prisma.gestion.update({
        where: {
          id: existente.id,
        },
        data: {
          descripcion: gestion.descripcion,
          categoria: gestion.categoria,
        },
      });

      continue;
    }

    await prisma.gestion.create({
      data: {
        ...gestion,
        creadoPorId: adminId,
      },
    });

    creadas++;
  }

  console.log(
    `Seed de Gestoría: ${creadas} creadas, ` +
      `${gestiones.length - creadas} actualizadas.`,
  );
}
