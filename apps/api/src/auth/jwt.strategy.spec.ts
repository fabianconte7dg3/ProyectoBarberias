import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as schema from '../database/schema';
import { JwtStrategy } from './jwt.strategy';
import { huellaCredencial, revocarSesion } from './sesion';

describe('JwtStrategy (sesión del negocio)', () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const config = new ConfigService();

  function validar(
    claims: Record<string, unknown> = {},
    usuario: Record<string, unknown> = {},
    negocio: Record<string, unknown> = {},
  ) {
    const fila = {
      activo: true,
      rol: 'empleado',
      password: 'hash-password',
      pinAcceso: 'hash-pin',
      ...usuario,
    };
    const filaNegocio = {
      estado: 'activo',
      bloqueadoPorPlataforma: false,
      ...negocio,
    };
    const tx = {
      execute: jest.fn(),
      select: () => ({
        from: (tabla: unknown) => ({
          where: () => ({
            limit: () =>
              Promise.resolve([
                tabla === schema.barberias ? filaNegocio : fila,
              ]),
          }),
        }),
      }),
    };
    const db = { transaction: (cb: (t: unknown) => unknown) => cb(tx) };
    return new JwtStrategy(db as any, config).validate({
      sub: 'u1',
      tenantId,
      rol: 'empleado',
      ini: 1000,
      sid: 'sid-vivo',
      cv: huellaCredencial(config, 'hash-pin'),
      ...claims,
    });
  }

  it('acepta la sesión vigente y expone sus datos aparte', async () => {
    await expect(validar()).resolves.toEqual({
      userId: 'u1',
      tenantId,
      rol: 'empleado',
      sesion: { ini: 1000, sid: 'sid-vivo', cv: expect.any(String) },
    });
  });

  it('usa la contraseña como credencial del admin', async () => {
    await expect(
      validar(
        { rol: 'admin', cv: huellaCredencial(config, 'hash-password') },
        { rol: 'admin' },
      ),
    ).resolves.toEqual(expect.objectContaining({ rol: 'admin' }));
  });

  it('acepta tokens sin datos de sesión (impersonación)', async () => {
    await expect(
      validar({ ini: undefined, sid: undefined, cv: undefined, imp: true }),
    ).resolves.not.toHaveProperty('sesion');
  });

  it.each([
    ['persona desactivada', {}, { activo: false }],
    ['rol cambiado', {}, { rol: 'recepcion' }],
    ['PIN cambiado', {}, { pinAcceso: 'otro-hash' }],
    ['PIN borrado', {}, { pinAcceso: null }],
  ])('rechaza: %s', async (_caso, claims, usuario) => {
    await expect(validar(claims, usuario)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it.each([
    ['bloqueado por la plataforma', { bloqueadoPorPlataforma: true }],
    ['suspendido', { estado: 'suspendido_pago' }],
  ])('rechaza la sesión de un negocio %s', async (_caso, negocio) => {
    await expect(validar({}, {}, negocio)).rejects.toThrow(
      UnauthorizedException,
    );
    // La impersonación (sin cv) sigue entrando.
    await expect(
      validar({ cv: undefined, imp: true }, {}, negocio),
    ).resolves.toEqual(expect.objectContaining({ imp: true }));
  });

  it('rechaza una sesión cerrada', async () => {
    revocarSesion('sid-revocado');
    await expect(validar({ sid: 'sid-revocado' })).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
