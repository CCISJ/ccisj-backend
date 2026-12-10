import type { PrismaClient } from '../../src/generated/prisma/client';
import { uruguayToday } from '../../src/utils/date';

const ofertas = [
  {
    empresa: 'Supermercado Central SRL',
    titulo: 'Cajero y reponedor',
    descripcion:
      'Buscamos personal para atención en caja, reposición de productos y control de mercadería. Se valora experiencia previa en comercios.',
    categoria: 'Ventas',
    modalidad: 'PRESENCIAL',
    vacantes: 3,
  },
  {
    empresa: 'Estudio Contable Integral',
    titulo: 'Auxiliar contable',
    descripcion:
      'Registro de comprobantes, conciliaciones bancarias y apoyo en tareas contables. Se valoran conocimientos de Excel.',
    categoria: 'Contabilidad',
    modalidad: 'PRESENCIAL',
    vacantes: 1,
  },
  {
    empresa: 'Tecnología Digital SRL',
    titulo: 'Técnico de soporte informático',
    descripcion:
      'Soporte a usuarios, mantenimiento de equipos informáticos, instalación de software y configuración de redes.',
    categoria: 'Tecnología',
    modalidad: 'PRESENCIAL',
    vacantes: 2,
  },
  {
    empresa: 'Soluciones Informáticas',
    titulo: 'Desarrollador web',
    descripcion:
      'Desarrollo y mantenimiento de aplicaciones web. Se valoran conocimientos de JavaScript, bases de datos y Git.',
    categoria: 'Tecnología',
    modalidad: 'HIBRIDO',
    vacantes: 1,
  },
  {
    empresa: 'Empresa de Prueba SRL',
    titulo: 'Vendedor de mostrador',
    descripcion:
      'Atención al público, asesoramiento comercial, organización de productos y manejo de caja.',
    categoria: 'Ventas',
    modalidad: 'PRESENCIAL',
    vacantes: 2,
  },
  {
    empresa: 'Transporte del Sur',
    titulo: 'Operario de logística',
    descripcion:
      'Coordinación de cargas, preparación de pedidos y control de documentación de distribución.',
    categoria: 'Logística',
    modalidad: 'PRESENCIAL',
    vacantes: 2,
  },
  {
    empresa: 'Distribuidora del Oeste',
    titulo: 'Auxiliar de depósito',
    descripcion:
      'Recepción de mercadería, control de inventario, organización del depósito y preparación de pedidos.',
    categoria: 'Logística',
    modalidad: 'PRESENCIAL',
    vacantes: 2,
  },
  {
    empresa: 'Hotel Plaza',
    titulo: 'Recepcionista',
    descripcion:
      'Atención a huéspedes, gestión de reservas y coordinación de servicios. Se valora experiencia en atención al público.',
    categoria: 'Administración',
    modalidad: 'PRESENCIAL',
    vacantes: 1,
  },
  {
    empresa: 'Consultora Empresarial',
    titulo: 'Auxiliar administrativo',
    descripcion:
      'Gestión documental, elaboración de informes, coordinación de reuniones y atención a clientes.',
    categoria: 'Administración',
    modalidad: 'HIBRIDO',
    vacantes: 2,
  },
  {
    empresa: 'Agencia de Viajes Horizonte',
    titulo: 'Asesor comercial',
    descripcion:
      'Asesoramiento sobre destinos, gestión de reservas y venta de paquetes turísticos.',
    categoria: 'Ventas',
    modalidad: 'PRESENCIAL',
    vacantes: 1,
  },
  {
    empresa: 'Centro de Impresiones',
    titulo: 'Asistente administrativo',
    descripcion:
      'Recepción de pedidos, atención a clientes, organización de documentos y seguimiento de trabajos.',
    categoria: 'Administración',
    modalidad: 'PRESENCIAL',
    vacantes: 1,
  },
  {
    empresa: 'Perfumería Esencias',
    titulo: 'Asistente de ventas online',
    descripcion:
      'Gestión de consultas por redes sociales, seguimiento de pedidos y atención comercial a distancia.',
    categoria: 'Ventas',
    modalidad: 'REMOTO',
    vacantes: 1,
  },
];

const postulaciones = [
  { oferta: 0, candidato: 0, estado: 'EN_REVISION' },
  { oferta: 0, candidato: 3, estado: 'ENVIADA' },
  { oferta: 0, candidato: 7, estado: 'ENVIADA' },
  { oferta: 1, candidato: 5, estado: 'SELECCIONADO' },
  { oferta: 1, candidato: 1, estado: 'NO_SELECCIONADO' },
  { oferta: 2, candidato: 6, estado: 'EN_REVISION' },
  { oferta: 2, candidato: 2, estado: 'ENVIADA' },
  { oferta: 3, candidato: 2, estado: 'ENVIADA' },
  { oferta: 4, candidato: 3, estado: 'SELECCIONADO' },
  { oferta: 4, candidato: 9, estado: 'EN_REVISION' },
  { oferta: 5, candidato: 4, estado: 'EN_REVISION' },
  { oferta: 5, candidato: 0, estado: 'ENVIADA' },
  { oferta: 6, candidato: 4, estado: 'ENVIADA' },
  { oferta: 7, candidato: 7, estado: 'ENVIADA' },
  { oferta: 8, candidato: 1, estado: 'EN_REVISION' },
  { oferta: 8, candidato: 8, estado: 'ENVIADA' },
  { oferta: 9, candidato: 3, estado: 'RETIRADA' },
  { oferta: 10, candidato: 8, estado: 'FINALIZADA' },
  { oferta: 11, candidato: 9, estado: 'FINALIZADA' },
] as const;

export async function seedOffers(
  prisma: PrismaClient,
  postulantes: Array<{ id: number }>,
) {
  const hoy = uruguayToday();

  function fechaRelativa(dias: number) {
    const fecha = new Date(hoy);
    fecha.setUTCDate(fecha.getUTCDate() + dias);
    return fecha;
  }

  const [socios, categorias] = await Promise.all([
    prisma.socio.findMany({
      select: {
        id: true,
        usuarioId: true,
        razonSocial: true,
        ciudad: true,
      },
    }),

    prisma.categoria.findMany({
      select: {
        id: true,
        nombre: true,
      },
    }),
  ]);

  const sociosPorNombre = new Map(
    socios.map((socio) => [socio.razonSocial, socio]),
  );

  const categoriasPorNombre = new Map(
    categorias.map((categoria) => [categoria.nombre, categoria.id]),
  );

  const ofertasCreadas = [];

  for (const [index, plantilla] of ofertas.entries()) {
    const socio = sociosPorNombre.get(plantilla.empresa);
    const categoriaId = categoriasPorNombre.get(plantilla.categoria);

    if (!socio || categoriaId === undefined) {
      throw new Error(`Falta el socio o la categoría de ${plantilla.titulo}.`);
    }

    const cerrada = index >= 10;

    const datos = {
      socioId: socio.id,
      creadaPor: socio.usuarioId,
      titulo: plantilla.titulo,
      descripcion: plantilla.descripcion,
      ubicacion: socio.ciudad ?? 'San José de Mayo',
      modalidad: plantilla.modalidad,
      cantidadVacantes: plantilla.vacantes,
      fechaPublicacion: fechaRelativa(-15 - index * 2),
      fechaCierre: fechaRelativa(cerrada ? -5 : 15 + index * 2),
      estado: cerrada ? ('CERRADA' as const) : ('ACTIVA' as const),
    };

    const existente = await prisma.oferta.findFirst({
      where: {
        titulo: plantilla.titulo,
        socioId: socio.id,
      },
    });

    const oferta = existente
      ? await prisma.oferta.update({
          where: { id: existente.id },
          data: datos,
        })
      : await prisma.oferta.create({
          data: datos,
        });

    await prisma.ofertaCategoria.upsert({
      where: {
        ofertaId_categoriaId: {
          ofertaId: oferta.id,
          categoriaId,
        },
      },
      update: {},
      create: {
        ofertaId: oferta.id,
        categoriaId,
      },
    });

    ofertasCreadas.push(oferta);
  }

  for (const plantilla of postulaciones) {
    const oferta = ofertasCreadas[plantilla.oferta];
    const candidato = postulantes[plantilla.candidato];

    if (!oferta || !candidato) {
      throw new Error('No se encontró la oferta o el postulante.');
    }

    const estados = ['ENVIADA'] as Array<
      (typeof postulaciones)[number]['estado'] | 'ENVIADA'
    >;

    if (plantilla.estado !== 'ENVIADA' && plantilla.estado !== 'RETIRADA') {
      estados.push('EN_REVISION');
    }

    if (plantilla.estado === 'FINALIZADA') {
      estados.push('SELECCIONADO');
    }

    if (plantilla.estado !== 'ENVIADA' && plantilla.estado !== 'EN_REVISION') {
      estados.push(plantilla.estado);
    }

    const fechaPostulacion = new Date(oferta.fechaPublicacion);

    fechaPostulacion.setUTCDate(fechaPostulacion.getUTCDate() + 2);

    await prisma.$transaction(async (tx) => {
      const postulacion = await tx.postulacion.upsert({
        where: {
          ofertaId_postulanteId: {
            ofertaId: oferta.id,
            postulanteId: candidato.id,
          },
        },
        update: {
          estado: plantilla.estado,
          fechaPostulacion,
        },
        create: {
          ofertaId: oferta.id,
          postulanteId: candidato.id,
          estado: plantilla.estado,
          fechaPostulacion,
        },
      });

      await tx.historialPostulacion.deleteMany({
        where: {
          postulacionId: postulacion.id,
        },
      });

      await tx.historialPostulacion.createMany({
        data: estados.map((estado, index) => {
          const fecha = new Date(fechaPostulacion);

          fecha.setUTCDate(fecha.getUTCDate() + index);

          return {
            postulacionId: postulacion.id,
            estado,
            fecha,
          };
        }),
      });
    });
  }

  console.log(`Seed de ofertas: ${ofertasCreadas.length} ofertas preparadas.`);

  console.log(
    `Seed de postulaciones: ${postulaciones.length} postulaciones preparadas.`,
  );
}
