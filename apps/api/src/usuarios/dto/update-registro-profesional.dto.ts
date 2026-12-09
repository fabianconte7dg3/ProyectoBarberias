import { IsString, MaxLength } from 'class-validator';

export class UpdateRegistroProfesionalDto {
  /** Vacío borra el número. */
  @IsString()
  @MaxLength(60)
  registroProfesional: string;
}
