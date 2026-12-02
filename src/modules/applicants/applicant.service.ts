import argon2 from 'argon2';

import * as usuarioRepository from '@/modules/users/user.repository';
import { CandidateSearchFilters } from '@/types/application.type';
import { UpdateApplicantData } from '@/types/user.type';
import { EMAIL_MAX, EMAIL_PATTERN, normalizeEmail } from '@/utils/email';
import { HttpError } from '@/utils/http-error';
import { assertPasswordPolicy } from '@/utils/password';

import * as applicantRepository from './applicant.repository';
import { parseCategoryPreferences } from './category-preferences';
import { cvDownloadName, getCvSignedUrl } from './cv-storage.service';

// Los mismos largos que la base (`VarChar(100)` y `VarChar(50)`): pasarse
// terminaba en un error de Prisma en vez de un mensaje claro.
const FIELD_RULES = {
  nombre: { label: 'El nombre', max: 100 },
  apellido: { label: 'El apellido', max: 100 },
  telefono: { label: 'El teléfono', max: 50 },
} as const;

type ProfileField = keyof typeof FIELD_RULES;

function assertObject(body: unknown): asserts body is Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'Datos inválidos');
  }
}

function parseField(field: ProfileField, value: unknown) {
  if (typeof value !== 'string') {
    throw new Error(`El campo ${field} no es válido`);
  }

  const trimmed = value.trim();
  const { label, max } = FIELD_RULES[field];

  if (trimmed.length > max) {
    throw new Error(`${label} no puede superar los ${max} caracteres`);
  }

  return trimmed;
}

async function findExisting(id: number) {
  const applicant = await applicantRepository.findById(id);

  if (!applicant) {
    throw new HttpError(404, 'Postulante no encontrado');
  }

  return applicant;
}

export async function getAll() {
  return applicantRepository.findAll();
}

export async function getById(id: number) {
  return findExisting(id);
}

export async function create(body: unknown) {
  assertObject(body);

  const { usuarioId } = body;

  if (!usuarioId || !body.nombre || !body.apellido) {
    throw new Error('Faltan datos obligatorios');
  }

  // Tipos antes de consultar la base: un objeto en lugar de un texto o un
  // número llegaría a Prisma como filtro o como escritura anidada.
  if (!Number.isInteger(usuarioId) || (usuarioId as number) <= 0) {
    throw new Error('Datos inválidos');
  }

  const nombre = parseField('nombre', body.nombre);
  const apellido = parseField('apellido', body.apellido);
  const telefono =
    body.telefono === undefined
      ? undefined
      : parseField('telefono', body.telefono);

  if (!nombre || !apellido) {
    throw new Error('Faltan datos obligatorios');
  }

  const usuario = await usuarioRepository.findByIdWithApplicant(
    usuarioId as number,
  );

  if (!usuario) {
    throw new Error('Usuario no encontrado');
  }

  if (usuario.tipo !== 'POSTULANTE') {
    throw new Error('El usuario debe ser de tipo POSTULANTE');
  }

  if (usuario.postulante) {
    throw new Error('El usuario ya tiene un postulante asociado');
  }

  return applicantRepository.create({
    usuarioId: usuarioId as number,
    nombre,
    apellido,
    telefono,
  });
}

/**
 * Registro público de un postulante: crea su cuenta y su perfil. Valida todo
 * antes de tocar la base y nunca acepta el tipo de usuario desde el body:
 * por esta vía solo se crean postulantes.
 */
export async function register(body: unknown) {
  assertObject(body);

  const { email: rawEmail, password } = body;

  if (
    !rawEmail ||
    !password ||
    !body.nombre ||
    !body.apellido ||
    !body.telefono
  ) {
    throw new HttpError(400, 'Faltan datos obligatorios');
  }

  if (typeof rawEmail !== 'string' || typeof password !== 'string') {
    throw new HttpError(400, 'Datos inválidos');
  }

  const email = normalizeEmail(rawEmail);

  if (email.length > EMAIL_MAX || !EMAIL_PATTERN.test(email)) {
    throw new HttpError(400, 'El email no es válido');
  }

  assertPasswordPolicy(password, 'La contraseña', [
    email,
    body.nombre,
    body.apellido,
  ]);

  const nombre = parseField('nombre', body.nombre);
  const apellido = parseField('apellido', body.apellido);
  const telefono = parseField('telefono', body.telefono);

  if (!nombre || !apellido || !telefono) {
    throw new HttpError(400, 'Faltan datos obligatorios');
  }

  const categoriaIds = await parseCategoryPreferences(body.categoriaIds);

  if (await usuarioRepository.findByEmail(email)) {
    throw new HttpError(409, 'Ya existe una cuenta con ese email');
  }

  return applicantRepository.createWithAccount({
    email,
    passwordHash: await argon2.hash(password),
    nombre,
    apellido,
    telefono,
    categoriaIds,
  });
}

export async function update(id: number, body: unknown) {
  assertObject(body);

  await findExisting(id);

  // Solo los campos del perfil: el body completo iba directo a Prisma y
  // permitía, por ejemplo, cambiar el `usuarioId`.
  const changes: UpdateApplicantData = {};

  for (const field of ['nombre', 'apellido', 'telefono'] as const) {
    if (body[field] === undefined) continue;

    changes[field] = parseField(field, body[field]);
  }

  if (changes.nombre === '' || changes.apellido === '') {
    throw new Error('Nombre y apellido no pueden quedar vacíos');
  }

  return applicantRepository.update(id, changes);
}

export async function remove(id: number) {
  await findExisting(id);

  return applicantRepository.remove(id);
}

/**
 * Quién mira la bolsa de candidatos. Una empresa socia (común o directiva)
 * solo encuentra a los postulantes que eligieron que las empresas los
 * encuentren ("Mi perfil"); la administración, a todos, porque gestiona las
 * cuentas. La empresa de una oferta ve igual a quienes se postularon a ella:
 * eso va por las postulaciones, no por la bolsa.
 */
export type CandidateViewer = { admin: boolean };

export async function searchCandidates(
  query: Record<string, unknown>,
  viewer: CandidateViewer,
) {
  const search = query.search;

  if (
    search !== undefined &&
    (typeof search !== 'string' || search.trim().length > 100)
  ) {
    throw new HttpError(400, 'La búsqueda no es válida');
  }

  const parsePositiveInt = (value: unknown, fallback?: number) => {
    if (value === undefined) return fallback;

    if (
      typeof value !== 'string' ||
      !/^[1-9]\d*$/.test(value) ||
      !Number.isSafeInteger(Number(value))
    ) {
      throw new HttpError(400, 'Parámetro numérico inválido');
    }

    return Number(value);
  };

  const parseBoolean = (value: unknown) => {
    if (value === undefined) return undefined;
    if (value === 'true') return true;
    if (value === 'false') return false;

    throw new HttpError(400, 'Filtro booleano inválido');
  };

  const filters: CandidateSearchFilters = {
    search: typeof search === 'string' ? search.trim() : undefined,
    categoriaId: parsePositiveInt(query.categoriaId),
    conEstudios: parseBoolean(query.conEstudios),
    conExperiencia: parseBoolean(query.conExperiencia),
    page: parsePositiveInt(query.page, 1)!,
    limit: parsePositiveInt(query.limit, 10)!,
    soloVisiblesParaEmpresas: !viewer.admin,
  };

  if (filters.limit > 50) {
    throw new HttpError(400, 'El límite máximo es 50');
  }

  return applicantRepository.searchCandidates(filters);
}

/**
 * La ficha de un candidato. La administración ve además su cuenta (el email
 * con el que entra), para poder restablecerle la contraseña; un directivo no.
 */
export async function getCandidateById(id: number, viewer: CandidateViewer) {
  // Un postulante que no eligió aparecer da 404 para una empresa, igual que
  // uno que no existe: la empresa no puede averiguar quién está registrado.
  const candidate = await applicantRepository.findCandidateById(
    id,
    !viewer.admin,
  );

  if (!candidate) {
    throw new HttpError(404, 'Candidato no encontrado');
  }

  const { usuario, ...ficha } = candidate;

  return viewer.admin
    ? { ...ficha, cuenta: { usuarioId: usuario.id, email: usuario.email } }
    : ficha;
}

export async function getCandidateCvFileUrl(
  candidateId: number,
  cvId: number,
  viewer: CandidateViewer,
  descargar = false,
) {
  const file = await applicantRepository.findCandidateCvFile(
    candidateId,
    cvId,
    !viewer.admin,
  );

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
