import { avisarNotificacionNueva } from '@/config/socket';
import { Prisma } from '@/generated/prisma/client';
import type { SessionUser } from '@/middlewares/auth.middleware';
import * as applicantRepository from '@/modules/applicants/applicant.repository';
import {
  cvDownloadName,
  getCvSignedUrl,
} from '@/modules/applicants/cv-storage.service';
import * as offerRepository from '@/modules/offers/offer.repository';
import {
  ApplicationStatus,
  CreateApplicationData,
  MEMBER_APPLICATION_STATES,
  MemberApplicationStatus,
  UpdateApplicationData,
} from '@/types/application.type';
import { HttpError } from '@/utils/http-error';

import * as applicationRepository from './application.repository';

// El mensaje que el postulante deja al postularse (`observaciones`).
const MESSAGE_MAX = 2000;

const APPLICATION_STATES: ApplicationStatus[] = [
  'ENVIADA',
  'EN_REVISION',
  'SELECCIONADO',
  'NO_SELECCIONADO',
  'FINALIZADA',
];

type Application = NonNullable<
  Awaited<ReturnType<typeof applicationRepository.findById>>
>;

function canView(application: Application, actor: SessionUser) {
  switch (actor.tipo) {
    case 'ADMIN':
      return true;

    case 'SOCIO':
      return application.oferta.socioId === actor.socioId;

    case 'POSTULANTE':
      return application.postulanteId === actor.postulanteId;

    default:
      return false;
  }
}

/**
 * La postulación, si el usuario tiene acceso. Si no lo tiene se responde como
 * si no existiera, para no revelar qué IDs hay.
 */
async function findAccessible(id: number, actor: SessionUser) {
  const application = await applicationRepository.findById(id);

  if (!application || !canView(application, actor)) {
    throw new HttpError(404, 'Postulación no encontrada');
  }

  return application;
}

export async function getAll() {
  return applicationRepository.findAll();
}

export async function getById(id: number, actor: SessionUser) {
  return findAccessible(id, actor);
}

export async function create(data: CreateApplicationData, actor: SessionUser) {
  // El postulante es siempre el de la sesión: si viniera del body, cualquiera
  // podría postular a otra persona.
  const postulanteId = actor.postulanteId;

  if (!postulanteId) {
    throw new Error('El usuario no tiene un perfil de postulante');
  }

  if (!data.ofertaId) {
    throw new Error('Faltan datos obligatorios');
  }

  if (!Number.isInteger(data.ofertaId) || data.ofertaId <= 0) {
    throw new Error('La oferta no es válida');
  }

  if (
    data.observaciones !== undefined &&
    typeof data.observaciones !== 'string'
  ) {
    throw new Error('El campo observaciones no es válido');
  }

  if (data.observaciones && data.observaciones.trim().length > MESSAGE_MAX) {
    throw new Error(
      `El mensaje no puede superar los ${MESSAGE_MAX} caracteres`,
    );
  }

  const cvId = data.cvId ?? undefined;

  if (cvId !== undefined && (!Number.isInteger(cvId) || cvId <= 0)) {
    throw new Error('El CV elegido no es válido');
  }

  const offer = await offerRepository.findById(data.ofertaId);

  if (!offer) {
    throw new Error('Oferta no encontrada');
  }

  // Una oferta con la fecha de cierre vencida está cerrada aunque todavía
  // figure como activa en la base (se cierra sola en la próxima lectura).
  if (
    offer.estado !== 'ACTIVA' ||
    (offer.fechaCierre && offer.fechaCierre < new Date())
  ) {
    throw new Error('La oferta no está activa');
  }

  const applicant = await applicantRepository.findById(postulanteId);

  if (!applicant) {
    throw new Error('Postulante no encontrado');
  }

  // Un certificado no es un CV: no se manda a una oferta ni cuenta como CV
  // para poder postularse (RF-17).
  const pdfCvs = applicant.cvs.filter((cv) => cv.tipo === 'CV');

  // El PDF elegido tiene que ser un CV del propio postulante.
  if (cvId !== undefined && !pdfCvs.some((cv) => cv.id === cvId)) {
    throw new Error('El CV elegido no es válido');
  }

  // Alcanza con un CV en PDF o con el CV del formulario (al menos un estudio
  // o una experiencia laboral).
  const hasCv =
    pdfCvs.length > 0 ||
    applicant._count.estudios > 0 ||
    applicant._count.experiencias > 0;

  if (!hasCv) {
    throw new Error('Completá tu CV o subí uno en PDF antes de postularte');
  }

  const existingApplication =
    await applicationRepository.findByOfferAndApplicant(
      data.ofertaId,
      postulanteId,
    );

  // Si la había retirado, vuelve a postularse con la misma fila: la oferta
  // admite una sola postulación por persona.
  if (existingApplication?.estado === 'RETIRADA') {
    const reactivated = await applicationRepository.reactivate({
      id: existingApplication.id,
      observaciones: data.observaciones?.trim(),
      cvId,
    });

    if (reactivated) return reactivated;
  }

  if (existingApplication) {
    throw new Error('El postulante ya se postuló a esta oferta');
  }

  try {
    return await applicationRepository.create({
      ofertaId: data.ofertaId,
      postulanteId,
      observaciones: data.observaciones?.trim(),
      cvId,
    });
  } catch (error) {
    // Dos envíos a la vez (doble clic): la verificación de arriba no alcanza
    // y lo frena la restricción única de la base.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new Error('El postulante ya se postuló a esta oferta');
    }

    throw error;
  }
}

/** Las postulaciones del postulante de la sesión. */
export async function getMine(actor: SessionUser) {
  if (!actor.postulanteId) {
    throw new HttpError(404, 'Postulante no encontrado');
  }

  return applicationRepository.findByApplicant(actor.postulanteId);
}

/** Las postulaciones recibidas en las ofertas de la empresa del socio. */
/**
 * Pasa los certificados del postulante (que el repositorio trae en
 * `postulante.cvs`) a `certificados`, al lado del CV elegido: así
 * `postulante` sigue siendo solo el CV del formulario.
 */
function withCertificates<
  T extends { postulante: { cvs: unknown[] } & Record<string, unknown> },
>(application: T) {
  const { cvs, ...postulante } = application.postulante;

  return { ...application, postulante, certificados: cvs };
}

export async function getReceived(actor: SessionUser) {
  if (!actor.socioId) {
    throw new HttpError(404, 'Socio no encontrado');
  }

  const applications = await applicationRepository.findReceivedBySocio(
    actor.socioId,
  );

  return applications.map(withCertificates);
}

export async function getReceivedById(id: number, actor: SessionUser) {
  const application = actor.socioId
    ? await applicationRepository.findReceivedById(id, actor.socioId)
    : null;

  if (!application) {
    throw new HttpError(404, 'Postulación no encontrada');
  }

  return withCertificates(application);
}

/**
 * Enlace firmado y temporal a un PDF del postulante de una postulación
 * recibida: el CV que eligió para esa postulación o uno de sus certificados.
 * Si la postulación no es de una oferta del socio, o el PDF no es uno de
 * esos, se responde como si no existiera.
 */
export async function getReceivedCvFileUrl(
  applicationId: number,
  cvId: number,
  actor: SessionUser,
  descargar = false,
) {
  const file = actor.socioId
    ? await applicationRepository.findReceivedCvFile(
        applicationId,
        actor.socioId,
        cvId,
      )
    : null;

  if (!file?.archivoUrl) {
    throw new HttpError(404, 'CV no encontrado');
  }

  return {
    url: await getCvSignedUrl(
      file.archivoUrl,
      descargar ? cvDownloadName(file) : undefined,
    ),
  };
}

const STATUS_LABELS: Record<MemberApplicationStatus, string> = {
  EN_REVISION: 'En revisión',
  SELECCIONADO: 'Seleccionado',
  NO_SELECCIONADO: 'No seleccionado',
};

function statusMessage(
  estado: MemberApplicationStatus,
  titulo: string,
  empresa: string,
) {
  switch (estado) {
    case 'EN_REVISION':
      return `${empresa} está revisando tu postulación a «${titulo}».`;

    case 'SELECCIONADO':
      return `Tu postulación a «${titulo}» en ${empresa} fue seleccionada.`;

    case 'NO_SELECCIONADO':
      return `Tu postulación a «${titulo}» en ${empresa} no fue seleccionada. Gracias por tu interés.`;
  }
}

/**
 * La empresa solo cambia el estado, y solo a los que le corresponden. Las
 * observaciones son el mensaje del postulante: la empresa las lee pero no las
 * pisa. Cada cambio le llega al postulante como notificación.
 */
async function updateAsMember(
  id: number,
  data: Record<string, unknown>,
  actor: SessionUser,
) {
  const application = await applicationRepository.findForStatusChange(id);

  if (!application || application.oferta.socioId !== actor.socioId) {
    throw new HttpError(404, 'Postulación no encontrada');
  }

  if (data.observaciones !== undefined) {
    throw new HttpError(
      400,
      'Las observaciones las escribe el postulante y no se pueden modificar',
    );
  }

  if (data.estado === undefined) {
    throw new HttpError(400, 'Indicá el nuevo estado de la postulación');
  }

  if (
    !MEMBER_APPLICATION_STATES.includes(data.estado as MemberApplicationStatus)
  ) {
    throw new HttpError(400, 'El estado de la postulación no es válido');
  }

  const estado = data.estado as MemberApplicationStatus;

  if (application.estado === 'FINALIZADA') {
    throw new HttpError(
      409,
      'La postulación está finalizada y ya no se puede cambiar',
    );
  }

  if (application.estado === 'RETIRADA') {
    throw new HttpError(
      409,
      'El postulante retiró su postulación y ya no se puede cambiar',
    );
  }

  if (application.estado !== estado) {
    const recipient = application.postulante.usuario;

    const changed = await applicationRepository.changeStatus({
      id,
      from: application.estado,
      to: estado,
      notification: recipient.activo
        ? {
            titulo: `Tu postulación: ${STATUS_LABELS[estado]}`,
            mensaje: statusMessage(
              estado,
              application.oferta.titulo,
              application.oferta.socio.razonSocial,
            ),
            creadoPorId: actor.id,
            usuarioId: recipient.id,
          }
        : null,
    });

    if (!changed) {
      throw new HttpError(
        409,
        'La postulación cambió mientras la estabas viendo. Actualizá la página.',
      );
    }

    if (changed.notificacionId !== null) {
      void avisarNotificacionNueva(changed.notificacionId, [recipient.id]);
    }
  }

  return getReceivedById(id, actor);
}

export async function update(
  id: number,
  data: UpdateApplicationData,
  actor: SessionUser,
) {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new HttpError(400, 'Datos inválidos');
  }

  if (actor.tipo === 'SOCIO') {
    return updateAsMember(id, data, actor);
  }

  await findAccessible(id, actor);

  if (data.estado !== undefined && !APPLICATION_STATES.includes(data.estado)) {
    throw new HttpError(400, 'El estado de la postulación no es válido');
  }

  if (
    data.observaciones !== undefined &&
    typeof data.observaciones !== 'string'
  ) {
    throw new HttpError(400, 'El campo observaciones no es válido');
  }

  if (data.observaciones && data.observaciones.length > MESSAGE_MAX) {
    throw new HttpError(
      400,
      `Las observaciones no pueden superar los ${MESSAGE_MAX} caracteres`,
    );
  }

  return applicationRepository.update(id, {
    estado: data.estado,
    observaciones: data.observaciones,
  });
}

/** Borra la postulación. Solo la administración (el postulante la retira). */
export async function remove(id: number, actor: SessionUser) {
  await findAccessible(id, actor);

  return applicationRepository.remove(id);
}

/**
 * El postulante se retira de una postulación, en cualquier estado: incluso
 * si ya fue seleccionado, es darse de baja de ese trabajo (RF-40). No se
 * borra: queda como RETIRADA, la empresa la sigue viendo y recibe un aviso.
 * Mientras la oferta siga abierta, puede volver a postularse.
 */
export async function withdraw(id: number, actor: SessionUser) {
  const application = await applicationRepository.findForWithdraw(id);

  if (!application || application.postulanteId !== actor.postulanteId) {
    throw new HttpError(404, 'Postulación no encontrada');
  }

  if (application.estado === 'RETIRADA') {
    throw new HttpError(409, 'Ya retiraste esta postulación');
  }

  const recipient = application.oferta.socio.usuario;
  const { nombre, apellido } = application.postulante;

  const changed = await applicationRepository.changeStatus({
    id,
    from: application.estado,
    to: 'RETIRADA',
    notification: recipient.activo
      ? {
          titulo: 'Postulación retirada',
          mensaje: `${nombre} ${apellido} retiró su postulación a «${application.oferta.titulo}».`,
          creadoPorId: actor.id,
          usuarioId: recipient.id,
        }
      : null,
  });

  if (!changed) {
    throw new HttpError(
      409,
      'La postulación cambió mientras la estabas viendo. Actualizá la página.',
    );
  }

  if (changed.notificacionId !== null) {
    void avisarNotificacionNueva(changed.notificacionId, [recipient.id]);
  }

  return { id, estado: 'RETIRADA' as const };
}
