import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const trimIfString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateFichaPacienteDto {
  @ValidateIf((_obj, value) => value !== undefined)
  @IsString()
  @MaxLength(255)
  nombre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  especie?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  raza?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  alergias?: string;

  @IsOptional()
  @Transform(trimIfString)
  @IsIn(['macho', 'hembra', ''])
  sexo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  color?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  fecha_nacimiento?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  microchip?: string;

  @IsOptional()
  @Transform(trimIfString)
  @IsIn(['adentro', 'afuera', 'ambos', ''])
  habitat?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observaciones?: string;
}
