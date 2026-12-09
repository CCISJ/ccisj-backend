import type { PrismaClient } from '../../src/generated/prisma/client';
import { uruguayToday } from '../../src/utils/date';

const notificaciones = [
  {
    titulo: 'Nuevas oportunidades laborales',
    mensaje:
      'Se encuentran disponibles nuevas ofertas laborales en la bolsa de empleo. Invitamos a los postulantes a consultar las oportunidades y mantener actualizado su perfil.',
    destinatarios: 'POSTULANTES',
    diasAtras: 2,
  },
  {
    titulo: 'Recordatorio de cuotas sociales',
    mensaje:
      'Recordamos a las empresas asociadas que pueden consultar el estado de sus cuotas sociales desde el sistema de gestión de socios.',
    destinatarios: 'SOCIOS',
    diasAtras: 5,
  },
  {
    titulo: 'Campaña comercial de fin de año',
    mensaje:
      'Invitamos a los comercios asociados a participar en las actividades de promoción comercial previstas para diciembre.',
    destinatarios: 'SOCIOS',
    diasAtras: 8,
  },
  {
    titulo: 'Documentación disponible para directiva',
    mensaje:
      'Se incorporaron nuevos documentos institucionales en el módulo de Gestoría. Los integrantes de la directiva pueden consultar la información disponible.',
    destinatarios: 'DIRECTIVOS',
    diasAtras: 10,
  },
  {
    titulo: 'Actualización de perfiles laborales',
    mensaje:
      'Recomendamos revisar los datos personales, estudios, experiencia laboral y documentos adjuntos para mantener actualizado el perfil profesional.',
    destinatarios: 'POSTULANTES',
    diasAtras: 14,
  },
  {
    titulo: 'Propuesta de capacitaciones para comercios',
    mensaje:
      'El Centro Comercial se encuentra organizando actividades de capacitación en herramientas digitales, atención al cliente y gestión empresarial.',
    destinatarios: 'SOCIOS',
    diasAtras: 18,
  },
  {
    titulo: 'Información sobre trámites comerciales',
    mensaje:
      'Se recuerda a los integrantes de la directiva que pueden consultar información relacionada con trámites y habilitaciones comerciales en Gestoría.',
    destinatarios: 'DIRECTIVOS',
    diasAtras: 22,
  },
  {
    titulo: 'Bienvenida al sistema de gestión',
    mensaje:
      'Les damos la bienvenida a la plataforma del Centro Comercial. Desde este espacio podrán acceder a los servicios disponibles y recibir comunicaciones institucionales.',
    destinatarios: 'TODOS',
    diasAtras: 30,
  },
] as const;

export async function seedNotifications(prisma: PrismaClient, adminId: number) {
  const hoy = uruguayToday();

  const [socios, postulantes] = await Promise.all([
    prisma.socio.findMany({
      select: {
        usuarioId: true,
        tipo: true,
      },
      orderBy: { id: 'asc' },
    }),

    prisma.postulante.findMany({
      select: {
        usuarioId: true,
      },
      orderBy: { id: 'asc' },
    }),
  ]);

  const usuariosSocios = socios.map((socio) => socio.usuarioId);

  const usuariosDirectivos = socios
    .filter((socio) => socio.tipo === 'DIRECTIVO')
    .map((socio) => socio.usuarioId);

  const usuariosPostulantes = postulantes.map(
    (postulante) => postulante.usuarioId,
  );

  const grupos = {
    SOCIOS: usuariosSocios,
    DIRECTIVOS: usuariosDirectivos,
    POSTULANTES: usuariosPostulantes,
    TODOS: [...usuariosSocios, ...usuariosPostulantes],
  };

  let totalDestinatarios = 0;

  for (const plantilla of notificaciones) {
    const fechaCreacion = new Date(hoy);

    fechaCreacion.setUTCDate(fechaCreacion.getUTCDate() - plantilla.diasAtras);

    fechaCreacion.setUTCHours(13, 0, 0, 0);

    const destinatarios = [...new Set(grupos[plantilla.destinatarios])];

    await prisma.$transaction(async (tx) => {
      const existente = await tx.notificacion.findFirst({
        where: {
          titulo: plantilla.titulo,
          creadoPorId: adminId,
        },
      });

      const datos = {
        titulo: plantilla.titulo,
        mensaje: plantilla.mensaje,
        tipo: 'NORMAL' as const,
        activa: true,
        fechaCreacion,
        creadoPorId: adminId,
      };

      const notificacion = existente
        ? await tx.notificacion.update({
            where: { id: existente.id },
            data: datos,
          })
        : await tx.notificacion.create({
            data: datos,
          });

      await tx.notificacionUsuario.createMany({
        data: destinatarios.map((usuarioId, index) => {
          const leida =
            plantilla.diasAtras >= 14 ||
            (plantilla.diasAtras >= 5 && index % 3 !== 0);

          const fechaLectura = leida
            ? new Date(fechaCreacion.getTime() + 24 * 60 * 60 * 1000)
            : null;

          return {
            notificacionId: notificacion.id,
            usuarioId,
            leida,
            fechaLectura,
            emergenteVista: false,
            fechaEmergenteVista: null,
          };
        }),
        skipDuplicates: true,
      });
    });

    totalDestinatarios += destinatarios.length;
  }

  console.log(
    `Seed de notificaciones: ${notificaciones.length} comunicaciones preparadas.`,
  );

  console.log(
    `Seed de notificaciones: ${totalDestinatarios} asignaciones a destinatarios.`,
  );
}
