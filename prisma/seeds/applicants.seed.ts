import argon2 from 'argon2';

import type { PrismaClient } from '../../src/generated/prisma/client';

const perfiles = [
  {
    nombre: 'Juan',
    apellido: 'Pérez',
    nacimiento: '1998-04-12',
    ciudad: 'San José de Mayo',
    institucion: 'INEFOP',
    curso: 'Logística y atención al cliente',
    empresa: 'Supermercado El Centro',
    cargo: 'Auxiliar de depósito',
    tareas: 'Recepción de mercadería, reposición y control de stock.',
    otros: 'Libreta de conducir categoría A. Disponibilidad horaria completa.',
    referencia: 'Laura Martínez',
    rubros: ['Logística', 'Ventas'],
    visible: true,
  },
  {
    nombre: 'Lucía',
    apellido: 'Fernández',
    nacimiento: '2000-08-15',
    ciudad: 'San José de Mayo',
    institucion: 'UTU',
    curso: 'Administración de empresas',
    empresa: 'Estudio Administrativo Central',
    cargo: 'Auxiliar administrativa',
    tareas: 'Gestión documental, atención telefónica y manejo de planillas.',
    otros: 'Buen manejo de Excel y herramientas de oficina.',
    referencia: 'Gabriela Suárez',
    rubros: ['Administración'],
    visible: true,
  },
  {
    nombre: 'Martín',
    apellido: 'Rodríguez',
    nacimiento: '2002-03-20',
    ciudad: 'Libertad',
    institucion: 'UTEC',
    curso: 'Tecnólogo en Informática',
    empresa: 'Soluciones Digitales',
    cargo: 'Desarrollador junior',
    tareas: 'Desarrollo web, mantenimiento de aplicaciones y bases de datos.',
    otros: 'Conocimientos de JavaScript, SQL, Git y desarrollo web.',
    referencia: 'Andrés Morales',
    rubros: ['Tecnología'],
    visible: true,
  },
  {
    nombre: 'Sofía',
    apellido: 'Martínez',
    nacimiento: '1999-11-08',
    ciudad: 'Ciudad del Plata',
    institucion: 'INEFOP',
    curso: 'Ventas y atención comercial',
    empresa: 'Tienda Comercial del Sur',
    cargo: 'Vendedora',
    tareas: 'Atención al público, asesoramiento y gestión de caja.',
    otros: 'Disponibilidad para trabajar fines de semana.',
    referencia: 'Natalia Romero',
    rubros: ['Ventas'],
    visible: true,
  },
  {
    nombre: 'Diego',
    apellido: 'Silva',
    nacimiento: '1995-06-22',
    ciudad: 'Rodríguez',
    institucion: 'INEFOP',
    curso: 'Gestión de depósitos y logística',
    empresa: 'Distribuidora Regional',
    cargo: 'Operario de depósito',
    tareas: 'Preparación de pedidos, inventarios y carga de mercadería.',
    otros: 'Experiencia en depósitos y manejo de autoelevadores.',
    referencia: 'Mauricio López',
    rubros: ['Logística'],
    visible: true,
  },
  {
    nombre: 'Valentina',
    apellido: 'López',
    nacimiento: '2001-09-10',
    ciudad: 'San José de Mayo',
    institucion: 'UTU',
    curso: 'Administración y contabilidad',
    empresa: 'Servicios Contables del Oeste',
    cargo: 'Auxiliar contable',
    tareas: 'Registro de comprobantes, conciliaciones y control de gastos.',
    otros: 'Conocimientos de Excel y sistemas contables.',
    referencia: 'Carolina Viera',
    rubros: ['Administración', 'Contabilidad'],
    visible: true,
  },
  {
    nombre: 'Nicolás',
    apellido: 'Pereira',
    nacimiento: '2000-02-18',
    ciudad: 'Libertad',
    institucion: 'UTU',
    curso: 'Informática y soporte técnico',
    empresa: 'Servicio Técnico Regional',
    cargo: 'Técnico informático',
    tareas: 'Reparación de equipos, instalación de software y soporte.',
    otros: 'Conocimientos de redes, Windows y mantenimiento de PC.',
    referencia: 'Facundo Rodríguez',
    rubros: ['Tecnología'],
    visible: true,
  },
  {
    nombre: 'Camila',
    apellido: 'Torres',
    nacimiento: '2003-07-25',
    ciudad: 'Ecilda Paullier',
    institucion: 'INEFOP',
    curso: 'Atención al cliente',
    empresa: 'Comercio Avenida',
    cargo: 'Asistente comercial',
    tareas: 'Atención presencial, consultas y organización de productos.',
    otros: 'Buena comunicación y disponibilidad inmediata.',
    referencia: 'Mariana Díaz',
    rubros: ['Ventas'],
    visible: true,
  },
  {
    nombre: 'Federico',
    apellido: 'García',
    nacimiento: '1997-01-14',
    ciudad: 'San José de Mayo',
    institucion: 'UTU',
    curso: 'Gestión administrativa',
    empresa: 'Servicios Empresariales',
    cargo: 'Administrativo',
    tareas: 'Archivo de documentos, facturación y coordinación de tareas.',
    otros: 'Experiencia en gestión de documentación comercial.',
    referencia: 'Roberto Fernández',
    rubros: ['Administración'],
    visible: false,
  },
  {
    nombre: 'Agustina',
    apellido: 'Castro',
    nacimiento: '2002-12-05',
    ciudad: 'Ciudad del Plata',
    institucion: 'INEFOP',
    curso: 'Marketing y ventas',
    empresa: 'Comercio Horizonte',
    cargo: 'Asistente de ventas',
    tareas: 'Atención comercial, gestión de consultas y promoción.',
    otros: 'Conocimientos de redes sociales y comercio electrónico.',
    referencia: 'Daniela Gómez',
    rubros: ['Ventas'],
    visible: false,
  },
];

export async function seedApplicants(
  prisma: PrismaClient,
  usuarioPostulanteId: number,
) {
  const demoPassword = process.env.DEMO_PASSWORD;

  if (!demoPassword) {
    throw new Error('Falta configurar DEMO_PASSWORD.');
  }

  const password = await argon2.hash(demoPassword);

  const postulantes = [];

  const categorias = await prisma.categoria.findMany({
    select: {
      id: true,
      nombre: true,
    },
  });

  const categoriaPorNombre = new Map(
    categorias.map((categoria) => [categoria.nombre, categoria.id]),
  );

  // Comprobar que existan todos los rubros antes de crear perfiles.
  for (const perfil of perfiles) {
    for (const nombre of perfil.rubros) {
      if (!categoriaPorNombre.has(nombre)) {
        throw new Error(`No existe la categoría ${nombre}.`);
      }
    }
  }

  for (const [index, perfil] of perfiles.entries()) {
    let usuarioId = usuarioPostulanteId;

    if (index !== 0) {
      const email =
        `postulante${String(index + 1).padStart(2, '0')}` + '@demo.ccisj.test';

      const usuario = await prisma.usuario.upsert({
        where: { email },
        update: {
          password,
          tipo: 'POSTULANTE',
          activo: true,
        },
        create: {
          email,
          password,
          tipo: 'POSTULANTE',
          activo: true,
        },
      });

      usuarioId = usuario.id;
    }

    const datos = {
      nombre: perfil.nombre,
      apellido: perfil.apellido,
      telefono: index === 0 ? '098123456' : `099${String(100000 + index)}`,
      direccion: perfil.ciudad,
      fechaNacimiento: new Date(perfil.nacimiento),
      otros: perfil.otros,
      visibleParaEmpresas: perfil.visible,
    };

    const postulante = await prisma.$transaction(async (tx) => {
      const candidato = await tx.postulante.upsert({
        where: { usuarioId },
        update: datos,
        create: {
          usuarioId,
          ...datos,
        },
      });

      // Eliminar los datos anteriores para evitar duplicados.
      await tx.postulanteCategoria.deleteMany({
        where: { postulanteId: candidato.id },
      });

      await tx.estudio.deleteMany({
        where: { postulanteId: candidato.id },
      });

      await tx.experienciaLaboral.deleteMany({
        where: { postulanteId: candidato.id },
      });

      await tx.referencia.deleteMany({
        where: { postulanteId: candidato.id },
      });

      // Rubros de interés.
      await tx.postulanteCategoria.createMany({
        data: perfil.rubros.map((nombre) => {
          const categoriaId = categoriaPorNombre.get(nombre);

          if (categoriaId === undefined) {
            throw new Error(`No existe la categoría ${nombre}.`);
          }

          return {
            postulanteId: candidato.id,
            categoriaId,
          };
        }),
      });

      const anioNacimiento = new Date(perfil.nacimiento).getUTCFullYear();

      const anioEgreso = anioNacimiento + 18;
      const anioCurso = anioEgreso + 1;
      const anioTrabajo = anioCurso + 1;

      // Estudios.
      await tx.estudio.createMany({
        data: [
          {
            postulanteId: candidato.id,
            tipo: 'CURRICULAR',
            institucion: `Liceo de ${perfil.ciudad}`,
            titulo: 'Bachillerato completo',
            fechaInicio: new Date(`${anioEgreso - 3}-03-01`),
            fechaFin: new Date(`${anioEgreso}-12-01`),
            orden: 0,
          },
          {
            postulanteId: candidato.id,
            tipo:
              perfil.institucion === 'INEFOP' ? 'NO_CURRICULAR' : 'CURRICULAR',
            institucion: perfil.institucion,
            titulo: perfil.curso,
            fechaInicio: new Date(`${anioCurso}-03-01`),
            fechaFin: new Date(`${anioCurso}-12-01`),
            orden: 1,
          },
        ],
      });

      // Experiencia laboral.
      await tx.experienciaLaboral.create({
        data: {
          postulanteId: candidato.id,
          empresa: perfil.empresa,
          cargo: perfil.cargo,
          fechaInicio: new Date(`${anioTrabajo}-02-01`),
          fechaFin: new Date(`${anioTrabajo + 1}-11-01`),
          tareas: perfil.tareas,
          orden: 0,
        },
      });

      // Referencias laborales y personales.
      await tx.referencia.createMany({
        data: [
          {
            postulanteId: candidato.id,
            tipo: 'LABORAL',
            nombre: perfil.referencia,
            relacion: `Supervisor/a - ${perfil.empresa}`,
            telefono: `090${String(100000 + index)}`,
            orden: 0,
          },
          {
            postulanteId: candidato.id,
            tipo: 'PERSONAL',
            nombre: 'Alejandro Ramos',
            relacion: 'Conocido personal',
            telefono: `090${String(200000 + index)}`,
            orden: 1,
          },
        ],
      });

      return candidato;
    });

    postulantes.push(postulante);
  }

  console.log(
    `Seed de postulantes: ${postulantes.length} perfiles preparados.`,
  );

  console.log(
    `Rubros de interés: ${perfiles.reduce(
      (total, perfil) => total + perfil.rubros.length,
      0,
    )} asociaciones.`,
  );

  console.log(`Referencias con teléfono: ${postulantes.length * 2}.`);

  return {
    postulante: postulantes[0],
    postulantes,
  };
}
