import {
  IsString,
  IsOptional,
  MaxLength,
  IsUUID,
  IsBoolean,
  IsEmail,
  IsNotEmpty,
} from 'class-validator';
import { Transform } from 'class-transformer';
import {
  IsTelefonoWhatsapp,
  MAX_TELEFONO_CLIENTE,
  normalizarTelefonoE164,
} from '../../common/validators/telefono-whatsapp.validator';

export class UpdateClienteDto {
  @IsOptional()
  @Transform(
    ({ value }: { value: unknown }) =>
      normalizarTelefonoE164(value) ??
      (typeof value === 'string' ? value.trim() : value),
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_TELEFONO_CLIENTE)
  @IsTelefonoWhatsapp()
  telefonoWhatsapp?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  nombreCompleto?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  emailFacturacion?: string;

  @IsOptional()
  @IsString()
  notasPreferencia?: string;

  @IsOptional()
  @IsUUID()
  empleadoFrecuenteId?: string;

  @IsOptional()
  @IsBoolean()
  bloqueado?: boolean;

  @IsOptional()
  @IsBoolean()
  aceptaMarketing?: boolean;
}
