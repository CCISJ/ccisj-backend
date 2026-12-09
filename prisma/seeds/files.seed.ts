import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { getSupabase } from '../../src/config/supabase';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { getDatabaseTarget, validateStorageTarget } from '../utils/demo-target';

const ASSETS_DIR = resolve(process.cwd(), 'prisma/seeds/assets');

const PDF_TYPE = 'application/pdf';

const ARCHIVOS_CV = [
  {
    nombre: 'Juan',
    apellido: 'Pérez',
    archivo: 'CV_Juan_Perez.pdf',
    tipo: 'CV',
    descripcion: 'Currículum vitae actualizado',
  },
  {
    nombre: 'Juan',
    apellido: 'Pérez',
    archivo: 'Certificado_Juan_Perez.pdf',
    tipo: 'CERTIFICADO',
    descripcion: 'Certificado de capacitación en logística',
  },
  {
    nombre: 'Lucía',
    apellido: 'Fernández',
    archivo: 'CV_Lucia_Fernandez.pdf',
    tipo: 'CV',
    descripcion: 'Currículum vitae actualizado',
  },
  {
    nombre: 'Martín',
    apellido: 'Rodríguez',
    archivo: 'CV_Martin_Rodriguez.pdf',
    tipo: 'CV',
    descripcion: 'Currículum vitae actualizado',
  },
] as const;

const ARCHIVOS_GESTORIA = [
  {
    titulo: 'Resumen de reunión de directiva de noviembre',
    archivo: 'Acta_Reunion.pdf',
  },
  {
    titulo: 'Planificación de campaña comercial de fin de año',
    archivo: 'Informe_Actividades.pdf',
  },
] as const;

async function leerPdf(nombre: string) {
  const buffer = await readFile(resolve(ASSETS_DIR, nombre));

  if (buffer.subarray(0, 5).toString() !== '%PDF-') {
    throw new Error(`El archivo ${nombre} no es un PDF válido`);
  }

  return buffer;
}

async function subirPdf(bucket: string, ruta: string, buffer: Buffer) {
  const { error } = await getSupabase()
    .storage.from(bucket)
    .upload(ruta, new Uint8Array(buffer), {
      contentType: PDF_TYPE,
      upsert: true,
    });

  if (error) {
    throw new Error(`Error al subir ${ruta}: ${error.message}`);
  }
}

export async function seedFiles(prisma: PrismaClient) {
  if (process.env.DEMO_SEED_STORAGE !== 'true') {
    console.log('Carga de archivos demo omitida.');
    return;
  }

  if (
    process.env.NODE_ENV === 'production' ||
    process.env.ALLOW_DEMO_SEED !== 'true'
  ) {
    throw new Error('Carga de archivos demo no autorizada');
  }

  const { target } = getDatabaseTarget();

  if (process.env.DEMO_DB_TARGET !== target) {
    throw new Error('El destino de PostgreSQL no fue confirmado.');
  }

  validateStorageTarget(process.env.DEMO_STORAGE_TARGET);

  const bucketCv =
    process.env.SUPABASE_CV_BUCKET ||
    process.env.SUPABASE_STORAGE_BUCKET ||
    'comprobantes';

  const bucketGestoria =
    process.env.SUPABASE_GESTORIA_BUCKET ||
    process.env.SUPABASE_STORAGE_BUCKET ||
    'comprobantes';

  // Validar todos los PDF antes de comenzar las subidas.
  const archivos = new Map<string, Buffer>();

  for (const item of [...ARCHIVOS_CV, ...ARCHIVOS_GESTORIA]) {
    archivos.set(item.archivo, await leerPdf(item.archivo));
  }

  let cantidadCv = 0;
  let cantidadGestoria = 0;
  let cantidadPostulaciones = 0;

  // CV y certificados.
  for (const item of ARCHIVOS_CV) {
    const postulantes = await prisma.postulante.findMany({
      where: {
        nombre: item.nombre,
        apellido: item.apellido,
      },
      select: { id: true },
    });

    if (postulantes.length !== 1) {
      throw new Error(
        `No se pudo identificar de forma única a ${item.nombre} ${item.apellido}`,
      );
    }

    const postulante = postulantes[0];

    const ruta = `cvs/postulante-${postulante.id}/demo-${item.archivo}`;

    const buffer = archivos.get(item.archivo)!;

    await subirPdf(bucketCv, ruta, buffer);

    const cv = await prisma.$transaction(async (tx) => {
      const existente = await tx.cv.findFirst({
        where: {
          postulanteId: postulante.id,
          archivoUrl: ruta,
          tipo: item.tipo,
        },
      });

      const data = {
        nombreArchivo: item.archivo,
        archivoUrl: ruta,
        descripcion: item.descripcion,
        tipo: item.tipo,
      };

      if (existente) {
        return tx.cv.update({
          where: { id: existente.id },
          data,
        });
      }

      return tx.cv.create({
        data: {
          ...data,
          postulanteId: postulante.id,
        },
      });
    });

    cantidadCv++;

    // Asociar únicamente CV, nunca certificados.
    // No reemplazar un CV que ya fue seleccionado.
    if (item.tipo === 'CV') {
      const resultado = await prisma.postulacion.updateMany({
        where: {
          postulanteId: postulante.id,
          cvId: null,
        },
        data: {
          cvId: cv.id,
        },
      });

      cantidadPostulaciones += resultado.count;
    }
  }

  // Documentos de gestoría.
  for (const item of ARCHIVOS_GESTORIA) {
    const gestiones = await prisma.gestion.findMany({
      where: { titulo: item.titulo },
      select: { id: true },
    });

    if (gestiones.length !== 1) {
      throw new Error(
        `No se pudo identificar de forma única la gestión: ${item.titulo}`,
      );
    }

    const gestion = gestiones[0];

    const ruta = `gestoria/gestion-${gestion.id}/demo-${item.archivo}`;

    const buffer = archivos.get(item.archivo)!;

    await subirPdf(bucketGestoria, ruta, buffer);

    await prisma.$transaction(async (tx) => {
      const existente = await tx.archivoGestion.findFirst({
        where: {
          gestionId: gestion.id,
          ruta,
        },
      });

      const data = {
        nombre: item.archivo,
        ruta,
        tipo: PDF_TYPE,
        tamano: buffer.length,
      };

      if (existente) {
        await tx.archivoGestion.update({
          where: { id: existente.id },
          data,
        });
      } else {
        await tx.archivoGestion.create({
          data: {
            ...data,
            gestionId: gestion.id,
          },
        });
      }
    });

    cantidadGestoria++;
  }

  console.log('Archivos de demostración preparados:');
  console.log(`  CV y certificados: ${cantidadCv}`);
  console.log(`  Archivos de gestoría: ${cantidadGestoria}`);
  console.log(`  Postulaciones vinculadas: ${cantidadPostulaciones}`);
}
