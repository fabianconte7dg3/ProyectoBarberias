import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { UsuariosController } from '../../usuarios/usuarios.controller';

describe('RolesGuard en sesiones de soporte', () => {
  const guard = new RolesGuard(new Reflector());

  const contexto = (
    metodo: keyof UsuariosController,
    user: object,
  ): ExecutionContext =>
    ({
      getHandler: () =>
        Object.getOwnPropertyDescriptor(UsuariosController.prototype, metodo)!
          .value as () => void,
      getClass: () => UsuariosController,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    }) as unknown as ExecutionContext;

  it.each(['inviteStaff', 'resetPin'] as const)(
    '%s: lo rechaza con imp y lo permite al administrador',
    (metodo) => {
      expect(() =>
        guard.canActivate(contexto(metodo, { rol: 'admin', imp: true })),
      ).toThrow(ForbiddenException);
      expect(guard.canActivate(contexto(metodo, { rol: 'admin' }))).toBe(true);
    },
  );

  it('deja pasar con imp lo que no toca accesos', () => {
    expect(
      guard.canActivate(contexto('findAll', { rol: 'admin', imp: true })),
    ).toBe(true);
  });
});
