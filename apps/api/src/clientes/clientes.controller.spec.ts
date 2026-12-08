import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { ClientesController } from './clientes.controller';
import { ClientesService } from './clientes.service';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import { ROLES_KEY } from '../common/decorators/roles.decorator';

describe('ClientesController', () => {
  let controller: ClientesController;
  let clientesService: {
    create: jest.Mock;
    findAll: jest.Mock;
    findOrCreatePublico: jest.Mock;
  };
  let db: { execute: jest.Mock; transaction: jest.Mock };
  let tx: { execute: jest.Mock };

  const TENANT_ID = '11111111-1111-4111-8111-111111111111';
  const CLIENTE_COMPLETO = {
    id: '22222222-2222-4222-8222-222222222222',
    tenantId: TENANT_ID,
    telefonoWhatsapp: '+50761234567',
    nombreCompleto: 'Cliente Privado',
    emailFacturacion: 'privado@correo.test',
    notasPreferencia: 'Alergia a fragancia',
    ausenciasStrikes: 2,
    totalGastado: '185.00',
    bloqueado: false,
  };

  beforeEach(async () => {
    clientesService = {
      create: jest.fn().mockResolvedValue(CLIENTE_COMPLETO),
      findAll: jest.fn().mockResolvedValue([CLIENTE_COMPLETO]),
      findOrCreatePublico: jest
        .fn()
        .mockResolvedValue({ id: CLIENTE_COMPLETO.id }),
    };
    tx = { execute: jest.fn().mockResolvedValue({ rows: [] }) };
    db = {
      execute: jest.fn(),
      transaction: jest.fn().mockImplementation((cb) => cb(tx)),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ClientesController],
      providers: [
        { provide: ClientesService, useValue: clientesService },
        { provide: DRIZZLE_POOL_DB, useValue: db },
      ],
    }).compile();

    controller = module.get<ClientesController>(ClientesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('createPublico rechaza con 404 si el slug no resuelve a ningún tenant', async () => {
    db.execute.mockResolvedValueOnce({ rows: [] });

    await expect(
      controller.createPublico(
        {
          nombreCompleto: 'Ana',
          telefonoWhatsapp: '+50761234567',
        },
        'slug-inexistente',
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('createPublico devuelve únicamente { id } y no expone datos personales ni llama findAll', async () => {
    db.execute.mockResolvedValueOnce({ rows: [{ id: TENANT_ID }] });

    const result = await controller.createPublico(
      {
        nombreCompleto: 'Otro Nombre',
        telefonoWhatsapp: '+50761234567',
      },
      'qa-test',
    );

    expect(result).toEqual({ id: CLIENTE_COMPLETO.id });
    expect(Object.keys(result)).toEqual(['id']);
    expect(clientesService.findOrCreatePublico).toHaveBeenCalledWith({
      nombreCompleto: 'Otro Nombre',
      telefonoWhatsapp: '+50761234567',
    });
    expect(clientesService.findAll).not.toHaveBeenCalled();
  });

  it('createPublico proyecta solo { id } aunque el servicio devuelva campos extra', async () => {
    db.execute.mockResolvedValueOnce({ rows: [{ id: TENANT_ID }] });
    clientesService.findOrCreatePublico.mockResolvedValueOnce(
      CLIENTE_COMPLETO as any,
    );

    const result = await controller.createPublico(
      {
        nombreCompleto: 'Ana',
        telefonoWhatsapp: '+50761234567',
      },
      'qa-test',
    );

    expect(result).toEqual({ id: CLIENTE_COMPLETO.id });
    expect(Object.keys(result)).toEqual(['id']);
  });

  it('permite POST /clientes a empleado (walk-in) pero restringe PATCH /clientes/:id a admin y recepcion', () => {
    const getMethod = (name: keyof ClientesController) =>
      Object.getOwnPropertyDescriptor(ClientesController.prototype, name)
        ?.value as object;

    const postRoles = Reflect.getMetadata(ROLES_KEY, getMethod('create'));
    const patchRoles = Reflect.getMetadata(ROLES_KEY, getMethod('update'));

    expect(postRoles).toEqual(
      expect.arrayContaining(['admin', 'recepcion', 'empleado']),
    );
    expect(patchRoles).toEqual(['admin', 'recepcion']);
    expect(patchRoles).not.toContain('empleado');
  });
});
