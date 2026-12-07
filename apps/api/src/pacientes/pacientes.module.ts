import { Module } from '@nestjs/common';
import { PacientesController } from './pacientes.controller';
import { PacientesService } from './pacientes.service';
import { RegistrosSaludModule } from '../registros-salud/registros-salud.module';

@Module({
  imports: [RegistrosSaludModule],
  controllers: [PacientesController],
  providers: [PacientesService],
})
export class PacientesModule {}
