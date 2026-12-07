import {
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsArray,
  IsUUID,
  ValidateNested,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ProductoAdicionalDto {
  @IsUUID()
  productoId: string;

  @IsInt()
  @Min(1)
  cantidad: number;
}

export class CobrarCitaDto {
  @IsEnum(['efectivo', 'yappy', 'mixto', 'deuda'])
  metodoPago: 'efectivo' | 'yappy' | 'mixto' | 'deuda';

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  montoEfectivoIngresado?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  propinaEmpleado?: number;

  @IsOptional()
  @IsString()
  rucCliente?: string;

  @IsOptional()
  @IsString()
  nombreFiscalCliente?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductoAdicionalDto)
  productosAdicionales?: ProductoAdicionalDto[];

  @IsOptional()
  @IsUUID()
  empleadoId?: string;
}
