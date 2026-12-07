import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const emptyToUndefinedNumber = ({ value }: { value: unknown }) =>
  value === '' || value === undefined || value === null
    ? undefined
    : Number(value);

export class BuscarPacientesDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Transform(emptyToUndefinedNumber)
  @IsInt()
  @Min(1)
  @Max(100)
  limite?: number;

  @IsOptional()
  @Transform(emptyToUndefinedNumber)
  @IsInt()
  @Min(0)
  desde?: number;
}
