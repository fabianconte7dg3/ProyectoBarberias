import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { CreateRecetaDto } from './create-receta.dto';

describe('CreateRecetaDto', () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true });
  const meta: ArgumentMetadata = { type: 'body', metatype: CreateRecetaDto };
  const validar = (body: unknown) => pipe.transform(body, meta);

  const pacienteId = '33333333-3333-4333-8333-333333333333';
  const medicamento = {
    nombre: ' Amoxicilina ',
    dosis: '250 mg',
    frecuencia: 'cada 12 horas',
    duracion: '7 días',
  };

  it('recorta espacios y descarta campos no declarados', async () => {
    const dto = (await validar({
      pacienteId,
      empleadoId: pacienteId,
      indicaciones: '   ',
      medicamentos: [{ ...medicamento, precio: 5 }],
    })) as CreateRecetaDto;

    expect(dto.medicamentos[0]).toEqual({
      ...medicamento,
      nombre: 'Amoxicilina',
    });
    expect(dto.indicaciones).toBeUndefined();
    expect(dto).not.toHaveProperty('empleadoId');
  });

  it.each([
    ['sin medicamentos', []],
    ['más de 20', Array.from({ length: 21 }, () => medicamento)],
    ['elemento que no es objeto', ['Amoxicilina']],
    ['lista anidada vacía', [[]]],
    ['nombre en blanco', [{ ...medicamento, nombre: '  ' }]],
    ['dosis demasiado larga', [{ ...medicamento, dosis: 'x'.repeat(101) }]],
  ])('rechaza %s', async (_caso, medicamentos) => {
    await expect(validar({ pacienteId, medicamentos })).rejects.toThrow();
  });

  it('rechaza indicaciones generales de más de 2000 caracteres', async () => {
    await expect(
      validar({
        pacienteId,
        medicamentos: [medicamento],
        indicaciones: 'x'.repeat(2001),
      }),
    ).rejects.toThrow();
  });
});
