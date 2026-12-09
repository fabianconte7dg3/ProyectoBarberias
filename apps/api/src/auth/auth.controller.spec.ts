import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthController', () => {
  let controller: AuthController;
  let authService: {
    loginAdmin: jest.Mock;
    loginStaff: jest.Mock;
    getStaffForLogin: jest.Mock;
    registerBarberia: jest.Mock;
    getMe: jest.Mock;
    renovarSesion: jest.Mock;
    cerrarSesion: jest.Mock;
  };

  function mockResponse() {
    return { cookie: jest.fn(), clearCookie: jest.fn() } as any;
  }

  beforeEach(async () => {
    authService = {
      loginAdmin: jest.fn(),
      loginStaff: jest.fn(),
      getStaffForLogin: jest.fn(),
      registerBarberia: jest.fn(),
      getMe: jest.fn(),
      renovarSesion: jest.fn(),
      cerrarSesion: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: authService }],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('getMe delega en authService.getMe para incluir tenantSlug del negocio', async () => {
    const req = {
      user: { userId: 'u1', tenantId: 't1', rol: 'admin' },
    } as any;
    const me = {
      userId: 'u1',
      tenantId: 't1',
      tenantSlug: 'qa-test',
      rol: 'admin',
      nombreCompleto: 'Admin QA',
    };
    authService.getMe.mockResolvedValueOnce(me);

    const result = await controller.getMe(req);

    expect(authService.getMe).toHaveBeenCalledWith(req.user);
    expect(result).toEqual(me);
  });

  it('loginAdmin setea la cookie jwt httpOnly y devuelve el accessToken y tenantSlug', async () => {
    authService.loginAdmin.mockResolvedValue({
      accessToken: 'token-123',
      tenantSlug: 'negocio-a',
      usuario: { id: 'u1', nombreCompleto: 'Admin', rol: 'admin' },
    });
    const res = mockResponse();

    const result = await controller.loginAdmin(
      { email: 'a@a.com', password: 'x', slug: 'negocio-a' },
      res,
    );

    expect(res.cookie).toHaveBeenCalledWith(
      'jwt',
      'token-123',
      expect.objectContaining({ httpOnly: true }),
    );
    expect(result).toEqual({
      message: 'Login exitoso',
      accessToken: 'token-123',
      tenantSlug: 'negocio-a',
      usuario: { id: 'u1', nombreCompleto: 'Admin', rol: 'admin' },
    });
  });

  it('logout revoca la sesión de la cookie y la limpia', () => {
    const res = mockResponse();
    const result = controller.logout({ cookies: { jwt: 't' } } as any, res);
    expect(authService.cerrarSesion).toHaveBeenCalledWith('t');
    expect(res.clearCookie).toHaveBeenCalledWith(
      'jwt',
      expect.objectContaining({ httpOnly: true }),
    );
    expect(result).toEqual({ message: 'Logout exitoso' });
  });

  it('renovar pone la cookie con el tiempo restante y no expone el token', async () => {
    authService.renovarSesion.mockResolvedValue({
      accessToken: 'token-nuevo',
      maxAgeMs: 5000,
    });
    const res = mockResponse();
    const req = { user: { userId: 'u1' } } as any;

    const result = await controller.renovar(req, res);

    expect(authService.renovarSesion).toHaveBeenCalledWith(req.user);
    expect(res.cookie).toHaveBeenCalledWith(
      'jwt',
      'token-nuevo',
      expect.objectContaining({ httpOnly: true, maxAge: 5000 }),
    );
    expect(result).toEqual({ message: 'Sesión renovada' });
  });

  it('loginStaff setea la cookie jwt y no expone el accessToken en el body', async () => {
    authService.loginStaff.mockResolvedValue({
      accessToken: 'token-staff',
      usuario: { id: 'u2', nombreCompleto: 'Empleado', rol: 'empleado' },
    });
    const res = mockResponse();

    const result = await controller.loginStaff(
      { slug: 'qa', userId: 'u2', pin: '1234' },
      res,
    );

    expect(res.cookie).toHaveBeenCalledWith(
      'jwt',
      'token-staff',
      expect.objectContaining({ httpOnly: true }),
    );
    expect(result).toEqual({
      message: 'Login exitoso',
      usuario: { id: 'u2', nombreCompleto: 'Empleado', rol: 'empleado' },
    });
  });
});
