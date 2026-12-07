import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateCitasGrupalesDto,
  MAX_CITAS_POR_GRUPO,
} from './create-citas-grupales.dto';

function makeValidCitaInput(offsetMin = 60) {
  return {
    clienteId: '11111111-1111-4111-8111-111111111111',
    empleadoId: '22222222-2222-4222-8222-222222222222',
    servicioId: '33333333-3333-4333-8333-333333333333',
    inicioEstimado: new Date(Date.now() + offsetMin * 60000).toISOString(),
    origen: 'web_publica',
  };
}

describe('CreateCitasGrupalesDto', () => {
  it('acepta entre 2 y MAX_CITAS_POR_GRUPO citas y rechaza arrays que exceden @ArrayMaxSize', async () => {
    const validDto = plainToInstance(CreateCitasGrupalesDto, {
      citas: Array.from({ length: MAX_CITAS_POR_GRUPO }, (_, i) =>
        makeValidCitaInput(60 + i * 30),
      ),
    });
    const validErrors = await validate(validDto);
    expect(validErrors).toHaveLength(0);

    const overLimitDto = plainToInstance(CreateCitasGrupalesDto, {
      citas: Array.from({ length: MAX_CITAS_POR_GRUPO + 1 }, (_, i) =>
        makeValidCitaInput(60 + i * 30),
      ),
    });
    const overLimitErrors = await validate(overLimitDto);
    expect(overLimitErrors.length).toBeGreaterThan(0);
    expect(overLimitErrors[0].constraints).toHaveProperty('arrayMaxSize');
  });
});
