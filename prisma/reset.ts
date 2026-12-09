import { PrismaPg } from '@prisma/adapter-pg';
import 'dotenv/config';

import { getSupabase } from '../src/config/supabase';
import { PrismaClient } from '../src/generated/prisma/client';
import { getDatabaseTarget, validateStorageTarget } from './utils/demo-target';

const ejecutar = process.argv.includes('--execute');
const soloBaseDatos = process.argv.includes('--db-only');

if (
  soloBaseDatos &&
  process.env.DB_URL !==
    'postgresql://ccisj:ccisj_test@localhost:5435/ccisj_seed_test'
) {
  throw new Error('--db-only está reservado para la base local de pruebas.');
}

if (process.env.NODE_ENV === 'production') {
  throw new Error('Reset bloqueado en entorno de producción.');
}

const { url: dbUrl, target: dbTarget } = getDatabaseTarget();

if (ejecutar) {
  if (process.env.ALLOW_DEMO_RESET !== 'true') {
    throw new Error('Se requiere ALLOW_DEMO_RESET=true.');
  }

  if (process.env.RESET_DB_TARGET !== dbTarget) {
    throw new Error('RESET_DB_TARGET no coincide con la base de datos.');
  }

  if (!soloBaseDatos) {
    validateStorageTarget(process.env.RESET_STORAGE_TARGET);
  }

  if (process.env.RESET_CONFIRMATION !== 'BORRAR_DATOS_DEMO_CCISJ') {
    throw new Error('Falta la confirmación explícita del reset.');
  }
}

const adapter = new PrismaPg({
  connectionString: process.env.DB_URL,
});

const prisma = new PrismaClient({ adapter });

const tablas = [
  'envio_email',
  'notificacion_usuario',
  'notificacion',
  'historial_postulacion',
  'postulacion',
  'oferta_categoria',
  'oferta',
  'postulante_categoria',
  'cv',
  'estudio',
  'experiencia_laboral',
  'referencia',
  'postulante',
  'categoria',
  'archivo_gestion',
  'gestion',
  'movimiento_caja',
  'pago_cuota_detalle',
  'pago_cuota',
  'cuota',
  'ajuste_cuota_socio',
  'configuracion_cuota',
  'categoria_caja',
  'Socio',
  'usuario',
] as const;

const bucketComprobantes =
  process.env.SUPABASE_STORAGE_BUCKET || 'comprobantes';

const bucketCv = process.env.SUPABASE_CV_BUCKET || bucketComprobantes;

const bucketGestoria =
  process.env.SUPABASE_GESTORIA_BUCKET || bucketComprobantes;

const carpetas = [
  {
    bucket: bucketCv,
    prefijo: 'cvs',
  },
  {
    bucket: bucketGestoria,
    prefijo: 'gestoria',
  },
  {
    bucket: bucketComprobantes,
    prefijo: 'movimientos',
  },
  {
    bucket: bucketComprobantes,
    prefijo: 'pagos-cuota',
  },
];

async function listarArchivos(
  bucket: string,
  prefijo: string,
): Promise<string[]> {
  const storage = getSupabase().storage.from(bucket);

  const archivos: string[] = [];
  const limite = 100;

  let offset = 0;

  while (true) {
    const { data, error } = await storage.list(prefijo, {
      limit: limite,
      offset,
      sortBy: {
        column: 'name',
        order: 'asc',
      },
    });

    if (error) {
      throw new Error(`Error listando ${bucket}/${prefijo}: ${error.message}`);
    }

    if (!data || data.length === 0) {
      break;
    }

    for (const elemento of data) {
      const ruta = `${prefijo}/${elemento.name}`;

      if (elemento.id === null) {
        const hijos = await listarArchivos(bucket, ruta);

        archivos.push(...hijos);
      } else {
        archivos.push(ruta);
      }
    }

    if (data.length < limite) {
      break;
    }

    offset += limite;
  }

  return archivos;
}

async function inventarioStorage() {
  const inventario = new Map<string, Set<string>>();

  for (const carpeta of carpetas) {
    const archivos = await listarArchivos(carpeta.bucket, carpeta.prefijo);

    const rutas = inventario.get(carpeta.bucket) ?? new Set<string>();

    for (const archivo of archivos) {
      rutas.add(archivo);
    }

    inventario.set(carpeta.bucket, rutas);

    console.log(
      `${carpeta.bucket}/${carpeta.prefijo}: ` + `${archivos.length} archivos`,
    );
  }

  return inventario;
}

async function limpiarStorage(inventario: Map<string, Set<string>>) {
  const TAMANIO_LOTE = 100;

  for (const [bucket, rutas] of inventario) {
    const archivos = [...rutas];

    for (let i = 0; i < archivos.length; i += TAMANIO_LOTE) {
      const lote = archivos.slice(i, i + TAMANIO_LOTE);

      const { error } = await getSupabase().storage.from(bucket).remove(lote);

      if (error) {
        throw new Error(
          `Error eliminando archivos de ${bucket}: ` + error.message,
        );
      }
    }

    console.log(`${bucket}: ${archivos.length} archivos procesados.`);
  }
}

async function inventarioBaseDatos() {
  let total = 0;

  for (const tabla of tablas) {
    const resultado = await prisma.$queryRawUnsafe<Array<{ cantidad: bigint }>>(
      `SELECT COUNT(*) AS cantidad FROM public."${tabla}"`,
    );

    const cantidad = Number(resultado[0].cantidad);

    total += cantidad;

    console.log(`${tabla}: ${cantidad} registros`);
  }

  return total;
}

async function limpiarBaseDatos() {
  const nombres = tablas.map((tabla) => `public."${tabla}"`).join(', ');

  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${nombres} RESTART IDENTITY`);

  console.log('Base de datos limpiada correctamente.');
}

async function main() {
  console.log('\n=== RESET CCISJ ===');

  console.log(`Modo: ${ejecutar ? 'ELIMINACIÓN' : 'SIMULACIÓN'}`);

  console.log(`Base de datos: ${dbTarget}`);

  console.log(`Usuario de BD: ${decodeURIComponent(dbUrl.username)}`);

  console.log(`Storage: ${process.env.SUPABASE_URL}`);

  console.log('\n--- Inventario PostgreSQL ---');

  const totalRegistros = await inventarioBaseDatos();

  console.log('\n--- Inventario Storage ---');

  const archivos = soloBaseDatos
    ? new Map<string, Set<string>>()
    : await inventarioStorage();

  const totalArchivos = [...archivos.values()].reduce(
    (total, rutas) => total + rutas.size,
    0,
  );

  console.log('\n--- Resumen ---');
  console.log(`Registros: ${totalRegistros}`);
  console.log(`Archivos: ${totalArchivos}`);

  if (!ejecutar) {
    console.log('\nSimulación finalizada. No se eliminó ningún dato.');

    return;
  }

  console.log('\n--- Limpiando PostgreSQL ---');

  await limpiarBaseDatos();

  console.log('\n--- Limpiando Storage ---');

  if (!soloBaseDatos) {
    await limpiarStorage(archivos);
  }

  console.log('\n--- Verificación final ---');

  const registrosRestantes = await inventarioBaseDatos();

  const archivosRestantes = soloBaseDatos
    ? new Map<string, Set<string>>()
    : await inventarioStorage();

  const cantidadArchivosRestantes = [...archivosRestantes.values()].reduce(
    (total, rutas) => total + rutas.size,
    0,
  );

  if (registrosRestantes !== 0 || cantidadArchivosRestantes !== 0) {
    throw new Error('El reset no quedó completamente limpio.');
  }

  console.log('\nReset finalizado correctamente.');
  console.log('Ya se puede ejecutar el seed.');
}

async function run() {
  try {
    await main();
  } catch (error) {
    console.error('Error durante el reset:', error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void run();
