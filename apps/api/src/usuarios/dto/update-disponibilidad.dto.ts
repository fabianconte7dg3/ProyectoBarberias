import { IsBoolean } from 'class-validator';

export class UpdateDisponibilidadDto {
  @IsBoolean({
    message: 'recibeReservas debe ser booleano (true o false).',
  })
  recibeReservas: boolean;
}
