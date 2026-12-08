import { IsString, IsNotEmpty, IsOptional, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import {
  IsTelefonoWhatsapp,
  MAX_TELEFONO_CLIENTE,
  normalizarTelefonoE164,
} from '../../common/validators/telefono-whatsapp.validator';

export class CreateClienteDto {
  @Transform(
    ({ value }: { value: unknown }) =>
      normalizarTelefonoE164(value) ??
      (typeof value === 'string' ? value.trim() : value),
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_TELEFONO_CLIENTE)
  @IsTelefonoWhatsapp()
  telefonoWhatsapp: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  nombreCompleto: string;

  @IsOptional()
  @IsString()
  notasPreferencia?: string;
}
