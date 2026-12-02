import { prisma } from '@/config/prisma';
import { cvDataSelect, fileSelect } from '@/modules/applicants/cv.repository';
import type { ApplicationStatus } from '@/types/application.type';

/** Los estados por los que pasó, del primero al último (RF-39). */
const historySelect = {
  select: { estado: true, fecha: true },
  orderBy: [{ fecha: 'asc' as const }, { id: 'asc' as const }],
};

const applicationInclude = {
  historial: historySelect,
  oferta: {
    select: {
      id: true,
      socioId: true,
      titulo: true,
      estado: true,
    },
  },
  postulante: {
    include: {
      usuario: {
        select: {
          id: true,
          email: true,
          activo: true,
        },
      },
      cvs: true,
    },
  },
} as const;

export function findAll() {
  return prisma.postulacion.findMany({
    include: applicationInclude,
    orderBy: {
      fechaPostulacion: 'desc',
    },
  });
}

const accessibleApplicationSelect = {
  historial: historySelect,
  id: true,
  ofertaId: true,
  postulanteId: true,
  cvId: true,
  fechaPostulacion: true,
  estado: true,
  observaciones: true,
  oferta: {
    select: {
      id: true,
      socioId: true,
      titulo: true,
      estado: true,
    },
  },
  cv: {
    select: fileSelect,
  },
  postulante: {
    select: cvDataSelect,
  },
} as const;

export function findById(id: number) {
  return prisma.postulacion.findUnique({
    where: { id },
    select: accessibleApplicationSelect,
  });
}

export function findByOfferAndApplicant(
  ofertaId: number,
  postulanteId: number,
) {
  return prisma.postulacion.findUnique({
    where: {
      ofertaId_postulanteId: {
        ofertaId,
        postulanteId,
      },
    },
  });
}

export function create(data: {
  ofertaId: number;
  postulanteId: number;
  observaciones?: string;
  cvId?: number;
}) {
  return prisma.postulacion.create({
    data: { ...data, historial: { create: { estado: 'ENVIADA' } } },
    include: applicationInclude,
  });
}

/**
 * Lo que edita la administración. Si cambia el estado, también queda en el
 * historial, en la misma transacción.
 */
export function update(
  id: number,
  data: {
    estado?: ApplicationStatus;
    observaciones?: string;
  },
) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.postulacion.findUniqueOrThrow({
      where: { id },
      select: { estado: true },
    });

    if (data.estado !== undefined && data.estado !== before.estado) {
      await tx.historialPostulacion.create({
        data: { postulacionId: id, estado: data.estado },
      });
    }

    return tx.postulacion.update({
      where: { id },
      data,
      include: applicationInclude,
    });
  });
}

export function remove(id: number) {
  return prisma.postulacion.delete({
    where: { id },
  });
}

/**
 * Vuelve a postular a quien había retirado su postulación a la misma oferta:
 * se reusa la fila (hay una sola por oferta y postulante) como si fuera nueva.
 * Solo cambia si sigue retirada; si no, devuelve null.
 */
export async function reactivate(data: {
  id: number;
  observaciones?: string;
  cvId?: number;
}) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.postulacion.updateMany({
      where: { id: data.id, estado: 'RETIRADA' },
      data: {
        estado: 'ENVIADA',
        fechaPostulacion: new Date(),
        observaciones: data.observaciones ?? null,
        cvId: data.cvId ?? null,
      },
    });

    if (count === 0) return null;

    // El historial no se borra: muestra que se retiró y volvió a postularse.
    await tx.historialPostulacion.create({
      data: { postulacionId: data.id, estado: 'ENVIADA' },
    });

    return tx.postulacion.findUnique({
      where: { id: data.id },
      include: applicationInclude,
    });
  });
}

/** Lo necesario para que el postulante la retire y avisarle a la empresa. */
export function findForWithdraw(id: number) {
  return prisma.postulacion.findUnique({
    where: { id },
    select: {
      id: true,
      estado: true,
      postulanteId: true,
      postulante: {
        select: {
          nombre: true,
          apellido: true,
        },
      },
      oferta: {
        select: {
          titulo: true,
          socio: {
            select: {
              usuario: {
                select: {
                  id: true,
                  activo: true,
                },
              },
            },
          },
        },
      },
    },
  });
}

// Lo que ve la empresa de cada postulación a sus ofertas: datos de contacto,
// el CV del formulario, SOLO el PDF de CV que el postulante eligió para esa
// oferta (no todos los que tiene) y sus certificados (RF-17), que acompañan a
// cualquier postulación. Van sin su ruta interna: se abren con un enlace
// firmado (`GET /postulaciones/recibidas/:id/cv/:cvId`).
//
// Los certificados viajan dentro de `postulante.cvs` solo porque Prisma no
// deja elegir otro nombre: el service los saca de ahí y los pone en
// `certificados` (ver `withCertificates`).
const receivedApplicationSelect = {
  historial: historySelect,
  id: true,
  fechaPostulacion: true,
  estado: true,
  observaciones: true,
  oferta: {
    select: {
      id: true,
      titulo: true,
      estado: true,
    },
  },
  cv: {
    select: fileSelect,
  },
  postulante: {
    select: {
      ...cvDataSelect,
      cvs: {
        where: { tipo: 'CERTIFICADO' },
        select: fileSelect,
        orderBy: { fechaActualizacion: 'desc' },
      },
    },
  },
} as const;

export function findReceivedBySocio(socioId: number) {
  return prisma.postulacion.findMany({
    where: {
      oferta: { socioId },
    },
    select: receivedApplicationSelect,
    orderBy: [{ fechaPostulacion: 'desc' }, { id: 'desc' }],
  });
}

export function findReceivedById(id: number, socioId: number) {
  return prisma.postulacion.findFirst({
    where: {
      id,
      oferta: { socioId },
    },
    select: receivedApplicationSelect,
  });
}

// Lo que ve el postulante de sus propias postulaciones: la oferta y la empresa
// que la publicó, sin datos internos de la oferta ni de su cuenta, y el PDF
// que mandó (sin su ruta interna; lo abre con su propio enlace firmado).
const ownApplicationSelect = {
  historial: historySelect,
  id: true,
  fechaPostulacion: true,
  estado: true,
  observaciones: true,
  cv: {
    select: fileSelect,
  },
  oferta: {
    select: {
      id: true,
      titulo: true,
      estado: true,
      ubicacion: true,
      modalidad: true,
      fechaCierre: true,
      socio: {
        select: {
          razonSocial: true,
        },
      },
    },
  },
} as const;

/**
 * Un PDF de una postulación a una oferta del socio: el CV que el postulante
 * eligió mandar a esa postulación, o uno de sus certificados. Los otros CV
 * que tenga cargados no.
 */
export function findReceivedCvFile(
  applicationId: number,
  socioId: number,
  cvId: number,
) {
  const application = { id: applicationId, oferta: { socioId } };

  return prisma.cv.findFirst({
    where: {
      id: cvId,
      OR: [
        { postulaciones: { some: application } },
        {
          tipo: 'CERTIFICADO',
          postulante: { postulaciones: { some: application } },
        },
      ],
    },
    select: { archivoUrl: true, nombreArchivo: true, tipo: true },
  });
}

export function findByApplicant(postulanteId: number) {
  return prisma.postulacion.findMany({
    where: { postulanteId },
    select: ownApplicationSelect,
    orderBy: [{ fechaPostulacion: 'desc' }, { id: 'desc' }],
  });
}

/** Lo necesario para cambiar el estado y avisarle al postulante. */
export function findForStatusChange(id: number) {
  return prisma.postulacion.findUnique({
    where: { id },
    select: {
      id: true,
      estado: true,
      oferta: {
        select: {
          socioId: true,
          titulo: true,
          socio: {
            select: {
              razonSocial: true,
            },
          },
        },
      },
      postulante: {
        select: {
          usuario: {
            select: {
              id: true,
              activo: true,
            },
          },
        },
      },
    },
  });
}

type StatusChange = {
  id: number;
  from: ApplicationStatus;
  to: ApplicationStatus;
  notification: {
    titulo: string;
    mensaje: string;
    creadoPorId: number;
    usuarioId: number;
  } | null;
};

/**
 * Cambia el estado y crea el aviso al postulante en la misma transacción: o
 * pasan las dos cosas o ninguna. El estado solo cambia si sigue siendo el que
 * se leyó (`from`); si otro cambio llegó antes, devuelve null y no avisa.
 * Si cambió, devuelve el id del aviso creado (o null si no hubo aviso), para
 * avisarlo en tiempo real recién cuando la transacción ya terminó.
 */
export function changeStatus({ id, from, to, notification }: StatusChange) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.postulacion.updateMany({
      where: { id, estado: from },
      data: { estado: to },
    });

    if (count === 0) return null;

    await tx.historialPostulacion.create({
      data: { postulacionId: id, estado: to },
    });

    if (!notification) return { notificacionId: null };

    const { id: notificacionId } = await tx.notificacion.create({
      data: {
        titulo: notification.titulo,
        mensaje: notification.mensaje,
        tipo: 'NORMAL',
        creadoPorId: notification.creadoPorId,
        destinatarios: {
          create: { usuarioId: notification.usuarioId },
        },
      },
      select: { id: true },
    });

    return { notificacionId };
  });
}
