import {
  ArgumentsHost,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  InvalidInputExceptionFilter,
  mapInvalidInputException,
} from './invalid-input.filter';

describe('InvalidInputExceptionFilter', () => {
  it('mapea error Postgres 22P02 (wrapped en DrizzleQueryError) a 400 sin filtrar detalles SQL', () => {
    const pgErr = Object.assign(
      new Error('invalid input syntax for type uuid: "not-a-uuid"'),
      { code: '22P02' },
    );
    const drizzleErr = Object.assign(
      new Error('Failed query: SELECT * FROM servicios WHERE id = $1'),
      { cause: pgErr },
    );

    const mapped = mapInvalidInputException(drizzleErr);
    expect(mapped).toBeInstanceOf(BadRequestException);
    expect(mapped?.getStatus()).toBe(400);
    expect(mapped?.message).not.toContain('SELECT');
    expect(mapped?.message).not.toContain('servicios');
  });

  it('mapea errores Postgres 22007 y 22008 a 400', () => {
    const err22007 = {
      cause: Object.assign(new Error('invalid input syntax for type date'), {
        code: '22007',
      }),
    };
    const err22008 = {
      cause: Object.assign(new Error('date/time field value out of range'), {
        code: '22008',
      }),
    };

    expect(mapInvalidInputException(err22007)?.getStatus()).toBe(400);
    expect(mapInvalidInputException(err22008)?.getStatus()).toBe(400);
  });

  it('mapea error Postgres 22021 (carácter NUL / secuencia inválida) a 400', () => {
    const err22021 = {
      cause: Object.assign(
        new Error('invalid byte sequence for encoding "UTF8": 0x00'),
        {
          code: '22021',
        },
      ),
    };

    const mapped = mapInvalidInputException(err22021);
    expect(mapped).toBeInstanceOf(BadRequestException);
    expect(mapped?.getStatus()).toBe(400);
  });

  it('mapea error Postgres 22000 de rango (fin < inicio) a 400, pero no otros 22000 internos', () => {
    const rangeErr = {
      cause: Object.assign(
        new Error(
          'range lower bound must be less than or equal to range upper bound',
        ),
        { code: '22000' },
      ),
    };
    const nonRangeErr = {
      cause: Object.assign(new Error('some internal data exception'), {
        code: '22000',
      }),
    };

    expect(mapInvalidInputException(rangeErr)?.getStatus()).toBe(400);
    expect(mapInvalidInputException(nonRangeErr)).toBeNull();
  });

  it('mapea RangeError de fechas (Invalid time value) a 400, pero no otros RangeError', () => {
    let dateRangeErr: unknown;
    try {
      new Date('not-a-dateT00:00:00').toISOString();
    } catch (e) {
      dateRangeErr = e;
    }

    const mapped = mapInvalidInputException(dateRangeErr);
    expect(mapped).toBeInstanceOf(BadRequestException);
    expect(mapped?.getStatus()).toBe(400);

    expect(
      mapInvalidInputException(new RangeError('Invalid array length')),
    ).toBeNull();
  });

  it('no altera HttpExceptions existentes', () => {
    expect(
      mapInvalidInputException(new NotFoundException('No existe')),
    ).toBeNull();
  });

  it('responde HTTP 400 mediante BaseExceptionFilter sin exponer detalles internos', () => {
    const reply = jest.fn();
    const isHeadersSent = jest.fn().mockReturnValue(false);
    const filter = new InvalidInputExceptionFilter({
      reply,
      isHeadersSent,
      end: jest.fn(),
    } as unknown as HttpAdapterHost['httpAdapter']);
    const warnSpy = jest
      .spyOn((filter as any).logger, 'warn')
      .mockImplementation(() => {});

    const mockHost = {
      getType: () => 'http',
      getArgByIndex: () => ({
        method: 'GET',
        originalUrl:
          '/horarios/disponibilidad?empleadoId=not-a-uuid&token=secreto',
      }),
    } as unknown as ArgumentsHost;

    const drizzleErr = Object.assign(
      new Error('Failed query: SELECT * FROM citas WHERE id = $1'),
      {
        cause: Object.assign(
          new Error('invalid input syntax for type uuid: "not-a-uuid"'),
          { code: '22P02' },
        ),
      },
    );

    filter.catch(drizzleErr, mockHost);

    expect(reply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        statusCode: 400,
        error: 'Bad Request',
      }),
      400,
    );
    const bodyStr = JSON.stringify(reply.mock.calls[0][1]);
    expect(bodyStr).not.toContain('SELECT');
    expect(bodyStr).not.toContain('22P02');

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logMsg = String(warnSpy.mock.calls[0][0]);
    expect(logMsg).toContain('/horarios/disponibilidad');
    expect(logMsg).toContain('22P02');
    expect(logMsg).not.toContain('not-a-uuid');
    expect(logMsg).not.toContain('secreto');
    expect(logMsg).not.toContain('empleadoId=');
    expect(logMsg).not.toContain('SELECT');
  });
});
