import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Req,
} from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../common/types/authenticated-request.type';
import { RegistrosSaludService } from './registros-salud.service';
import { ProximasQueryDto } from './dto/proximas-query.dto';

@Controller('registros-salud')
export class RegistrosSaludController {
  constructor(private readonly registrosSaludService: RegistrosSaludService) {}

  @Roles('admin', 'recepcion', 'empleado')
  @Get('proximas')
  obtenerProximas(@Query() query: ProximasQueryDto) {
    return this.registrosSaludService.obtenerProximas(query.dias ?? 30);
  }

  @Roles('admin', 'empleado')
  @Patch(':id/anular')
  anular(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.registrosSaludService.anularRegistro(id, req.user);
  }

  @Roles('admin', 'recepcion', 'empleado')
  @Patch(':id/aviso')
  marcarAviso(@Param('id', ParseUUIDPipe) id: string) {
    return this.registrosSaludService.marcarAviso(id);
  }
}
