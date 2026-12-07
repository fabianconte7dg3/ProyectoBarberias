import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PacientesService } from './pacientes.service';
import { TenantContext } from '../database/tenant/tenant-context';
import { crearJpeg } from '../../test/helpers/jpeg-fixture';

jest.mock('../registros-salud/carnet-salud.utils', () => ({
  ...jest.requireActual('../registros-salud/carnet-salud.utils'),
  validarIndustriaVeterinaria: jest.fn(),
}));

import { validarIndustriaVeterinaria } from '../registros-salud/carnet-salud.utils';

const ID = '11111111-1111-4111-8111-111111111111';

function chain(rows: unknown[]) {
  const c: Record<string, jest.Mock> = {};
  c.from = jest.fn().mockReturnValue(c);
  c.where = jest.fn().mockReturnValue(c);
  c.limit = jest.fn().mockResolvedValue(rows);
  return c;
}

describe('PacientesService foto', () => {
  let service: PacientesService;
  let db: { select: jest.Mock; insert: jest.Mock; delete: jest.Mock };
  let valuesMock: jest.Mock;

  beforeEach(() => {
    service = new PacientesService();
    valuesMock = jest.fn().mockReturnValue({
      onConflictDoUpdate: jest.fn().mockResolvedValue(undefined),
    });
    db = {
      select: jest.fn(),
      insert: jest.fn().mockReturnValue({ values: valuesMock }),
      delete: jest
        .fn()
        .mockReturnValue({ where: jest.fn().mockResolvedValue(undefined) }),
    };
    jest.spyOn(TenantContext, 'getDb').mockReturnValue(db as never);
    jest.spyOn(TenantContext, 'getTenantId').mockReturnValue('tenant-a');
    (validarIndustriaVeterinaria as jest.Mock)
      .mockReset()
      .mockResolvedValue(undefined);
  });

  it('guarda la imagen sin metadatos', async () => {
    db.select.mockReturnValue(chain([{ id: ID, activo: true }]));
    await service.guardarFoto(ID, crearJpeg({ metadatos: true }), 'user-1');
    const guardado = valuesMock.mock.calls[0][0] as {
      imagen: Buffer;
      tenantId: string;
      subidoPor: string;
    };
    expect(guardado.tenantId).toBe('tenant-a');
    expect(guardado.subidoPor).toBe('user-1');
    expect(guardado.imagen.includes(Buffer.from('GPSLatitude'))).toBe(false);
  });

  it('400 sin archivo y 400 con bytes que no son JPEG', async () => {
    db.select.mockReturnValue(chain([{ id: ID, activo: true }]));
    await expect(service.guardarFoto(ID, undefined, 'u')).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.guardarFoto(ID, Buffer.from('<html>no soy jpeg</html>'), 'u'),
    ).rejects.toThrow(BadRequestException);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('404 si la mascota no existe o es de otro negocio', async () => {
    db.select.mockReturnValue(chain([]));
    await expect(service.guardarFoto(ID, crearJpeg(), 'u')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.obtenerFoto(ID)).rejects.toThrow(NotFoundException);
    await expect(service.quitarFoto(ID)).rejects.toThrow(NotFoundException);
  });

  it('400 al subir o quitar foto de mascota inactiva', async () => {
    db.select.mockReturnValue(chain([{ id: ID, activo: false }]));
    await expect(service.guardarFoto(ID, crearJpeg(), 'u')).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.quitarFoto(ID)).rejects.toThrow(BadRequestException);
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();
  });

  it('propaga el rechazo de industria no veterinaria', async () => {
    (validarIndustriaVeterinaria as jest.Mock).mockRejectedValue(
      new Error('403'),
    );
    await expect(service.guardarFoto(ID, crearJpeg(), 'u')).rejects.toThrow(
      '403',
    );
  });

  it('obtenerFoto devuelve null cuando no hay foto', async () => {
    db.select
      .mockReturnValueOnce(chain([{ id: ID, activo: true }]))
      .mockReturnValueOnce(chain([]));
    await expect(service.obtenerFoto(ID)).resolves.toBeNull();
  });
});
