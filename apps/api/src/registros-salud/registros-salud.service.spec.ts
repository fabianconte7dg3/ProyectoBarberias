import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { RegistrosSaludService } from './registros-salud.service';
import { TenantContext } from '../database/tenant/tenant-context';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import { formatFechaPanama } from '../common/utils/panama-time.util';
import { sumarDiasFecha } from './carnet-salud.utils';

jest.mock('../database/tenant/tenant.utils', () => ({
  runInTenantScope: jest.fn(
    (db: unknown, _tenantId: string, cb: (tx: unknown) => unknown) => cb(db),
  ),
}));

describe('RegistrosSaludService', () => {
  let service: RegistrosSaludService;
  let tenantDb: {
    select: jest.Mock;
    insert: jest.Mock;
    update: jest.Mock;
  };
  let poolDb: {
    execute: jest.Mock;
    select: jest.Mock;
  };

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';
  const PACIENTE_ID = '22222222-2222-4222-8222-222222222222';
  const REGISTRO_ID = '33333333-3333-4333-8333-333333333333';
  const EMPLEADO_ID = '44444444-4444-4444-8444-444444444444';
  const OTRO_EMPLEADO_ID = '55555555-5555-4555-8555-555555555555';

  const makeLimitSelectChain = (rows: any[]) => ({
    from: jest.fn().mockReturnValue({
      where: jest.fn().mockReturnValue({
        limit: jest.fn().mockResolvedValue(rows),
      }),
    }),
  });

  const makeProximasSelectChain = (rows: any[]) => ({
    from: jest.fn().mockReturnValue({
      innerJoin: jest.fn().mockReturnValue({
        innerJoin: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            orderBy: jest.fn().mockResolvedValue(rows),
          }),
        }),
      }),
    }),
  });

  beforeEach(async () => {
    tenantDb = {
      select: jest.fn(),
      insert: jest.fn(),
      update: jest.fn(),
    };
    poolDb = {
      execute: jest.fn(),
      select: jest.fn(),
    };

    jest.spyOn(TenantContext, 'getDb').mockReturnValue(tenantDb as any);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue(TENANT_ID);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RegistrosSaludService,
        { provide: DRIZZLE_POOL_DB, useValue: poolDb },
      ],
    }).compile();

    service = module.get<RegistrosSaludService>(RegistrosSaludService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('permisos e industria', () => {
    it('recepcion solo puede registrar controles (rechaza vacuna y desparasitacion con 403)', async () => {
      const hoy = formatFechaPanama(new Date());

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          { tipo: 'vacuna', fecha: hoy, nombre: 'Rabia' },
          { userId: EMPLEADO_ID, rol: 'recepcion' },
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          { tipo: 'desparasitacion', fecha: hoy, nombre: 'Drontal' },
          { userId: EMPLEADO_ID, rol: 'recepcion' },
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(tenantDb.insert).not.toHaveBeenCalled();
    });

    it('rechaza con 403 si el negocio no es industria veterinaria', async () => {
      const hoy = formatFechaPanama(new Date());
      tenantDb.select.mockReturnValueOnce(
        makeLimitSelectChain([{ industria: 'barberia' }]),
      );

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          { tipo: 'vacuna', fecha: hoy, nombre: 'Rabia' },
          { userId: EMPLEADO_ID, rol: 'admin' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('anularRegistro permite al admin anular cualquier registro pero bloquea a empleado no autor (403)', async () => {
      const registroAjeno = {
        id: REGISTRO_ID,
        tenantId: TENANT_ID,
        pacienteId: PACIENTE_ID,
        tipo: 'vacuna',
        fecha: '2026-12-01',
        nombre: 'Rabia',
        lote: null,
        fechaCaducidad: null,
        pesoLb: null,
        temperaturaC: null,
        proximaDosis: null,
        notas: null,
        externo: false,
        empleadoId: EMPLEADO_ID,
        avisoEnviadoAt: null,
        anuladoAt: null,
        anuladoPor: null,
        createdAt: new Date(),
      };

      tenantDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([{ industria: 'veterinaria' }]),
        )
        .mockReturnValueOnce(makeLimitSelectChain([registroAjeno]));

      await expect(
        service.anularRegistro(REGISTRO_ID, {
          userId: OTRO_EMPLEADO_ID,
          rol: 'empleado',
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(tenantDb.update).not.toHaveBeenCalled();

      // Admin si puede anularlo
      const anulado = {
        ...registroAjeno,
        anuladoAt: new Date(),
        anuladoPor: OTRO_EMPLEADO_ID,
      };
      tenantDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([{ industria: 'veterinaria' }]),
        )
        .mockReturnValueOnce(makeLimitSelectChain([registroAjeno]))
        .mockReturnValueOnce(
          makeLimitSelectChain([{ nombreCompleto: 'Dra. Ana' }]),
        );
      tenantDb.update.mockReturnValueOnce({
        set: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            returning: jest.fn().mockResolvedValue([anulado]),
          }),
        }),
      });

      const res = await service.anularRegistro(REGISTRO_ID, {
        userId: OTRO_EMPLEADO_ID,
        rol: 'admin',
      });
      expect(res.anuladoAt).toBeInstanceOf(Date);
    });

    it('anularRegistro es idempotente si ya estaba anulado', async () => {
      const fechaAnulacionOriginal = new Date('2026-12-01T10:00:00Z');
      const registroYaAnulado = {
        id: REGISTRO_ID,
        tenantId: TENANT_ID,
        pacienteId: PACIENTE_ID,
        tipo: 'vacuna',
        fecha: '2026-11-01',
        nombre: 'Rabia',
        lote: null,
        fechaCaducidad: null,
        pesoLb: null,
        temperaturaC: null,
        proximaDosis: null,
        notas: null,
        externo: false,
        empleadoId: EMPLEADO_ID,
        avisoEnviadoAt: null,
        anuladoAt: fechaAnulacionOriginal,
        anuladoPor: EMPLEADO_ID,
        createdAt: new Date('2026-11-01T09:00:00Z'),
      };

      tenantDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([{ industria: 'veterinaria' }]),
        )
        .mockReturnValueOnce(makeLimitSelectChain([registroYaAnulado]))
        .mockReturnValueOnce(
          makeLimitSelectChain([{ nombreCompleto: 'Dr. Luis' }]),
        );

      const res = await service.anularRegistro(REGISTRO_ID, {
        userId: EMPLEADO_ID,
        rol: 'empleado',
      });

      expect(tenantDb.update).not.toHaveBeenCalled();
      expect(res.anuladoAt).toEqual(fechaAnulacionOriginal);
    });
  });

  describe('validaciones de crearRegistro', () => {
    beforeEach(() => {
      tenantDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([{ industria: 'veterinaria' }]),
        )
        .mockReturnValueOnce(
          makeLimitSelectChain([{ id: PACIENTE_ID, activo: true }]),
        );
    });

    it('rechaza mascota inactiva con 400', async () => {
      const hoy = formatFechaPanama(new Date());
      tenantDb.select.mockReset();
      tenantDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([{ industria: 'veterinaria' }]),
        )
        .mockReturnValueOnce(
          makeLimitSelectChain([{ id: PACIENTE_ID, activo: false }]),
        );

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          { tipo: 'control', fecha: hoy, pesoLb: 15 },
          { userId: EMPLEADO_ID, rol: 'admin' },
        ),
      ).rejects.toThrow(BadRequestException);
      expect(tenantDb.insert).not.toHaveBeenCalled();
    });

    it('rechaza fechas imposibles como 2026-02-31, anteriores a 1990 o futuras (Panamá)', async () => {
      const hoy = formatFechaPanama(new Date());
      const manana = sumarDiasFecha(hoy, 1);

      for (const fechaInvalida of ['2026-02-31', '1989-12-31', manana]) {
        tenantDb.select
          .mockReturnValueOnce(
            makeLimitSelectChain([{ industria: 'veterinaria' }]),
          )
          .mockReturnValueOnce(
            makeLimitSelectChain([{ id: PACIENTE_ID, activo: true }]),
          );

        await expect(
          service.crearRegistro(
            PACIENTE_ID,
            { tipo: 'vacuna', fecha: fechaInvalida, nombre: 'Rabia' },
            { userId: EMPLEADO_ID, rol: 'admin' },
          ),
        ).rejects.toThrow(BadRequestException);
      }
    });

    it('rechaza vacuna sin nombre y control sin peso ni temperatura', async () => {
      const hoy = formatFechaPanama(new Date());

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          { tipo: 'vacuna', fecha: hoy, nombre: '   ' },
          { userId: EMPLEADO_ID, rol: 'empleado' },
        ),
      ).rejects.toThrow(BadRequestException);

      tenantDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([{ industria: 'veterinaria' }]),
        )
        .mockReturnValueOnce(
          makeLimitSelectChain([{ id: PACIENTE_ID, activo: true }]),
        );

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          { tipo: 'control', fecha: hoy },
          { userId: EMPLEADO_ID, rol: 'recepcion' },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('tipo control rechaza proximaDosis, lote y fechaCaducidad', async () => {
      const hoy = formatFechaPanama(new Date());
      const manana = sumarDiasFecha(hoy, 1);

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          { tipo: 'control', fecha: hoy, pesoLb: 15, proximaDosis: manana },
          { userId: EMPLEADO_ID, rol: 'recepcion' },
        ),
      ).rejects.toThrow(BadRequestException);

      tenantDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([{ industria: 'veterinaria' }]),
        )
        .mockReturnValueOnce(
          makeLimitSelectChain([{ id: PACIENTE_ID, activo: true }]),
        );

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          { tipo: 'control', fecha: hoy, pesoLb: 15, lote: 'L-1' },
          { userId: EMPLEADO_ID, rol: 'admin' },
        ),
      ).rejects.toThrow(BadRequestException);

      tenantDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([{ industria: 'veterinaria' }]),
        )
        .mockReturnValueOnce(
          makeLimitSelectChain([{ id: PACIENTE_ID, activo: true }]),
        );

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          {
            tipo: 'control',
            fecha: hoy,
            temperaturaC: 38.5,
            fechaCaducidad: manana,
          },
          { userId: EMPLEADO_ID, rol: 'admin' },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rechaza proximaDosis <= fecha y rangos inválidos de peso/temperatura', async () => {
      const hoy = formatFechaPanama(new Date());

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          {
            tipo: 'vacuna',
            fecha: hoy,
            nombre: 'Quíntuple',
            proximaDosis: hoy,
          },
          { userId: EMPLEADO_ID, rol: 'empleado' },
        ),
      ).rejects.toThrow(BadRequestException);

      tenantDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([{ industria: 'veterinaria' }]),
        )
        .mockReturnValueOnce(
          makeLimitSelectChain([{ id: PACIENTE_ID, activo: true }]),
        );

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          { tipo: 'control', fecha: hoy, pesoLb: 500.5 },
          { userId: EMPLEADO_ID, rol: 'recepcion' },
        ),
      ).rejects.toThrow(BadRequestException);

      tenantDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([{ industria: 'veterinaria' }]),
        )
        .mockReturnValueOnce(
          makeLimitSelectChain([{ id: PACIENTE_ID, activo: true }]),
        );

      await expect(
        service.crearRegistro(
          PACIENTE_ID,
          { tipo: 'control', fecha: hoy, temperaturaC: 29.5 },
          { userId: EMPLEADO_ID, rol: 'recepcion' },
        ),
      ).rejects.toThrow('La temperatura debe estar entre 30 y 45 °C.');
    });

    it('deriva empleadoId siempre de la sesión al insertar', async () => {
      const hoy = formatFechaPanama(new Date());
      const valuesMock = jest.fn().mockReturnValue({
        returning: jest.fn().mockResolvedValue([
          {
            id: REGISTRO_ID,
            tenantId: TENANT_ID,
            pacienteId: PACIENTE_ID,
            tipo: 'control',
            fecha: hoy,
            nombre: null,
            lote: null,
            fechaCaducidad: null,
            pesoLb: '18.50',
            temperaturaC: '38.4',
            proximaDosis: null,
            notas: null,
            externo: false,
            empleadoId: EMPLEADO_ID,
            avisoEnviadoAt: null,
            anuladoAt: null,
            anuladoPor: null,
            createdAt: new Date(),
          },
        ]),
      });
      tenantDb.insert.mockReturnValueOnce({ values: valuesMock });
      tenantDb.select.mockReturnValueOnce(
        makeLimitSelectChain([{ nombreCompleto: 'Recep Sofía' }]),
      );

      const res = await service.crearRegistro(
        PACIENTE_ID,
        { tipo: 'control', fecha: hoy, pesoLb: 18.5, temperaturaC: 38.4 },
        { userId: EMPLEADO_ID, rol: 'recepcion' },
      );

      expect(valuesMock).toHaveBeenCalledWith(
        expect.objectContaining({ empleadoId: EMPLEADO_ID }),
      );
      expect(res.pesoLb).toBe(18.5);
      expect(res.temperaturaC).toBe(38.4);
      expect(res.empleadoNombre).toBe('Recep Sofía');
    });
  });

  describe('regla de próximas dosis (obtenerProximas)', () => {
    it('agrupa por (paciente, tipo, nombre normalizado), usa solo el más reciente, oculta si ya fue reforzado fuera de ventana y ordena asc', async () => {
      const hoy = formatFechaPanama(new Date());
      const ayer = sumarDiasFecha(hoy, -1);
      const en10Dias = sumarDiasFecha(hoy, 10);
      const en20Dias = sumarDiasFecha(hoy, 20);
      const en90Dias = sumarDiasFecha(hoy, 90);

      // Ordenados desc por fecha, createdAt (como los devuelve la consulta SQL)
      const filasSimuladas = [
        // Grupo 1 (Paciente A, vacuna, "rabia"): refuerzo reciente con proximaDosis en 90 días -> supera la vencida
        {
          registroId: 'r-rabia-nueva',
          pacienteId: 'pac-a',
          pacienteNombre: 'Firulais',
          pacienteNumeroExpediente: 1,
          camposPersonalizados: { especie: 'Perro' },
          clienteNombre: 'Carlos',
          clienteTelefono: '+50760000001',
          tipo: 'vacuna',
          nombre: '  Rábia  ',
          fecha: hoy,
          proximaDosis: en90Dias,
          avisoEnviadoAt: null,
          createdAt: new Date('2026-12-07T12:00:00Z'),
        },
        {
          registroId: 'r-rabia-vieja',
          pacienteId: 'pac-a',
          pacienteNombre: 'Firulais',
          pacienteNumeroExpediente: 1,
          camposPersonalizados: { especie: 'Perro' },
          clienteNombre: 'Carlos',
          clienteTelefono: '+50760000001',
          tipo: 'vacuna',
          nombre: 'rabia',
          fecha: sumarDiasFecha(hoy, -365),
          proximaDosis: ayer,
          avisoEnviadoAt: null,
          createdAt: new Date('2025-12-07T12:00:00Z'),
        },
        // Grupo 2 (Paciente A, vacuna, "sextuple"): dosis vencida ayer, sin refuerzo posterior -> APARECE vencida=true
        {
          registroId: 'r-sextuple',
          pacienteId: 'pac-a',
          pacienteNombre: 'Firulais',
          pacienteNumeroExpediente: 1,
          camposPersonalizados: { especie: 'Perro' },
          clienteNombre: 'Carlos',
          clienteTelefono: '+50760000001',
          tipo: 'vacuna',
          nombre: 'Séxtuple',
          fecha: sumarDiasFecha(hoy, -180),
          proximaDosis: ayer,
          avisoEnviadoAt: null,
          createdAt: new Date('2026-06-01T12:00:00Z'),
        },
        // Grupo 3 (Paciente B, desparasitacion, "drontal"): última sin proximaDosis (null) -> NO aparece aunque la previa tuviera
        {
          registroId: 'r-drontal-cierre',
          pacienteId: 'pac-b',
          pacienteNombre: 'Mishi',
          pacienteNumeroExpediente: 2,
          camposPersonalizados: { especie: 'Gato' },
          clienteNombre: 'Ana',
          clienteTelefono: '+50760000002',
          tipo: 'desparasitacion',
          nombre: 'Drontal',
          fecha: hoy,
          proximaDosis: null,
          avisoEnviadoAt: null,
          createdAt: new Date('2026-12-07T11:00:00Z'),
        },
        {
          registroId: 'r-drontal-previa',
          pacienteId: 'pac-b',
          pacienteNombre: 'Mishi',
          pacienteNumeroExpediente: 2,
          camposPersonalizados: { especie: 'Gato' },
          clienteNombre: 'Ana',
          clienteTelefono: '+50760000002',
          tipo: 'desparasitacion',
          nombre: 'Drontal',
          fecha: sumarDiasFecha(hoy, -90),
          proximaDosis: en10Dias,
          avisoEnviadoAt: null,
          createdAt: new Date('2026-09-01T11:00:00Z'),
        },
        // Grupo 4 (Paciente B, vacuna, "triple felina"): vence en 20 días -> APARECE vencida=false
        {
          registroId: 'r-triple',
          pacienteId: 'pac-b',
          pacienteNombre: 'Mishi',
          pacienteNumeroExpediente: 2,
          camposPersonalizados: { especie: 'Gato' },
          clienteNombre: 'Ana',
          clienteTelefono: '+50760000002',
          tipo: 'vacuna',
          nombre: 'Triple felina',
          fecha: sumarDiasFecha(hoy, -10),
          proximaDosis: en20Dias,
          avisoEnviadoAt: null,
          createdAt: new Date('2026-11-27T10:00:00Z'),
        },
      ];

      tenantDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([{ industria: 'veterinaria' }]),
        )
        .mockReturnValueOnce(makeProximasSelectChain(filasSimuladas));

      const result = await service.obtenerProximas(30);

      expect(result).toHaveLength(2);
      expect(result[0]).toMatchObject({
        registroId: 'r-sextuple',
        pacienteNombre: 'Firulais',
        pacienteNumeroExpediente: 1,
        proximaDosis: ayer,
        vencida: true,
      });
      expect(result[1]).toMatchObject({
        registroId: 'r-triple',
        pacienteNombre: 'Mishi',
        pacienteNumeroExpediente: 2,
        proximaDosis: en20Dias,
        vencida: false,
      });
    });
  });

  describe('carnet público mínimo (obtenerCarnetPublico)', () => {
    const TOKEN_VALIDO = 'abcdefghijklmnopqrstuvwxyzABCDEF0123456789_';

    it('devuelve el mismo 404 para token inválido, slug inexistente o negocio no veterinaria', async () => {
      await expect(
        service.obtenerCarnetPublico('vet-demo', 'corto'),
      ).rejects.toThrow(new NotFoundException('Carnet no encontrado.'));

      poolDb.execute.mockResolvedValueOnce({ rows: [] });
      await expect(
        service.obtenerCarnetPublico('no-existe', TOKEN_VALIDO),
      ).rejects.toThrow(new NotFoundException('Carnet no encontrado.'));

      poolDb.execute.mockResolvedValueOnce({ rows: [{ id: TENANT_ID }] });
      poolDb.select.mockReturnValueOnce(
        makeLimitSelectChain([
          {
            nombreComercial: 'Barbería Test',
            telefonoNegocio: '6000-0000',
            industria: 'barberia',
            estado: 'activo',
            bloqueadoPorPlataforma: false,
          },
        ]),
      );
      await expect(
        service.obtenerCarnetPublico('barberia-test', TOKEN_VALIDO),
      ).rejects.toThrow(new NotFoundException('Carnet no encontrado.'));
    });

    it('devuelve respuesta mínima sin ids, dueño, notas, alergias ni observaciones y profesional=null si externo', async () => {
      poolDb.execute.mockResolvedValueOnce({ rows: [{ id: TENANT_ID }] });
      poolDb.select
        .mockReturnValueOnce(
          makeLimitSelectChain([
            {
              nombreComercial: 'Vet Huellitas',
              telefonoNegocio: '507-222-3333',
              industria: 'veterinaria',
              estado: 'activo',
              bloqueadoPorPlataforma: false,
            },
          ]),
        )
        .mockReturnValueOnce(
          makeLimitSelectChain([
            {
              id: PACIENTE_ID,
              nombre: 'Luna',
              numeroExpediente: 7,
              camposPersonalizados: {
                especie: 'Perro',
                raza: 'Poodle',
                sexo: 'hembra',
                color: 'Blanco',
                fecha_nacimiento: '2022-04-10',
                microchip: 'MC-999',
                alergias: 'Penicilina (NO EXPONER)',
                observaciones: 'Privado (NO EXPONER)',
                habitat: 'adentro',
              },
            },
          ]),
        )
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValue({
            leftJoin: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                orderBy: jest.fn().mockResolvedValue([
                  {
                    tipo: 'vacuna',
                    fecha: '2026-12-01',
                    nombre: 'Rabia',
                    lote: 'L-10',
                    pesoLb: '14.50',
                    temperaturaC: null,
                    proximaDosis: '2027-12-01',
                    externo: false,
                    empleadoNombre: 'Dr. Pérez',
                  },
                  {
                    tipo: 'vacuna',
                    fecha: '2025-12-01',
                    nombre: 'Quíntuple',
                    lote: null,
                    pesoLb: null,
                    temperaturaC: null,
                    proximaDosis: null,
                    externo: true,
                    empleadoNombre: 'Dr. Interno (ocultar)',
                  },
                ]),
              }),
            }),
          }),
        });

      const res = await service.obtenerCarnetPublico(
        'vet-huellitas',
        TOKEN_VALIDO,
      );

      expect(res).toEqual({
        negocio: { nombre: 'Vet Huellitas', telefono: '507-222-3333' },
        mascota: {
          nombre: 'Luna',
          numeroExpediente: 7,
          especie: 'Perro',
          raza: 'Poodle',
          sexo: 'hembra',
          color: 'Blanco',
          fechaNacimiento: '2022-04-10',
          microchip: 'MC-999',
          tieneFoto: false,
        },
        registros: [
          {
            tipo: 'vacuna',
            fecha: '2026-12-01',
            nombre: 'Rabia',
            lote: 'L-10',
            pesoLb: 14.5,
            temperaturaC: null,
            proximaDosis: '2027-12-01',
            externo: false,
            profesional: 'Dr. Pérez',
          },
          {
            tipo: 'vacuna',
            fecha: '2025-12-01',
            nombre: 'Quíntuple',
            lote: null,
            pesoLb: null,
            temperaturaC: null,
            proximaDosis: null,
            externo: true,
            profesional: null,
          },
        ],
      });

      const serialized = JSON.stringify(res);
      expect(serialized).not.toContain(PACIENTE_ID);
      expect(serialized).not.toContain('Penicilina');
      expect(serialized).not.toContain('Privado');
      expect(serialized).not.toContain('Dr. Interno');
      expect(Object.keys(res.mascota)).not.toContain('alergias');
      expect(Object.keys(res.mascota)).not.toContain('observaciones');
    });
  });
});
