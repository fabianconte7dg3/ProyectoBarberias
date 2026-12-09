import { Transform } from 'class-transformer';
import {
  IsUUID,
  IsOptional,
  IsString,
  IsDateString,
  MaxLength,
} from 'class-validator';
import { recortar } from '../../common/utils/recortar.util';

export class CreateNotaClinicaDto {
  /** Opcional solo en veterinaria (consulta sin cita). */
  @IsOptional()
  @IsUUID()
  citaId?: string;

  @IsUUID()
  pacienteId: string;

  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string;

  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  diagnostico?: string;

  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  tratamiento?: string;

  @Transform(recortar)
  @IsOptional()
  @IsDateString({ strict: true })
  proximaRevisionEn?: string;
}
