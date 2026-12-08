import { IsString, IsNotEmpty, MaxLength } from 'class-validator';

export class VerifyActivationTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  token: string;
}
