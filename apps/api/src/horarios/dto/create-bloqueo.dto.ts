import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsOptional,
  IsUUID,
  IsDateString,
} from 'class-validator';
import { tipoBloqueoEnum } from '../../database/schema';

export const TIPOS_BLOQUEO_ADMIN = tipoBloqueoEnum.enumValues.filter(
  (
    t,
  ): t is Exclude<
    (typeof tipoBloqueoEnum.enumValues)[number],
    'lock_reserva'
  > => t !== 'lock_reserva',
);

export type TipoBloqueoAdmin = (typeof TIPOS_BLOQUEO_ADMIN)[number];

export class CreateBloqueoDto {
  @IsUUID()
  @IsNotEmpty()
  empleadoId: string;

  @IsDateString()
  @IsNotEmpty()
  inicio: string;

  @IsDateString()
  @IsNotEmpty()
  fin: string;

  @IsEnum(TIPOS_BLOQUEO_ADMIN)
  tipo: TipoBloqueoAdmin;

  @IsOptional()
  @IsString()
  motivo?: string;
}
