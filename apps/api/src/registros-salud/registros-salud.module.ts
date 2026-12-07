import { Module } from '@nestjs/common';
import { RegistrosSaludService } from './registros-salud.service';
import { RegistrosSaludController } from './registros-salud.controller';
import { CarnetPublicoController } from './carnet-publico.controller';

@Module({
  controllers: [RegistrosSaludController, CarnetPublicoController],
  providers: [RegistrosSaludService],
  exports: [RegistrosSaludService],
})
export class RegistrosSaludModule {}
