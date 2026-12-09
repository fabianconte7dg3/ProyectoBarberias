import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database/database.module';
import { TenantInterceptor } from './database/tenant/tenant.interceptor';
import { AuthModule } from './auth/auth.module';
import { UsuariosModule } from './usuarios/usuarios.module';
import { ServiciosModule } from './servicios/servicios.module';
import { ProductosModule } from './productos/productos.module';
import { ClientesModule } from './clientes/clientes.module';
import { PacientesModule } from './pacientes/pacientes.module';
import { RegistrosSaludModule } from './registros-salud/registros-salud.module';
import { NotasClinicasModule } from './notas-clinicas/notas-clinicas.module';
import { RecetasModule } from './recetas/recetas.module';
import { CombosModule } from './combos/combos.module';
import { HorariosModule } from './horarios/horarios.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { CustomThrottlerGuard } from './common/guards/custom-throttler.guard';
import { CitasModule } from './citas/citas.module';
import { TransaccionesModule } from './transacciones/transacciones.module';
import { YappyModule } from './yappy/yappy.module';
import { DgiModule } from './dgi/dgi.module';
import { CajaModule } from './caja/caja.module';
import { ReportesModule } from './reportes/reportes.module';
import { DatosModule } from './datos/datos.module';
import { ImportacionesModule } from './importaciones/importaciones.module';
import { SuperAdminModule } from './super-admin/super-admin.module';
import { TenantsModule } from './tenants/tenants.module';

import { BullModule } from '@nestjs/bullmq';
import { QueueModule } from './queue/queue.module';
import { AuditModule } from './audit/audit.module';
import { KillSwitchGuard } from './common/guards/kill-switch.guard';
import { WhatsappWebhookGuard } from './whatsapp/whatsapp-webhook.guard';
import { InvalidInputExceptionFilter } from './common/filters/invalid-input.filter';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    EventEmitterModule.forRoot(),
    // Limite global por IP. Deliberadamente holgado: el panel admin hace varias
    // llamadas por pantalla y el limite anterior (10/min) habria devuelto 429 en
    // uso normal. Los endpoints sensibles (login admin/staff) lo aprietan a 5/min
    // con @Throttle en su propio controller.
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 120,
      },
    ]),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        connection: {
          host: configService.get('REDIS_HOST', 'localhost'),
          port: configService.get<number>('REDIS_PORT', 6379),
        },
      }),
      inject: [ConfigService],
    }),
    DatabaseModule,
    AuditModule,
    AuthModule,
    TenantsModule,
    UsuariosModule,
    ServiciosModule,
    ProductosModule,
    ClientesModule,
    PacientesModule,
    RegistrosSaludModule,
    NotasClinicasModule,
    RecetasModule,
    CombosModule,
    HorariosModule,
    CitasModule,
    TransaccionesModule,
    YappyModule,
    DgiModule,
    CajaModule,
    ReportesModule,
    DatosModule,
    ImportacionesModule,
    SuperAdminModule,
    QueueModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_FILTER,
      useClass: InvalidInputExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TenantInterceptor,
    },
    // Orden de guards = orden de registro. El throttler va primero para que el
    // rate limiting se aplique antes de tocar la DB (JwtAuthGuard, KillSwitchGuard
    // y RolesGuard consultan Postgres). Hasta ahora CustomThrottlerGuard existia
    // pero no estaba registrado en ningun lado: ThrottlerModule.forRoot por si solo
    // no aplica ningun guard, asi que el rate limiting estaba inactivo.
    {
      provide: APP_GUARD,
      useClass: CustomThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    // WhatsappWebhookGuard va ANTES que KillSwitchGuard para rechazar con 401
    // cualquier webhook sin secreto válido sin consultar Postgres (evita 503).
    {
      provide: APP_GUARD,
      useClass: WhatsappWebhookGuard,
    },
    {
      provide: APP_GUARD,
      useClass: KillSwitchGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule {}
