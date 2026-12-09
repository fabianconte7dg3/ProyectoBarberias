import { ConfigService } from '@nestjs/config';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { eq } from 'drizzle-orm';
import * as schema from '../../src/database/schema';
import { AuditService } from '../../src/audit/audit.service';
import { AuthService } from '../../src/auth/auth.service';
import { CitasService } from '../../src/citas/citas.service';
import { HorariosService } from '../../src/horarios/horarios.service';
import { UsuariosService } from '../../src/usuarios/usuarios.service';
import {
  formatFechaPanama,
  inicioDiaPanama,
} from '../../src/common/utils/panama-time.util';
import { obtenerDiaSemanaPanama } from '../../src/horarios/horario-efectivo.util';
import {
  appDb,
  closeTestDb,
  crearClienteFixture,
  crearEmpleadoFixture,
  crearServicioFixture,
  crearTenantFixture,
  runInTenantScope,
} from './setup/test-db';

describe('Interruptor recibeReservas (integración Postgres + RLS)', () => {
  const queueStub = { add: jest.fn().mockResolvedValue(undefined) };
  const eventEmitterStub = { emit: jest.fn() };
  const combosServiceStub = { findOne: jest.fn() };

  const auditService = new AuditService(appDb);
  const usuariosService = new UsuariosService(appDb, auditService);
  const authService = new AuthService(
    appDb,
    { sign: () => 'jwt' } as any,
    new ConfigService(),
  );
  const horariosService = new HorariosService(appDb, eventEmitterStub as any);
  const citasService = new CitasService(
    appDb,
    queueStub as any,
    combosServiceStub as any,
    eventEmitterStub as any,
  );

  let tenant: typeof schema.barberias.$inferSelect;
  let otroTenant: typeof schema.barberias.$inferSelect;
  let admin: typeof schema.usuarios.$inferSelect;
  let empA: typeof schema.usuarios.$inferSelect;
  let empB: typeof schema.usuarios.$inferSelect;
  let recepcion: typeof schema.usuarios.$inferSelect;
  let servicio: typeof schema.servicios.$inferSelect;
  let cliente: typeof schema.clientes.$inferSelect;

  const fechaFutura = formatFechaPanama(
    new Date(Date.now() + 28 * 24 * 60 * 60 * 1000),
  );
  const diaSemana = obtenerDiaSemanaPanama(fechaFutura);
  const baseDiaMs = inicioDiaPanama(fechaFutura).getTime();
  const aLas = (h: number, m = 0) =>
    new Date(baseDiaMs + (h * 60 + m) * 60_000).toISOString();

  beforeAll(async () => {
    tenant = await crearTenantFixture({ nombreComercial: 'Equipo Toggle' });
    otroTenant = await crearTenantFixture({ nombreComercial: 'Otro Negocio' });

    admin = await crearEmpleadoFixture(tenant.id, {
      rol: 'admin',
      nombreCompleto: 'Admin Atiende',
      email: `admin-${crypto.randomUUID()}@test.local`,
    });
    empA = await crearEmpleadoFixture(tenant.id, {
      rol: 'empleado',
      nombreCompleto: 'Empleado A',
    });
    empB = await crearEmpleadoFixture(tenant.id, {
      rol: 'empleado',
      nombreCompleto: 'Empleado B',
    });
    recepcion = await crearEmpleadoFixture(tenant.id, {
      rol: 'recepcion',
      nombreCompleto: 'Recepcionista',
    });

    servicio = await crearServicioFixture(tenant.id, { duracionMinutos: 30 });
    cliente = await crearClienteFixture(tenant.id);

    await runInTenantScope(appDb, tenant.id, () =>
      horariosService.setHorarioLocal({
        dias: [
          {
            diaSemana,
            horaInicio: '08:00',
            horaFin: '19:00',
          },
        ],
      }),
    );
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('usuarios.recibe_reservas inicia en true, se actualiza para empleado/admin, rechaza recepcion y respeta RLS + auditoría', async () => {
    expect(empA.recibeReservas).toBe(true);
    expect(admin.recibeReservas).toBe(true);

    // No permite modificar usuario de otro tenant (RLS)
    await expect(
      runInTenantScope(appDb, otroTenant.id, () =>
        usuariosService.updateDisponibilidad(empA.id, false, 'otro-admin'),
      ),
    ).rejects.toThrow(NotFoundException);

    // Rechaza rol recepcion
    await expect(
      runInTenantScope(appDb, tenant.id, () =>
        usuariosService.updateDisponibilidad(recepcion.id, false, admin.id),
      ),
    ).rejects.toThrow(BadRequestException);

    // Apaga admin y empA
    const resEmp = await runInTenantScope(appDb, tenant.id, () =>
      usuariosService.updateDisponibilidad(
        empA.id,
        false,
        admin.id,
        '10.0.0.1',
        'jest-int',
      ),
    );
    expect(resEmp).toEqual({
      success: true,
      id: empA.id,
      recibeReservas: false,
    });

    const resAdmin = await runInTenantScope(appDb, tenant.id, () =>
      usuariosService.updateDisponibilidad(
        admin.id,
        false,
        admin.id,
        '10.0.0.1',
        'jest-int',
      ),
    );
    expect(resAdmin.recibeReservas).toBe(false);

    const logs = await runInTenantScope(appDb, tenant.id, (tx) =>
      tx
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.registroId, empA.id)),
    );
    expect(
      logs.some(
        (l) =>
          l.accion === 'cambio_disponibilidad' &&
          (l.payloadAntes as { recibeReservas?: boolean })?.recibeReservas ===
            true &&
          (l.payloadDespues as { recibeReservas?: boolean })?.recibeReservas ===
            false,
      ),
    ).toBe(true);

    // GET /auth/staff/:slug expone recibeReservas sin filtrar al usuario apagado (login por PIN intacto)
    const staffLogin = await authService.getStaffForLogin(tenant.slug);
    const empAEntry = staffLogin.find((s) => s.id === empA.id);
    const adminEntry = staffLogin.find((s) => s.id === admin.id);
    const empBEntry = staffLogin.find((s) => s.id === empB.id);
    expect(empAEntry?.recibeReservas).toBe(false);
    expect(adminEntry?.recibeReservas).toBe(false);
    expect(empBEntry?.recibeReservas).toBe(true);
  });

  it('disponibilidad, reservas públicas, bloquearTurno, cualquiera disponible, panel interno e idempotencia', async () => {
    // Asegurar empA=false, empB=true
    await runInTenantScope(appDb, tenant.id, () =>
      usuariosService.updateDisponibilidad(empA.id, false, admin.id),
    );
    await runInTenantScope(appDb, tenant.id, () =>
      usuariosService.updateDisponibilidad(empB.id, true, admin.id),
    );

    // 1. getDisponibilidad no ofrece turnos para empA pero sí para empB
    const dispA = await horariosService.getDisponibilidad(empA.id, fechaFutura);
    expect(dispA).toEqual({
      disponible: false,
      jornada: null,
      ocupados: [],
      almuerzo: null,
    });
    const dispB = await horariosService.getDisponibilidad(empB.id, fechaFutura);
    expect(dispB.disponible).toBe(true);

    // 2. Reserva pública explícita a empA se rechaza con ConflictException
    await expect(
      runInTenantScope(appDb, tenant.id, () =>
        citasService.crearCita(
          {
            clienteId: cliente.id,
            empleadoId: empA.id,
            servicioId: servicio.id,
            inicioEstimado: aLas(9, 0),
            origen: 'web_publica',
          },
          `idem-pub-off-${crypto.randomUUID()}`,
          true,
        ),
      ),
    ).rejects.toThrow(ConflictException);

    // 3. Reserva grupal pública con empA falla con ConflictException y revierte grupo completo
    await expect(
      runInTenantScope(appDb, tenant.id, () =>
        citasService.crearCitasGrupales(
          {
            citas: [
              {
                clienteId: cliente.id,
                empleadoId: empB.id,
                servicioId: servicio.id,
                inicioEstimado: aLas(9, 0),
                origen: 'web_publica',
              },
              {
                clienteId: cliente.id,
                empleadoId: empA.id,
                servicioId: servicio.id,
                inicioEstimado: aLas(9, 0),
                origen: 'web_publica',
              },
            ],
          },
          `idem-grp-off-${crypto.randomUUID()}`,
          true,
        ),
      ),
    ).rejects.toThrow(ConflictException);

    const citasEmpBPostRollback = await runInTenantScope(
      appDb,
      tenant.id,
      (tx) =>
        tx
          .select()
          .from(schema.citas)
          .where(eq(schema.citas.empleadoId, empB.id)),
    );
    expect(citasEmpBPostRollback).toHaveLength(0);

    // 4. bloquearTurno para empA rechaza con ConflictException
    await expect(
      citasService.bloquearTurno(
        {
          empleadoId: empA.id,
          inicio: aLas(9, 0),
          fin: aLas(9, 30),
        },
        tenant.slug,
      ),
    ).rejects.toThrow(ConflictException);

    // 5. "Cualquiera disponible" (público e interno) nunca elige a empA aunque esté libre
    const citaCualquieraPub = await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCita(
        {
          clienteId: cliente.id,
          servicioId: servicio.id,
          inicioEstimado: aLas(10, 0),
          origen: 'web_publica',
        },
        `idem-any-pub-${crypto.randomUUID()}`,
        true,
      ),
    );
    expect(citaCualquieraPub.cita.empleadoId).toBe(empB.id);

    // Confirmar la cita previa para liberar regla anti-abuso pública si aplica después
    await runInTenantScope(appDb, tenant.id, (tx) =>
      tx
        .update(schema.citas)
        .set({ confirmada: true })
        .where(eq(schema.citas.id, citaCualquieraPub.cita.id)),
    );

    // En horario 10:00, empB está ocupado -> interno "Cualquiera" NO debe asignar a empA (recibeReservas=false)
    await expect(
      runInTenantScope(appDb, tenant.id, () =>
        citasService.crearCita(
          {
            clienteId: cliente.id,
            servicioId: servicio.id,
            inicioEstimado: aLas(10, 0),
            origen: 'manual_admin',
          },
          `idem-any-int-occupied-${crypto.randomUUID()}`,
          false,
        ),
      ),
    ).rejects.toThrow(ConflictException);

    // 6. Personal desde el panel SÍ puede asignar explícitamente a empA
    const citaManualA = await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCita(
        {
          clienteId: cliente.id,
          empleadoId: empA.id,
          servicioId: servicio.id,
          inicioEstimado: aLas(11, 0),
          origen: 'manual_admin',
        },
        `idem-manual-a-${crypto.randomUUID()}`,
        false,
      ),
    );
    expect(citaManualA.cita.empleadoId).toBe(empA.id);

    // 7. Reintento idempotente con la misma clave sigue devolviendo la cita creada aunque luego se apague recibeReservas
    const cliente2 = await crearClienteFixture(tenant.id);
    const keyRetry = `idem-retry-${crypto.randomUUID()}`;
    const creadaCuandoOn = await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCita(
        {
          clienteId: cliente2.id,
          empleadoId: empB.id,
          servicioId: servicio.id,
          inicioEstimado: aLas(12, 0),
          origen: 'web_publica',
        },
        keyRetry,
        true,
      ),
    );
    expect(creadaCuandoOn.isExisting).toBe(false);

    // Marcar confirmada=true para que el reintento llegue hasta resolverEmpleadoId (recibeReservas=false)
    await runInTenantScope(appDb, tenant.id, (tx) =>
      tx
        .update(schema.citas)
        .set({ confirmada: true })
        .where(eq(schema.citas.id, creadaCuandoOn.cita.id)),
    );

    await runInTenantScope(appDb, tenant.id, () =>
      usuariosService.updateDisponibilidad(empB.id, false, admin.id),
    );

    const reintentoCuandoOff = await runInTenantScope(appDb, tenant.id, () =>
      citasService.crearCita(
        {
          clienteId: cliente2.id,
          empleadoId: empB.id,
          servicioId: servicio.id,
          inicioEstimado: aLas(12, 0),
          origen: 'web_publica',
        },
        keyRetry,
        true,
      ),
    );
    expect(reintentoCuandoOff.isExisting).toBe(true);
    expect(reintentoCuandoOff.cita.id).toBe(creadaCuandoOn.cita.id);
  });
});
