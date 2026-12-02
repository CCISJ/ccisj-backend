import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import app from '../src/app';
import { prisma } from '../src/config/prisma';
import { cvDownloadName } from '../src/modules/applicants/cv-storage.service';
import { createApplicant, createMember, deleteUsers } from './session';
import { storageFalso } from './storage-falso';

// Supabase Storage se reemplaza por uno en memoria (ver storage-falso.ts).
vi.mock('../src/config/supabase', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../src/config/supabase')>();
  const { supabaseFalso } = await import('./storage-falso.js');

  return { ...original, getSupabase: () => supabaseFalso };
});

const storage = storageFalso;

const PDF = Buffer.from('%PDF-1.7\nCV de prueba');
const NOT_PDF = Buffer.from('esto no es un pdf');

const validCv = {
  nombre: 'Ana',
  apellido: 'Pérez',
  telefono: '099111222',
  direccion: '18 de Julio 456, San José',
  fechaNacimiento: '1998-04-12',
  otros: 'Libreta de conducir',
  estudios: [
    {
      tipo: 'CURRICULAR',
      institucion: 'UTEC',
      titulo: 'Tecnólogo en Informática',
      fechaInicio: '2022-03',
      enCurso: true,
      fechaFin: '2025-12',
    },
    {
      tipo: 'NO_CURRICULAR',
      institucion: 'INEFOP',
      titulo: 'Atención al cliente',
      fechaInicio: '2021-05',
      fechaFin: '2021-08',
    },
  ],
  experiencias: [
    {
      empresa: 'Ferretería Central',
      cargo: 'Vendedor',
      fechaInicio: '2023-01',
      fechaFin: '2024-06',
      tareas: 'Atención en mostrador',
    },
  ],
  referencias: [
    {
      tipo: 'LABORAL',
      nombre: 'María Gómez',
      relacion: 'Encargada',
      telefono: '099333444',
    },
    { tipo: 'PERSONAL', nombre: 'Luis Díaz', email: 'LUIS@ejemplo.com' },
  ],
};

describe('Mi CV', () => {
  const createdUserIds: number[] = [];

  afterAll(async () => {
    await deleteUsers(createdUserIds);
  });

  beforeEach(() => {
    storage.reset();
  });

  async function applicant() {
    const created = await createApplicant({ withCv: false });
    createdUserIds.push(created.userId);

    return created;
  }

  function uploadFiles(cookie: string[], files: Buffer[], tipo?: string) {
    let req = request(app)
      .post('/postulantes/me/cv/archivos')
      .set('Cookie', cookie);

    if (tipo !== undefined) req = req.field('tipo', tipo);

    files.forEach((file, index) => {
      req = req.attach('archivos', file, {
        filename: `cv-${index + 1}.pdf`,
        contentType: 'application/pdf',
      });
    });

    return req;
  }

  it('guarda y devuelve el CV completo, en orden', async () => {
    const { cookie } = await applicant();

    const saved = await request(app)
      .put('/postulantes/me/cv')
      .set('Cookie', cookie)
      .send(validCv);

    expect(saved.status).toBe(200);

    const response = await request(app)
      .get('/postulantes/me/cv')
      .set('Cookie', cookie);

    expect(response.status).toBe(200);
    expect(response.body.direccion).toBe('18 de Julio 456, San José');
    expect(response.body.fechaNacimiento).toMatch(/^1998-04-12/);
    expect(
      response.body.estudios.map((e: { titulo: string }) => e.titulo),
    ).toEqual(['Tecnólogo en Informática', 'Atención al cliente']);
    // En curso: la fecha de fin se descarta.
    expect(response.body.estudios[0].fechaFin).toBeNull();
    expect(response.body.experiencias).toHaveLength(1);
    expect(response.body.referencias[1].email).toBe('luis@ejemplo.com');
  });

  it('las listas se reemplazan completas al volver a guardar', async () => {
    const { cookie, postulanteId } = await applicant();

    await request(app)
      .put('/postulantes/me/cv')
      .set('Cookie', cookie)
      .send(validCv);

    const response = await request(app)
      .put('/postulantes/me/cv')
      .set('Cookie', cookie)
      .send({ ...validCv, estudios: [], referencias: [] });

    expect(response.status).toBe(200);
    expect(response.body.estudios).toEqual([]);
    expect(await prisma.estudio.count({ where: { postulanteId } })).toBe(0);
    expect(await prisma.referencia.count({ where: { postulanteId } })).toBe(0);
  });

  it.each([
    ['sin nombre', { nombre: '' }],
    ['fecha de nacimiento inválida', { fechaNacimiento: '1998-02-30' }],
    ['fecha de nacimiento futura', { fechaNacimiento: '2999-01-01' }],
    [
      'tipo de estudio inválido',
      { estudios: [{ tipo: 'X', institucion: 'A', titulo: 'B' }] },
    ],
    [
      'estudio sin institución',
      { estudios: [{ tipo: 'CURRICULAR', titulo: 'B' }] },
    ],
    [
      'fin antes del inicio',
      {
        experiencias: [
          {
            empresa: 'A',
            cargo: 'B',
            fechaInicio: '2024-05',
            fechaFin: '2023-01',
          },
        ],
      },
    ],
    [
      'referencia sin contacto',
      { referencias: [{ tipo: 'PERSONAL', nombre: 'A' }] },
    ],
    ['lista que no es lista', { estudios: 'UTEC' }],
  ])('rechaza con 400: %s', async (_caso, cambio) => {
    const { cookie } = await applicant();

    const response = await request(app)
      .put('/postulantes/me/cv')
      .set('Cookie', cookie)
      .send({ ...validCv, ...cambio });

    expect(response.status).toBe(400);
  });

  it('sube varios PDF a la vez y los lista', async () => {
    const { cookie, postulanteId } = await applicant();

    const response = await uploadFiles(cookie, [PDF, PDF, PDF]);

    expect(response.status).toBe(201);
    expect(response.body).toHaveLength(3);
    expect(response.body[0].nombreArchivo).toBe('cv-1.pdf');
    expect(response.body[0]).not.toHaveProperty('archivoUrl');
    expect(storage.files.size).toBe(3);

    for (const path of storage.files.keys()) {
      expect(path).toMatch(new RegExp(`^cvs/postulante-${postulanteId}/`));
    }

    const cv = await request(app)
      .get('/postulantes/me/cv')
      .set('Cookie', cookie);

    expect(cv.body.cvs).toHaveLength(3);
  });

  it('sube certificados aparte del CV (RF-17); sin tipo, es un CV', async () => {
    const { cookie } = await applicant();

    const cvs = await uploadFiles(cookie, [PDF]);
    const certificados = await uploadFiles(cookie, [PDF, PDF], 'CERTIFICADO');

    expect(cvs.status).toBe(201);
    expect(cvs.body[0].tipo).toBe('CV');
    expect(certificados.status).toBe(201);
    expect(certificados.body.map((f: { tipo: string }) => f.tipo)).toEqual([
      'CERTIFICADO',
      'CERTIFICADO',
    ]);

    const cv = await request(app)
      .get('/postulantes/me/cv')
      .set('Cookie', cookie);

    expect(cv.body.cvs.map((f: { tipo: string }) => f.tipo).sort()).toEqual([
      'CERTIFICADO',
      'CERTIFICADO',
      'CV',
    ]);
  });

  it('rechaza un tipo de archivo que no existe, sin subir nada', async () => {
    const { cookie } = await applicant();

    const response = await uploadFiles(cookie, [PDF], 'FOTO');

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('El tipo de archivo no es válido');
    expect(storage.files.size).toBe(0);
  });

  it('si un archivo no es PDF no sube ninguno', async () => {
    const { cookie } = await applicant();

    const response = await uploadFiles(cookie, [PDF, NOT_PDF]);

    expect(response.status).toBe(400);
    expect(storage.files.size).toBe(0);
  });

  it('responde 400 si no se manda ningún archivo', async () => {
    const { cookie } = await applicant();

    const response = await request(app)
      .post('/postulantes/me/cv/archivos')
      .set('Cookie', cookie);

    expect(response.status).toBe(400);
  });

  it('responde 413 a un PDF de más de 5 MB y no sube nada', async () => {
    const { cookie } = await applicant();

    const big = Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]);
    const response = await uploadFiles(cookie, [big]);

    expect(response.status).toBe(413);
    expect(response.body.message).toBe('Cada CV no puede superar los 5 MB');
    expect(storage.files.size).toBe(0);
  });

  it('rechaza un archivo que no se declara PDF', async () => {
    const { cookie } = await applicant();

    const response = await request(app)
      .post('/postulantes/me/cv/archivos')
      .set('Cookie', cookie)
      .attach('archivos', PDF, {
        filename: 'cv.docx',
        contentType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('Solo se permiten archivos PDF');
    expect(storage.files.size).toBe(0);
  });

  it('no acepta más de 5 PDF en una misma subida', async () => {
    const { cookie } = await applicant();

    const response = await uploadFiles(cookie, Array(6).fill(PDF));

    expect(response.status).toBe(400);
    expect(response.body.message).toBe(
      'Se pueden subir hasta 5 PDF a la vez, en el campo "archivos"',
    );
    expect(storage.files.size).toBe(0);
  });

  it('no deja tener más de 10 CV cargados', async () => {
    const { cookie } = await applicant();

    expect((await uploadFiles(cookie, Array(5).fill(PDF))).status).toBe(201);
    expect((await uploadFiles(cookie, Array(5).fill(PDF))).status).toBe(201);

    const response = await uploadFiles(cookie, [PDF]);

    expect(response.status).toBe(400);
    expect(response.body.message).toBe(
      'Podés tener hasta 10 archivos entre CV y certificados (ya tenés 10)',
    );
    expect(storage.files.size).toBe(10);
  });

  it('da un enlace firmado y borra un PDF propio', async () => {
    const { cookie } = await applicant();

    const [file] = (await uploadFiles(cookie, [PDF])).body;

    const link = await request(app)
      .get(`/postulantes/me/cv/archivos/${file.id}`)
      .set('Cookie', cookie);

    expect(link.status).toBe(200);
    expect(link.body.url).toMatch(/^https:\/\/storage\.test\/cvs\//);
    // El enlace vence al minuto: si se filtra, deja de servir enseguida.
    expect(link.body.url).toMatch(/\?expira=60$/);

    // El celular que no muestra PDF lo pide para bajar, con su nombre.
    const download = await request(app)
      .get(`/postulantes/me/cv/archivos/${file.id}?descargar=1`)
      .set('Cookie', cookie);

    expect(download.body.url).toMatch(/\?expira=60&download=cv-1\.pdf$/);

    const deleted = await request(app)
      .delete(`/postulantes/me/cv/archivos/${file.id}`)
      .set('Cookie', cookie);

    expect(deleted.status).toBe(204);
    expect(storage.files.size).toBe(0);
  });

  it('no deja ver ni borrar el PDF de otro postulante', async () => {
    const owner = await applicant();
    const other = await applicant();

    const [file] = (await uploadFiles(owner.cookie, [PDF])).body;

    const link = await request(app)
      .get(`/postulantes/me/cv/archivos/${file.id}`)
      .set('Cookie', other.cookie);
    const deleted = await request(app)
      .delete(`/postulantes/me/cv/archivos/${file.id}`)
      .set('Cookie', other.cookie);

    expect(link.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(storage.files.size).toBe(1);
  });

  it('con el CV del formulario ya se puede postular', async () => {
    const { cookie } = await applicant();
    const member = await createMember();
    createdUserIds.push(member.userId);

    const offer = await prisma.oferta.create({
      data: {
        socioId: member.socioId,
        creadaPor: member.userId,
        titulo: 'Oferta para el test de CV',
        descripcion: 'Descripción',
        estado: 'ACTIVA',
      },
    });

    await request(app)
      .put('/postulantes/me/cv')
      .set('Cookie', cookie)
      .send(validCv);

    const response = await request(app)
      .post('/postulaciones')
      .set('Cookie', cookie)
      .send({ ofertaId: offer.id });

    expect(response.status).toBe(201);

    await prisma.oferta.delete({ where: { id: offer.id } });
  });

  it('con solo un certificado todavía no se puede postular (RF-17)', async () => {
    const { cookie } = await applicant();
    const member = await createMember();
    createdUserIds.push(member.userId);

    const offer = await prisma.oferta.create({
      data: {
        socioId: member.socioId,
        creadaPor: member.userId,
        titulo: 'Oferta para el test de certificados',
        descripcion: 'Descripción',
        estado: 'ACTIVA',
      },
    });

    await uploadFiles(cookie, [PDF], 'CERTIFICADO');

    const response = await request(app)
      .post('/postulaciones')
      .set('Cookie', cookie)
      .send({ ofertaId: offer.id });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe(
      'Completá tu CV o subí uno en PDF antes de postularte',
    );

    await prisma.oferta.delete({ where: { id: offer.id } });
  });

  it('PATCH /postulantes/me/perfil guarda datos y rubros sin tocar el CV', async () => {
    const { cookie, postulanteId } = await applicant();
    const category = await prisma.categoria.create({
      data: { nombre: `Rubro perfil ${postulanteId}-${Date.now()}` },
    });

    await request(app)
      .put('/postulantes/me/cv')
      .set('Cookie', cookie)
      .send(validCv);

    const response = await request(app)
      .patch('/postulantes/me/perfil')
      .set('Cookie', cookie)
      .send({
        nombre: 'Ana María',
        apellido: 'Pérez',
        telefono: '099000111',
        direccion: 'Otra dirección 123',
        fechaNacimiento: '1998-04-12',
        categoriaIds: [category.id],
      });

    expect(response.status).toBe(200);
    expect(response.body.nombre).toBe('Ana María');
    expect(response.body.categorias).toEqual([
      { categoria: { id: category.id, nombre: category.nombre } },
    ]);
    // El CV sigue igual.
    expect(response.body.estudios).toHaveLength(2);

    const sinTelefono = await request(app)
      .patch('/postulantes/me/perfil')
      .set('Cookie', cookie)
      .send({ nombre: 'Ana', apellido: 'Pérez', telefono: '' });

    expect(sinTelefono.status).toBe(400);

    await prisma.categoria.delete({ where: { id: category.id } });
  });

  it('en Mi perfil elige si las empresas lo encuentran en la bolsa: apagado por defecto', async () => {
    const { cookie } = await applicant();
    const perfil = { nombre: 'Ana', apellido: 'Pérez', telefono: '099000111' };

    function save(extra: Record<string, unknown>) {
      return request(app)
        .patch('/postulantes/me/perfil')
        .set('Cookie', cookie)
        .send({ ...perfil, ...extra });
    }

    const inicial = await request(app)
      .get('/postulantes/me/cv')
      .set('Cookie', cookie);
    expect(inicial.body.visibleParaEmpresas).toBe(false);

    expect((await save({ visibleParaEmpresas: true })).body).toMatchObject({
      visibleParaEmpresas: true,
    });

    // Un formulario que no lo manda no lo apaga.
    expect((await save({})).body.visibleParaEmpresas).toBe(true);

    expect(
      (await save({ visibleParaEmpresas: false })).body.visibleParaEmpresas,
    ).toBe(false);

    const invalido = await save({ visibleParaEmpresas: 'si' });
    expect(invalido.status).toBe(400);
  });

  it('al postularse elige un PDF y la empresa ve solo ese', async () => {
    const { cookie } = await applicant();
    const other = await applicant();
    const member = await createMember();
    createdUserIds.push(member.userId);

    const offer = await prisma.oferta.create({
      data: {
        socioId: member.socioId,
        creadaPor: member.userId,
        titulo: 'Oferta para elegir CV',
        descripcion: 'Descripción',
        estado: 'ACTIVA',
      },
    });

    const [first, second] = (await uploadFiles(cookie, [PDF, PDF])).body;
    const [ajeno] = (await uploadFiles(other.cookie, [PDF])).body;

    const [certificado] = (await uploadFiles(cookie, [PDF], 'CERTIFICADO'))
      .body;

    // Un PDF de otro postulante no se puede mandar.
    const robado = await request(app)
      .post('/postulaciones')
      .set('Cookie', cookie)
      .send({ ofertaId: offer.id, cvId: ajeno.id });

    expect(robado.status).toBe(400);

    // Un certificado tampoco: a una oferta se manda un CV (RF-17).
    const conCertificado = await request(app)
      .post('/postulaciones')
      .set('Cookie', cookie)
      .send({ ofertaId: offer.id, cvId: certificado.id });

    expect(conCertificado.status).toBe(400);
    expect(conCertificado.body.message).toBe('El CV elegido no es válido');

    const applied = await request(app)
      .post('/postulaciones')
      .set('Cookie', cookie)
      .send({ ofertaId: offer.id, cvId: second.id });

    expect(applied.status).toBe(201);

    const received = await request(app)
      .get(`/postulaciones/recibidas/${applied.body.id}`)
      .set('Cookie', member.cookie);

    expect(received.status).toBe(200);
    expect(received.body.cv).toMatchObject({ id: second.id });
    expect(received.body.postulante).not.toHaveProperty('cvs');

    const elegido = await request(app)
      .get(`/postulaciones/recibidas/${applied.body.id}/cv/${second.id}`)
      .set('Cookie', member.cookie);
    const noElegido = await request(app)
      .get(`/postulaciones/recibidas/${applied.body.id}/cv/${first.id}`)
      .set('Cookie', member.cookie);

    expect(elegido.status).toBe(200);
    expect(noElegido.status).toBe(404);

    await prisma.oferta.delete({ where: { id: offer.id } });
  });

  it('la empresa ve los certificados del postulante en cada postulación (RF-17)', async () => {
    const { cookie } = await applicant();
    const other = await applicant();
    const member = await createMember();
    createdUserIds.push(member.userId);

    const offer = await prisma.oferta.create({
      data: {
        socioId: member.socioId,
        creadaPor: member.userId,
        titulo: 'Oferta para ver certificados',
        descripcion: 'Descripción',
        estado: 'ACTIVA',
      },
    });

    const [cv, otroCv] = (await uploadFiles(cookie, [PDF, PDF])).body;
    const [certificado] = (await uploadFiles(cookie, [PDF], 'CERTIFICADO'))
      .body;
    const [certificadoAjeno] = (
      await uploadFiles(other.cookie, [PDF], 'CERTIFICADO')
    ).body;

    const applied = await request(app)
      .post('/postulaciones')
      .set('Cookie', cookie)
      .send({ ofertaId: offer.id, cvId: cv.id });

    expect(applied.status).toBe(201);

    const [received, list] = await Promise.all([
      request(app)
        .get(`/postulaciones/recibidas/${applied.body.id}`)
        .set('Cookie', member.cookie),
      request(app).get('/postulaciones/recibidas').set('Cookie', member.cookie),
    ]);

    expect(received.body.cv).toMatchObject({ id: cv.id });
    expect(received.body.certificados).toEqual([
      expect.objectContaining({ id: certificado.id, tipo: 'CERTIFICADO' }),
    ]);
    expect(received.body.certificados[0]).not.toHaveProperty('archivoUrl');
    expect(received.body.postulante).not.toHaveProperty('cvs');
    expect(
      list.body.find((item: { id: number }) => item.id === applied.body.id)
        .certificados,
    ).toHaveLength(1);

    const file = (cvId: number) =>
      request(app)
        .get(`/postulaciones/recibidas/${applied.body.id}/cv/${cvId}`)
        .set('Cookie', member.cookie);

    // El certificado se abre; otro CV que no eligió y el certificado de
    // otro postulante, no.
    expect((await file(certificado.id)).status).toBe(200);
    expect((await file(otroCv.id)).status).toBe(404);

    // Desde un celular que no muestra PDF, se baja con el nombre que tenía.
    const bajado = await request(app)
      .get(
        `/postulaciones/recibidas/${applied.body.id}/cv/${certificado.id}?descargar=1`,
      )
      .set('Cookie', member.cookie);

    expect(bajado.body.url).toMatch(/&download=cv-1\.pdf$/);
    expect((await file(certificadoAjeno.id)).status).toBe(404);

    // Otra empresa no ve el certificado aunque sepa su número.
    const otraEmpresa = await createMember();
    createdUserIds.push(otraEmpresa.userId);

    const ajena = await request(app)
      .get(`/postulaciones/recibidas/${applied.body.id}/cv/${certificado.id}`)
      .set('Cookie', otraEmpresa.cookie);

    expect(ajena.status).toBe(404);

    await prisma.oferta.delete({ where: { id: offer.id } });
  });
});

describe('nombre con que se baja un PDF del postulante', () => {
  it.each([
    [
      { nombreArchivo: 'Título UTU.pdf', tipo: 'CERTIFICADO' },
      'Título UTU.pdf',
    ],
    [{ nombreArchivo: 'mi cv', tipo: 'CV' }, 'mi cv.pdf'],
    [{ nombreArchivo: null, tipo: 'CV' }, 'cv.pdf'],
    [{ nombreArchivo: '  ', tipo: 'CERTIFICADO' }, 'certificado.pdf'],
  ])('%o → %s', (file, nombre) => {
    expect(cvDownloadName(file)).toBe(nombre);
  });
});
