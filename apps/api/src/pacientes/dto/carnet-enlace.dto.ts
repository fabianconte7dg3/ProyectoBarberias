import { IsBoolean, IsOptional } from 'class-validator';

export class CarnetEnlaceDto {
  @IsOptional()
  @IsBoolean()
  regenerar?: boolean;
}
