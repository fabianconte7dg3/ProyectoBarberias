import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { JwtService } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { DRIZZLE_POOL_DB } from './../src/database/tenant/database.constants';
import { runInTenantScope } from './../src/database/tenant/tenant.utils';
import * as schema from './../src/database/schema';
import type { Rol } from './../src/common/decorators/roles.decorator';
import { usuarioConRol } from './helpers/usuario-con-rol';

describe('Historia clínica veterinaria (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let db: NodePgDatabase<typeof schema>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
    jwtService = moduleFixture.get(JwtService);
    db = moduleFixture.get(DRIZZLE_POOL_DB);
  });

  afterAll(async () => {
    await app.close();
  });

  it('aplica rol, impersonación y validación por HTTP y deja la receta fuera del carnet', async () => {
    const http = () => request(app.getHttpServer());
    const slug = `e2e-clinica-${Date.now()}`;
    const alta = await http()
      .post('/auth/barberias')
      .send({
        nombreComercial: 'E2E Vet',
        slug,
        adminNombreCompleto: 'Dueña E2E',
        adminEmail: `${slug}@test.local`,
        adminPassword: 'secreto-e2e',
      })
      .expect(201);
    const tenantId = alta.body.tenantId as string;

    const pacienteId = await runInTenantScope(db, tenantId, async (tx) => {
      await tx
        .update(schema.barberias)
        .set({ industria: 'veterinaria' })
        .where(eq(schema.barberias.id, tenantId));
      const [cliente] = await tx
        .insert(schema.clientes)
        .values({ tenantId, telefonoWhatsapp: '+50761234567' })
        .returning();
      const [paciente] = await tx
        .insert(schema.pacientes)
        .values({ tenantId, clienteId: cliente.id, nombre: 'Luna' })
        .returning();
      return paciente.id;
    });

    const token = async (rol: Rol, extra: object = {}) => {
      const sub = await usuarioConRol(db, tenantId, rol);
      return `Bearer ${jwtService.sign({ sub, tenantId, rol, ...extra })}`;
    };
    const empleado = await token('empleado');
    const recepcion = await token('recepcion');
    const soporte = await token('admin', {
      imp: true,
      impBy: 'x',
      impByEmail: 'soporte@test.local',
    });

    const receta = {
      pacienteId,
      medicamentos: [
        {
          nombre: 'Secreto-mg',
          dosis: '1',
          frecuencia: 'diaria',
          duracion: '3 días',
        },
      ],
    };

    const creada = await http()
      .post('/recetas')
      .set('Authorization', empleado)
      .send(receta)
      .expect(201);
    await http()
      .post('/notas-clinicas')
      .set('Authorization', empleado)
      .send({ pacienteId, motivo: 'Control' })
      .expect(201);

    for (const prohibido of [recepcion, soporte]) {
      for (const ruta of [
        `/recetas/${creada.body.id}`,
        `/recetas/paciente/${pacienteId}`,
        `/notas-clinicas/paciente/${pacienteId}`,
        '/notas-clinicas/mias',
      ]) {
        await http().get(ruta).set('Authorization', prohibido).expect(403);
      }
      await http()
        .post('/recetas')
        .set('Authorization', prohibido)
        .send(receta)
        .expect(403);
      await http()
        .post('/notas-clinicas')
        .set('Authorization', prohibido)
        .send({ pacienteId, motivo: 'x' })
        .expect(403);
      await http()
        .patch(`/recetas/${creada.body.id}/anular`)
        .set('Authorization', prohibido)
        .expect(403);
    }

    await http()
      .post('/recetas')
      .set('Authorization', empleado)
      .send({ pacienteId, medicamentos: [{ nombre: 'sin dosis' }] })
      .expect(400);
    await http().get(`/recetas/${creada.body.id}`).expect(401);

    const enlace = await http()
      .post(`/pacientes/${pacienteId}/carnet-enlace`)
      .set('Authorization', empleado)
      .send({})
      .expect(201);
    const carnet = await http()
      .get(`/carnet/publico/${slug}/${enlace.body.token}`)
      .expect(200);
    expect(JSON.stringify(carnet.body)).not.toMatch(
      /Secreto-mg|Control|receta/,
    );

    // Idoneidad: solo el admin la edita
    const empleadoId = await usuarioConRol(db, tenantId, 'empleado');
    const ruta = `/usuarios/${empleadoId}/registro-profesional`;
    await http()
      .patch(ruta)
      .set('Authorization', empleado)
      .send({ registroProfesional: 'MV-9' })
      .expect(403);
    await http()
      .patch(ruta)
      .set('Authorization', await token('admin'))
      .send({ registroProfesional: ' MV-9 ' })
      .expect(200, { id: empleadoId, registroProfesional: 'MV-9' });

    // Dirección del negocio: la edita el admin, la lee la receta y no sale en rutas públicas
    const admin = await token('admin');
    const identidad = '/usuarios/configuracion/identidad';
    await http()
      .patch(identidad)
      .set('Authorization', empleado)
      .send({ direccion: 'Calle 5, local 2' })
      .expect(403);
    await http()
      .patch(identidad)
      .set('Authorization', admin)
      .send({ direccion: 'a'.repeat(201) })
      .expect(400);
    await http()
      .patch(identidad)
      .set('Authorization', admin)
      .send({ direccion: '  Calle 5, local 2 ' })
      .expect(200);
    const leida = await http()
      .get(identidad)
      .set('Authorization', admin)
      .expect(200);
    expect(leida.body.direccion).toBe('Calle 5, local 2');
    const conDireccion = await http()
      .get(`/recetas/${creada.body.id}`)
      .set('Authorization', empleado)
      .expect(200);
    expect(conDireccion.body.negocio.direccion).toBe('Calle 5, local 2');
    const publico = await http().get(`/tenants/publico/${slug}`).expect(200);
    const carnetDespues = await http()
      .get(`/carnet/publico/${slug}/${enlace.body.token}`)
      .expect(200);
    expect(JSON.stringify([publico.body, carnetDespues.body])).not.toContain(
      'Calle 5',
    );
    await http()
      .patch(identidad)
      .set('Authorization', admin)
      .send({ direccion: '' })
      .expect(200);
    const borrada = await http()
      .get(`/recetas/${creada.body.id}`)
      .set('Authorization', empleado)
      .expect(200);
    expect(borrada.body.negocio.direccion).toBeNull();
  });
});
