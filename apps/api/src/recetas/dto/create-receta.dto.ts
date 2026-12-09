import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { recortar } from '../../common/utils/recortar.util';

export class MedicamentoDto {
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  nombre: string;

  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  dosis: string;

  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  frecuencia: string;

  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  duracion: string;

  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  indicaciones?: string;
}

export class CreateRecetaDto {
  @IsUUID()
  pacienteId: string;

  @IsOptional()
  @IsUUID()
  notaId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => MedicamentoDto)
  medicamentos: MedicamentoDto[];

  @Transform(recortar)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  indicaciones?: string;
}
