import { Test, TestingModule } from '@nestjs/testing';
import { HttpStatus } from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UsuariosController } from './usuarios.controller';
import { UsuariosService } from './usuarios.service';
import { VerifyActivationTokenDto } from './dto/verify-activation-token.dto';
import { IS_PUBLIC_KEY } from '../common/decorators/public.decorator';

describe('UsuariosController', () => {
  let controller: UsuariosController;
  let usuariosService: {
    inviteStaff: jest.Mock;
    toggleKillSwitch: jest.Mock;
    activateStaff: jest.Mock;
    verificarTokenActivacion: jest.Mock;
    updateComision: jest.Mock;
    findAll: jest.Mock;
    findOne: jest.Mock;
  };

  beforeEach(async () => {
    usuariosService = {
      inviteStaff: jest.fn(),
      toggleKillSwitch: jest.fn(),
      activateStaff: jest.fn(),
      verificarTokenActivacion: jest.fn(),
      updateComision: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsuariosController],
      providers: [{ provide: UsuariosService, useValue: usuariosService }],
    }).compile();

    controller = module.get<UsuariosController>(UsuariosController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('inviteStaff usa el tenantId del JWT, no uno del body', async () => {
    usuariosService.inviteStaff.mockResolvedValue({
      activationToken: 'token-1',
    });
    const req = { user: { tenantId: 'tenant-1' } } as any;

    await controller.inviteStaff(
      { nombreCompleto: 'X', rol: 'empleado' } as any,
      req,
    );

    expect(usuariosService.inviteStaff).toHaveBeenCalledWith(
      { nombreCompleto: 'X', rol: 'empleado' },
      'tenant-1',
    );
  });

  it('toggleKillSwitch pasa tenantId, userId, ip y user-agent al servicio', async () => {
    usuariosService.toggleKillSwitch.mockResolvedValue({
      killSwitchActivo: true,
    });
    const req = { user: { tenantId: 'tenant-1', userId: 'admin-1' } } as any;

    await controller.toggleKillSwitch(req, true, '127.0.0.1', 'jest-agent');

    expect(usuariosService.toggleKillSwitch).toHaveBeenCalledWith(
      'tenant-1',
      'admin-1',
      true,
      '127.0.0.1',
      'jest-agent',
    );
  });

  it('verificarTokenActivacion es público con HTTP 200 y delega el token al servicio', async () => {
    usuariosService.verificarTokenActivacion.mockResolvedValue({
      valido: true,
    });
    const handler = Object.getOwnPropertyDescriptor(
      UsuariosController.prototype,
      'verificarTokenActivacion',
    )?.value;

    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBe(true);
    expect(Reflect.getMetadata('__httpCode__', handler)).toBe(HttpStatus.OK);

    const res = await controller.verificarTokenActivacion({ token: 'abc123' });

    expect(usuariosService.verificarTokenActivacion).toHaveBeenCalledWith(
      'abc123',
    );
    expect(res).toEqual({ valido: true });
  });

  it('VerifyActivationTokenDto valida string no vacío y máximo 255 caracteres', async () => {
    const vacio = plainToInstance(VerifyActivationTokenDto, { token: '' });
    expect(await validate(vacio)).not.toHaveLength(0);

    const largo = plainToInstance(VerifyActivationTokenDto, {
      token: 'a'.repeat(256),
    });
    expect(await validate(largo)).not.toHaveLength(0);

    const valido = plainToInstance(VerifyActivationTokenDto, {
      token: 'a'.repeat(255),
    });
    expect(await validate(valido)).toHaveLength(0);
  });
});
