import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const TIPOS_REGISTRO_SALUD = [
  'vacuna',
  'desparasitacion',
  'control',
] as const;

export type TipoRegistroSalud = (typeof TIPOS_REGISTRO_SALUD)[number];

const emptyToUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

export class CreateRegistroSaludDto {
  @IsIn(TIPOS_REGISTRO_SALUD)
  tipo: TipoRegistroSalud;

  @IsString()
  @IsNotEmpty()
  fecha: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(150)
  nombre?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(60)
  lote?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  fechaCaducidad?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(500)
  pesoLb?: number;

  @IsOptional()
  @IsNumber()
  @Min(30, { message: 'La temperatura debe estar entre 30 y 45 °C.' })
  @Max(45, { message: 'La temperatura debe estar entre 30 y 45 °C.' })
  temperaturaC?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  proximaDosis?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(1000)
  notas?: string;

  @IsOptional()
  @IsBoolean()
  externo?: boolean;
}
