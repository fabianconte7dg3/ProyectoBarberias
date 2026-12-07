import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  UseInterceptors,
  Request,
  Ip,
  Headers,
} from '@nestjs/common';
import { CajaService } from './caja.service';
import { CerrarCajaDto } from './dto/cerrar-caja.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantInterceptor } from '../database/tenant/tenant.interceptor';
import type { AuthenticatedRequest } from '../common/types/authenticated-request.type';

@UseGuards(JwtAuthGuard, RolesGuard)
@UseInterceptors(TenantInterceptor)
@Controller('caja')
export class CajaController {
  constructor(private readonly cajaService: CajaService) {}

  @Get('balance')
  @Roles('admin', 'recepcion')
  async getBalance() {
    return this.cajaService.getBalanceDelDia();
  }

  @Post('cerrar')
  @Roles('admin') // Normalmente solo admin puede cerrar caja
  async cerrarCaja(
    @Request() req: AuthenticatedRequest,
    @Body() dto: CerrarCajaDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string,
  ) {
    const usuarioId = req.user.userId; // el id del usuario desde el JWT
    return this.cajaService.cerrarCaja(usuarioId, dto, ip, userAgent);
  }
}
