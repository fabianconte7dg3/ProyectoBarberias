import {
  IsArray,
  ArrayMinSize,
  ArrayMaxSize,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CreateCitaDto } from './create-cita.dto';

export const MAX_CITAS_POR_GRUPO = 10;

export class CreateCitasGrupalesDto {
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(MAX_CITAS_POR_GRUPO)
  @ValidateNested({ each: true })
  @Type(() => CreateCitaDto)
  citas: CreateCitaDto[];
}
