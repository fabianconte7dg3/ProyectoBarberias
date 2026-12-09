import {
  Injectable,
  Inject,
  UnauthorizedException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { eq, and, sql, desc } from 'drizzle-orm';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import {
  verificarCodigoTotp,
  cifrarSecret,
  generarSecretBase32,
} from './totp.util';
import { runInTenantScope } from '../database/tenant/tenant.utils';
import {
  calcularFinDeTrial,
  diasRestantesDeTrial,
} from '../common/constants/suscripcion.constants';
import { AuditService } from '../audit/audit.service';
import { CreateTenantDto } from './dto/create-tenant.dto';
import { ActivateAdminDto } from './dto/activate-admin.dto';

export { CreateTenantDto, ActivateAdminDto };

/** Distingue el enlace de recuperación del de alta (para la auditoría y la web). */
const PREFIJO_RECUPERACION = 'rec_';
const HORAS_RECUPERACION = 24;

function enlaceActivarAdmin(slug: string, token: string): string {
  return `${process.env.WEB_URL || 'http://localhost:3000'}/${slug}/activar-admin?token=${token}`;
}

/**
 * Multi-industria (Fase 2.1): plantilla inicial de campos personalizados de
 * `pacientes` por industria — punto de partida editable, no una restricción.
 * Industrias sin sujeto-paciente propio (barbería, salón, etc.) quedan en [].
 * Ver docs/02-arquitectura-y-db/Plan_Multi_Industria_Fase3_DatosPorVertical.md §3.4.
 */
const PLANTILLA_CAMPOS_PERSONALIZADOS_POR_INDUSTRIA: Record<string, unknown[]> =
  {
    veterinaria: [
      {
        entidad: 'paciente',
        clave: 'especie',
        etiqueta: 'Especie',
        tipo: 'texto',
        requerido: true,
      },
      {
        entidad: 'paciente',
        clave: 'raza',
        etiqueta: 'Raza',
        tipo: 'texto',
        requerido: false,
      },
      {
        entidad: 'paciente',
        clave: 'peso_kg',
        etiqueta: 'Peso (kg)',
        tipo: 'numero',
        requerido: false,
      },
      {
        entidad: 'paciente',
        clave: 'alergias',
        etiqueta: 'Alergias conocidas',
        tipo: 'texto',
        requerido: false,
      },
    ],
    clinica_medica: [
      {
        entidad: 'paciente',
        clave: 'fecha_nacimiento',
        etiqueta: 'Fecha de nacimiento',
        tipo: 'fecha',
        requerido: false,
      },
      {
        entidad: 'paciente',
        clave: 'tipo_sangre',
        etiqueta: 'Tipo de sangre',
        tipo: 'texto',
        requerido: false,
      },
      {
        entidad: 'paciente',
        clave: 'alergias',
        etiqueta: 'Alergias conocidas',
        tipo: 'texto',
        requerido: false,
      },
      {
        entidad: 'paciente',
        clave: 'seguro_medico',
        etiqueta: 'Seguro médico',
        tipo: 'texto',
        requerido: false,
      },
    ],
  };

/**
 * Multi-industria (Fase 2.2): plantilla inicial de widgets destacados del dashboard por
 * industria — punto de partida editable, no una restricción. El motor de widgets
 * (WIDGET_REGISTRY en el frontend) es lo que se prioriza en esta fase, no cada widget
 * individual — ver Plan_Multi_Industria_Fase4_CombosGruposTemplates.md §1.
 */
const PLANTILLA_WIDGETS_POR_INDUSTRIA: Record<string, string[]> = {
  veterinaria: [
    'pacientes_activos',
    'revisiones_proximas',
    'produccion_empleado',
  ],
  clinica_medica: [
    'pacientes_activos',
    'revisiones_proximas',
    'produccion_empleado',
  ],
};
const PLANTILLA_WIDGETS_DEFAULT = ['produccion_empleado', 'top_servicios'];

@Injectable()
export class SuperAdminService {
  constructor(
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
    private readonly jwtService: JwtService,
    private readonly auditService: AuditService,
  ) {}

  async checkSetupStatus() {
    const result = await this.db.execute<{ total: number }>(
      sql`SELECT count(*)::int as total FROM plataforma_admins WHERE activo = true`,
    );
    const total = result.rows[0]?.total || 0;
    return { necesitaSetup: total === 0 };
  }

  async iniciarSetup() {
    const status = await this.checkSetupStatus();
    if (!status.necesitaSetup) {
      throw new BadRequestException(
        'El setup inicial del SuperAdmin ya fue completado.',
      );
    }
    const totpSecret = generarSecretBase32();
    const otpauthUrl = `otpauth://totp/Volumetrix%20SaaS:SuperAdmin?secret=${totpSecret}&issuer=Volumetrix`;
    return { totpSecret, otpauthUrl };
  }

  async completarSetup(data: {
    email: string;
    password: string;
    totpSecret: string;
    codigoTotp: string;
  }) {
    const status = await this.checkSetupStatus();
    if (!status.necesitaSetup) {
      throw new BadRequestException(
        'El setup inicial del SuperAdmin ya fue completado.',
      );
    }

    if (!data.email || !data.password || data.password.length < 8) {
      throw new BadRequestException(
        'El correo y una contraseña de al menos 8 caracteres son requeridos.',
      );
    }

    const secretCifrado = cifrarSecret(data.totpSecret);
    const esValido = verificarCodigoTotp(secretCifrado, data.codigoTotp);

    if (!esValido) {
      throw new BadRequestException('Código TOTP de 6 dígitos inválido.');
    }

    const passwordHash = await bcrypt.hash(data.password, 10);

    const [nuevoAdmin] = await this.db
      .insert(schema.plataformaAdmins)
      .values({
        email: data.email.trim().toLowerCase(),
        passwordHash,
        totpSecretCifrado: secretCifrado,
        totpHabilitado: true,
        activo: true,
      })
      .returning({
        id: schema.plataformaAdmins.id,
        email: schema.plataformaAdmins.email,
      });

    const payload = {
      sub: nuevoAdmin.id,
      email: nuevoAdmin.email,
      rol: 'superadmin',
      type: 'superadmin_access',
    };

    const accessToken = this.jwtService.sign(payload, { expiresIn: '12h' });

    return {
      message:
        'Setup inicial del SuperAdmin completado con éxito. ¡Bienvenido a Volumetrix SaaS!',
      usuario: {
        id: nuevoAdmin.id,
        email: nuevoAdmin.email,
        rol: 'superadmin',
      },
      accessToken,
    };
  }

  /**
   * Paso 1: Validar Email + Password de la tabla plataforma_admins (fuera de RLS)
   */
  /**
   * Helper privado: Registra alerta en DB y dispara NOTIFICACIÓN INMEDIATA de seguridad
   */
  private async registrarYNotificarAlertaCriticaSuperAdmin(
    tipo: string,
    mensaje: string,
    metadatos: Record<string, unknown>,
  ) {
    try {
      await this.db.insert(schema.alertasSeguridad).values({
        tipo,
        nivel: 'critical',
        mensaje,
        metadatos,
      });
    } catch (err) {
      console.error('Error registrando alerta de seguridad en DB:', err);
    }

    // Notificación Activa e Inmediata (Consola Crítica / Webhook Alerta SuperAdmin)
    console.error(`🚨 [NOTIFICACIÓN INMEDIATA SUPERADMIN] 🚨
------------------------------------------------------------------
EVENTO DE SEGURIDAD CRÍTICO: ${tipo}
DESCRIPCIÓN: ${mensaje}
METADATOS: ${JSON.stringify(metadatos, null, 2)}
FECHA: ${new Date().toISOString()}
------------------------------------------------------------------`);
  }

  /**
   * Paso 1: Validar Email + Password de la tabla plataforma_admins (fuera de RLS)
   */
  async iniciarLogin(
    email: string,
    password: string,
    reqInfo?: { ip?: string; userAgent?: string },
  ) {
    type AdminLoginRow = {
      id: string;
      email: string;
      password_hash: string;
    };
    const result = await this.db.execute<AdminLoginRow>(
      sql`SELECT id, email, password_hash FROM plataforma_admins WHERE email = ${email} AND activo = true`,
    );
    const admin = result.rows[0];

    const ip = reqInfo?.ip || 'unknown';
    const userAgent = reqInfo?.userAgent || 'unknown';

    if (!admin) {
      await this.registrarYNotificarAlertaCriticaSuperAdmin(
        'login_fallido_superadmin',
        `Intento de login fallido a SuperAdmin con email no registrado o inactivo: ${email}`,
        { email, ip, userAgent, timestamp: new Date().toISOString() },
      );
      throw new UnauthorizedException('Credenciales inválidas de plataforma.');
    }

    let matches = false;
    try {
      matches = await bcrypt.compare(password, admin.password_hash);
    } catch (err: unknown) {
      console.error('Error en bcrypt.compare superadmin:', err);
      throw new UnauthorizedException('Credenciales inválidas de plataforma.');
    }

    if (!matches) {
      await this.registrarYNotificarAlertaCriticaSuperAdmin(
        'login_fallido_superadmin',
        `Intento de login fallido a SuperAdmin (contraseña incorrecta) para el email: ${email}`,
        { email, ip, userAgent, timestamp: new Date().toISOString() },
      );
      throw new UnauthorizedException('Credenciales inválidas de plataforma.');
    }

    // Emitir token temporal de validación 2FA (expira en 5 minutos)
    const tempToken = this.jwtService.sign(
      { sub: admin.id, email: admin.email, type: 'mfa_pending' },
      { expiresIn: '5m' },
    );

    return {
      message: 'Credenciales correctas. Ingresa tu código 2FA de 6 dígitos.',
      mfaRequired: true,
      tempToken,
    };
  }

  /**
   * Paso 2: Validar TOTP de 6 dígitos y emitir JWT oficial con rol: 'superadmin'
   */
  async verificarTotp(
    tempToken: string,
    codigoTotp: string,
    reqInfo?: { ip?: string; userAgent?: string },
  ) {
    let payload: { sub?: unknown; type?: unknown };
    try {
      payload = this.jwtService.verify<{ sub?: unknown; type?: unknown }>(
        tempToken,
      );
    } catch {
      throw new UnauthorizedException(
        'El token temporal de autenticación ha expirado. Inicia sesión nuevamente.',
      );
    }

    if (payload.type !== 'mfa_pending' || typeof payload.sub !== 'string') {
      throw new UnauthorizedException('Token de autenticación inválido.');
    }

    type AdminTotpRow = {
      id: string;
      email: string;
      totp_secret_cifrado: string;
    };
    const result = await this.db.execute<AdminTotpRow>(
      sql`SELECT id, email, totp_secret_cifrado FROM plataforma_admins WHERE id = ${payload.sub} AND activo = true`,
    );
    const admin = result.rows[0];

    if (!admin) {
      throw new UnauthorizedException('Administrador no encontrado.');
    }

    const isTotpValid = verificarCodigoTotp(
      admin.totp_secret_cifrado,
      codigoTotp,
    );
    if (!isTotpValid) {
      await this.registrarYNotificarAlertaCriticaSuperAdmin(
        'totp_fallido_superadmin',
        `Código 2FA TOTP incorrecto en intento de login para SuperAdmin: ${admin.email}`,
        {
          email: admin.email,
          ip: reqInfo?.ip || 'unknown',
          userAgent: reqInfo?.userAgent || 'unknown',
          timestamp: new Date().toISOString(),
        },
      );
      throw new UnauthorizedException('Código 2FA incorrecto o expirado.');
    }

    // Emisión del JWT oficial con rol superadmin
    const accessToken = this.jwtService.sign(
      {
        sub: admin.id,
        email: admin.email,
        rol: 'superadmin',
        type: 'superadmin_access',
      },
      { expiresIn: '12h' },
    );

    return {
      message: 'Autenticación 2FA exitosa',
      accessToken,
      usuario: {
        id: admin.id,
        email: admin.email,
        rol: 'superadmin',
      },
    };
  }

  /**
   * Obtener Estadísticas Globales vía función SQL SECURITY DEFINER
   */
  async obtenerEstadisticas() {
    type PlatformStatsRow = {
      total_barberias: number | string | null;
      barberias_activas: number | string | null;
      barberias_suspendidas: number | string | null;
      mrr_estimado: number | string | null;
      total_citas_mes: number | string | null;
      total_facturado_mes: number | string | null;
    };
    const result = await this.db.execute<PlatformStatsRow>(
      sql`SELECT * FROM get_platform_stats()`,
    );
    const row = result.rows[0];

    return {
      totalBarberias: Number(row?.total_barberias || 0),
      barberiasActivas: Number(row?.barberias_activas || 0),
      barberiasSuspendidas: Number(row?.barberias_suspendidas || 0),
      mrrEstimado: Number(row?.mrr_estimado || 0),
      mrrEtiqueta: 'MRR Estimado (Basado en planes activos)',
      totalCitasMes: Number(row?.total_citas_mes || 0),
      totalFacturadoMes: Number(row?.total_facturado_mes || 0),
    };
  }

  /**
   * Obtener Resumen de Tenants vía función SQL SECURITY DEFINER
   */
  async listarTenants() {
    type TenantSummaryRow = {
      id: string;
      nombre_comercial: string;
      slug: string;
      plan_suscripcion: string;
      estado_barberia: string;
      bloqueado_por_plataforma: boolean;
      admin_email: string | null;
      admin_nombre: string | null;
      created_at: Date;
      total_empleados: number | string | null;
      total_citas_mes: number | string | null;
      total_facturado_mes: number | string | null;
      trial_termina_en: Date | string | null;
      es_pagante: boolean;
    };
    const result = await this.db.execute<TenantSummaryRow>(
      sql`SELECT * FROM get_all_tenants_summary()`,
    );
    return result.rows.map((row) => ({
      id: row.id,
      nombreComercial: row.nombre_comercial,
      slug: row.slug,
      planSuscripcion: row.plan_suscripcion,
      estadoBarberia: row.estado_barberia,
      bloqueadoPorPlataforma: row.bloqueado_por_plataforma,
      adminEmail: row.admin_email || 'Sin admin',
      adminNombre: row.admin_nombre || 'Sin nombre',
      createdAt: row.created_at,
      totalEmpleados: Number(row.total_empleados || 0),
      totalCitasMes: Number(row.total_citas_mes || 0),
      totalFacturadoMes: Number(row.total_facturado_mes || 0),
      trialTerminaEn: row.trial_termina_en,
      esPagante: row.es_pagante,
      diasRestantesTrial: diasRestantesDeTrial(
        row.trial_termina_en,
        row.es_pagante,
      ),
    }));
  }

  /**
   * Onboarding Asistido: Crear Barbería Manualmente con runInTenantScope
   */
  async crearTenantManual(dto: CreateTenantDto) {
    console.log('crearTenantManual DTO recibido:', dto);
    const [slugExists] = await this.db
      .select({ id: schema.barberias.id })
      .from(schema.barberias)
      .where(eq(schema.barberias.slug, dto.slug))
      .limit(1);

    if (slugExists) {
      throw new BadRequestException('El slug de la barbería ya está en uso.');
    }

    const [emailExists] = await this.db
      .select({ id: schema.usuarios.id })
      .from(schema.usuarios)
      .where(eq(schema.usuarios.email, dto.adminEmail))
      .limit(1);

    if (emailExists) {
      throw new BadRequestException(
        'El correo del administrador ya está en uso.',
      );
    }

    const tenantId = crypto.randomUUID();
    const adminId = crypto.randomUUID();
    const activationToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 72); // 72 horas de vigencia

    const planElegido = dto.planId || 'basico';

    await runInTenantScope(this.db, tenantId, async (tx) => {
      await tx.insert(schema.barberias).values({
        id: tenantId,
        nombreComercial: dto.nombreComercial,
        slug: dto.slug,
        planSuscripcion: planElegido,
        planId: planElegido,
        ...(dto.industria && { industria: dto.industria }),
        ...(dto.terminologiaEmpleado && {
          terminologiaEmpleado: dto.terminologiaEmpleado,
        }),
        ...(dto.terminologiaServicio && {
          terminologiaServicio: dto.terminologiaServicio,
        }),
        ...(dto.terminologiaCliente && {
          terminologiaCliente: dto.terminologiaCliente,
        }),
        configCamposPersonalizados:
          PLANTILLA_CAMPOS_PERSONALIZADOS_POR_INDUSTRIA[dto.industria || ''] ||
          [],
        configWidgetsDestacados:
          PLANTILLA_WIDGETS_POR_INDUSTRIA[dto.industria || ''] ||
          PLANTILLA_WIDGETS_DEFAULT,
        // Onboarding asistido: el tenant nace en prueba igual que por alta pública.
        trialTerminaEn: calcularFinDeTrial(),
      });

      await tx.insert(schema.usuarios).values({
        id: adminId,
        tenantId,
        nombreCompleto: dto.adminNombre,
        email: dto.adminEmail,
        rol: 'admin',
        activo: false,
        tokenActivacion: activationToken,
        tokenExpiraEn: expiresAt,
      });
    });

    await this.auditService.logAction({
      tenantId,
      usuarioId: adminId,
      tablaAfectada: 'barberias',
      accion: 'crear_tenant',
      payloadDespues: {
        nombreComercial: dto.nombreComercial,
        slug: dto.slug,
        adminEmail: dto.adminEmail,
        planId: planElegido,
      },
    });

    return {
      message: 'Barbería creada con éxito en modo Onboarding Asistido.',
      tenantId,
      slug: dto.slug,
      activationToken,
      activationUrl: enlaceActivarAdmin(dto.slug, activationToken),
    };
  }

  /**
   * Enlace de un solo uso para que el dueño ponga una contraseña nueva. No toca
   * la actual; generar otro reemplaza al anterior.
   */
  async generarRecuperacionAdmin(
    tenantId: string,
    superAdmin: { sub: string; email: string },
    meta: { ip: string; userAgent: string },
  ) {
    const token = PREFIJO_RECUPERACION + crypto.randomBytes(32).toString('hex');
    const expiraEn = new Date(Date.now() + HORAS_RECUPERACION * 60 * 60 * 1000);

    const admin = await runInTenantScope(this.db, tenantId, async (tx) => {
      const [fila] = await tx
        .select({
          id: schema.usuarios.id,
          nombreCompleto: schema.usuarios.nombreCompleto,
          email: schema.usuarios.email,
          slug: schema.barberias.slug,
        })
        .from(schema.usuarios)
        .innerJoin(
          schema.barberias,
          eq(schema.barberias.id, schema.usuarios.tenantId),
        )
        .where(
          and(
            eq(schema.usuarios.tenantId, tenantId),
            eq(schema.usuarios.rol, 'admin'),
          ),
        )
        .orderBy(schema.usuarios.createdAt)
        .limit(1);

      if (!fila) {
        throw new NotFoundException('Este negocio no tiene un administrador.');
      }

      await tx
        .update(schema.usuarios)
        .set({ tokenActivacion: token, tokenExpiraEn: expiraEn })
        .where(eq(schema.usuarios.id, fila.id));

      return fila;
    });

    await this.auditService.logAction({
      tenantId,
      usuarioId: admin.id,
      tablaAfectada: 'usuarios',
      registroId: admin.id,
      accion: 'recuperacion_acceso_admin',
      payloadDespues: {
        evento: 'enlace_generado',
        superAdminId: superAdmin.sub,
        superAdminEmail: superAdmin.email,
        expiraEn: expiraEn.toISOString(),
      },
      ipOrigen: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      activationUrl: enlaceActivarAdmin(admin.slug, token),
      expiraEn,
      adminNombre: admin.nombreCompleto,
      adminEmail: admin.email,
    };
  }

  /**
   * Activación Pública del Dueño con Token (alta 72h, recuperación 24h)
   */
  async activarAdminManual(
    dto: ActivateAdminDto,
    meta?: { ip?: string; userAgent?: string },
  ) {
    type ActivationUserRow = {
      id: string;
      tenant_id: string;
      token_expira_en: Date | string | null;
    };
    const result = await this.db.execute<ActivationUserRow>(
      sql`SELECT * FROM auth_get_user_by_activation_token(${dto.token})`,
    );
    const usuario = result.rows[0];

    if (!usuario) {
      throw new NotFoundException(
        'Token de activación inválido o ya utilizado.',
      );
    }

    if (
      usuario.token_expira_en &&
      new Date(usuario.token_expira_en) < new Date()
    ) {
      throw new BadRequestException('El token de activación ha expirado.');
    }

    const hashedPassword = await bcrypt.hash(dto.passwordNueva, 10);

    // El token se consume en el mismo UPDATE: solo vale una vez y solo para admin.
    const activados = await runInTenantScope(this.db, usuario.tenant_id, (tx) =>
      tx
        .update(schema.usuarios)
        .set({
          password: hashedPassword,
          activo: true,
          tokenActivacion: null,
          tokenExpiraEn: null,
        })
        .where(
          and(
            eq(schema.usuarios.id, usuario.id),
            eq(schema.usuarios.tokenActivacion, dto.token),
            eq(schema.usuarios.rol, 'admin'),
          ),
        )
        .returning({ id: schema.usuarios.id }),
    );

    if (activados.length === 0) {
      throw new NotFoundException(
        'Token de activación inválido o ya utilizado.',
      );
    }

    if (dto.token.startsWith(PREFIJO_RECUPERACION)) {
      await this.auditService.logAction({
        tenantId: usuario.tenant_id,
        usuarioId: usuario.id,
        tablaAfectada: 'usuarios',
        registroId: usuario.id,
        accion: 'recuperacion_acceso_admin',
        payloadDespues: { evento: 'enlace_usado' },
        ipOrigen: meta?.ip,
        userAgent: meta?.userAgent,
      });
    }

    return {
      message:
        'Cuenta activada exitosamente. Ya puedes iniciar sesión con tus credenciales.',
    };
  }

  /**
   * Inspección de Detalle por Tenant usando runInTenantScope
   */
  async obtenerDetalleTenant(tenantId: string) {
    return await runInTenantScope(this.db, tenantId, async (tx) => {
      const [barberia] = await tx
        .select()
        .from(schema.barberias)
        .where(eq(schema.barberias.id, tenantId))
        .limit(1);

      if (!barberia) throw new NotFoundException('Barbería no encontrada.');

      const staff = await tx
        .select({
          id: schema.usuarios.id,
          nombreCompleto: schema.usuarios.nombreCompleto,
          email: schema.usuarios.email,
          rol: schema.usuarios.rol,
          activo: schema.usuarios.activo,
        })
        .from(schema.usuarios)
        .where(eq(schema.usuarios.tenantId, tenantId));

      const [whatsapp] = await tx
        .select()
        .from(schema.whatsappConfig)
        .where(eq(schema.whatsappConfig.tenantId, tenantId))
        .limit(1);

      const [citasStats] = await tx
        .select({
          total: sql<number>`count(*)`,
          completadas: sql<number>`count(*) filter (where ${schema.citas.estado} = 'completada')`,
          canceladas: sql<number>`count(*) filter (where ${schema.citas.estado} = 'cancelada')`,
        })
        .from(schema.citas)
        .where(eq(schema.citas.tenantId, tenantId));

      const [montoFacturado] = await tx
        .select({
          total: sql<number>`coalesce(sum(${schema.transacciones.totalFacturado}), 0)`,
        })
        .from(schema.transacciones)
        .where(eq(schema.transacciones.tenantId, tenantId));

      const logsAudit = await tx
        .select()
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.tenantId, tenantId))
        .orderBy(desc(schema.auditLogs.createdAt))
        .limit(50);

      return {
        barberia,
        staff,
        whatsappConfig: whatsapp || { estado: 'desconectado' },
        metricas: {
          totalCitas: Number(citasStats?.total || 0),
          citasCompletadas: Number(citasStats?.completadas || 0),
          citasCanceladas: Number(citasStats?.canceladas || 0),
          totalFacturado: Number(montoFacturado?.total || 0),
        },
        auditLogs: logsAudit,
      };
    });
  }

  /**
   * Impersonation ("Login as Tenant"): emite un JWT de corta duración con la
   * identidad del admin real del tenant, para que Soporte pueda operar la
   * cuenta sin conocer su contraseña. El token es indistinguible de un login
   * admin real para RLS/TenantInterceptor (misma forma: sub/tenantId/rol) —
   * solo lleva claims extra (imp/impBy/impByEmail) que JwtStrategy propaga a
   * request.user para que el frontend pueda mostrar el aviso permanente.
   */
  async impersonarTenant(
    tenantId: string,
    superAdmin: { sub: string; email: string },
    meta: { ip: string; userAgent: string },
  ) {
    const adminUser = await runInTenantScope(this.db, tenantId, async (tx) => {
      const [barberia] = await tx
        .select({
          slug: schema.barberias.slug,
          nombreComercial: schema.barberias.nombreComercial,
        })
        .from(schema.barberias)
        .where(eq(schema.barberias.id, tenantId))
        .limit(1);

      if (!barberia) throw new NotFoundException('Negocio no encontrado.');

      const [admin] = await tx
        .select({
          id: schema.usuarios.id,
          nombreCompleto: schema.usuarios.nombreCompleto,
          rol: schema.usuarios.rol,
        })
        .from(schema.usuarios)
        .where(
          and(
            eq(schema.usuarios.tenantId, tenantId),
            eq(schema.usuarios.rol, 'admin'),
            eq(schema.usuarios.activo, true),
          ),
        )
        .limit(1);

      if (!admin)
        throw new NotFoundException(
          'Este negocio no tiene un administrador activo para impersonar.',
        );

      return {
        ...admin,
        slug: barberia.slug,
        nombreComercial: barberia.nombreComercial,
      };
    });

    const payload = {
      sub: adminUser.id,
      tenantId,
      rol: adminUser.rol,
      imp: true,
      impBy: superAdmin.sub,
      impByEmail: superAdmin.email,
    };

    const accessToken = this.jwtService.sign(payload, { expiresIn: '30m' });

    // El registro queda en usuarios.id del admin impersonado (satisface el FK de
    // audit_logs.usuario_id) — la identidad del SuperAdmin que lo disparó vive en
    // el payload jsonb, no hay FK a plataforma_admins en esta tabla.
    await this.auditService.logAction({
      tenantId,
      usuarioId: adminUser.id,
      tablaAfectada: 'usuarios',
      registroId: adminUser.id,
      accion: 'impersonacion',
      payloadDespues: {
        superAdminId: superAdmin.sub,
        superAdminEmail: superAdmin.email,
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
      ipOrigen: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      message: `Sesión de impersonación iniciada para ${adminUser.nombreCompleto} (${adminUser.nombreComercial}).`,
      accessToken,
      tenantSlug: adminUser.slug,
      usuario: {
        id: adminUser.id,
        nombreCompleto: adminUser.nombreCompleto,
        rol: adminUser.rol,
      },
      superAdminEmail: superAdmin.email,
    };
  }

  /**
   * Cambiar Estado de Suscripción con Audit Log
   */
  async cambiarEstadoTenant(
    tenantId: string,
    estado: 'activo' | 'suspendido_pago' | 'cancelado',
  ) {
    if (!['activo', 'suspendido_pago', 'cancelado'].includes(estado)) {
      throw new BadRequestException('Estado de suscripción inválido.');
    }

    return await runInTenantScope(this.db, tenantId, async (tx) => {
      const [anterior] = await tx
        .select({ estado: schema.barberias.estado })
        .from(schema.barberias)
        .where(eq(schema.barberias.id, tenantId));

      const [barberia] = await tx
        .update(schema.barberias)
        .set({ estado })
        .where(eq(schema.barberias.id, tenantId))
        .returning();

      if (!barberia) throw new NotFoundException('Barbería no encontrada.');

      await this.auditService.logAction({
        tenantId,
        tablaAfectada: 'barberias',
        accion: 'cambiar_estado_tenant',
        payloadAntes: { estado: anterior?.estado },
        payloadDespues: { estado },
      });

      return barberia;
    });
  }

  /**
   * Cambiar Plan de Suscripción con Audit Log
   */
  async cambiarPlanTenant(
    tenantId: string,
    plan: 'independiente' | 'basico' | 'pro' | 'premium',
  ) {
    if (!['independiente', 'basico', 'pro', 'premium'].includes(plan)) {
      throw new BadRequestException('Plan de suscripción inválido.');
    }

    return await runInTenantScope(this.db, tenantId, async (tx) => {
      const [anterior] = await tx
        .select({
          planId: schema.barberias.planId,
          planSuscripcion: schema.barberias.planSuscripcion,
        })
        .from(schema.barberias)
        .where(eq(schema.barberias.id, tenantId));

      const [barberia] = await tx
        .update(schema.barberias)
        .set({ planSuscripcion: plan, planId: plan })
        .where(eq(schema.barberias.id, tenantId))
        .returning();

      if (!barberia) throw new NotFoundException('Barbería no encontrada.');

      await this.auditService.logAction({
        tenantId,
        tablaAfectada: 'barberias',
        accion: 'cambiar_plan_tenant',
        payloadAntes: { planId: anterior?.planId },
        payloadDespues: { planId: plan },
      });

      return barberia;
    });
  }

  /**
   * Catálogo de planes activos, ordenado por precio.
   *
   * Existe para que la consola SuperAdmin no tenga que hardcodear nombres y precios:
   * ya se desincronizaron una vez (los selectores mostraban $29 y $79 cuando la tabla
   * y Estrategia_Precios.md decían otra cosa, y el plan `pro` no aparecía). Con esto,
   * agregar o repreciar un plan es una fila en `planes`.
   *
   * `planes` es catálogo de plataforma: no tiene RLS ni tenant_id, así que se lee
   * directo del pool sin runInTenantScope.
   */
  async listarPlanes() {
    return await this.db
      .select({
        id: schema.planes.id,
        nombre: schema.planes.nombre,
        precioMensual: schema.planes.precioMensual,
        limiteEmpleados: schema.planes.limiteEmpleados,
      })
      .from(schema.planes)
      .where(eq(schema.planes.activo, true))
      .orderBy(schema.planes.precioMensual);
  }

  /**
   * Marcar un tenant como pagante (o devolverlo a prueba) con Audit Log.
   *
   * Es el paso de conversión: el negocio pagó la primera mensualidad (más el fee de
   * instalación, ver Estrategia_Precios.md §4) y deja de estar en prueba. Mientras
   * `esPagante` sea false, el job diario lo suspende al vencerse `trialTerminaEn`.
   *
   * Marcar como pagante también reactiva al tenant si había quedado en
   * `suspendido_pago`: si no, alguien tendría que acordarse de tocar dos endpoints
   * distintos para cobrar y reactivar, y el negocio quedaría bloqueado ya habiendo pagado.
   */
  async marcarComoPagante(tenantId: string, pagante: boolean) {
    return await runInTenantScope(this.db, tenantId, async (tx) => {
      const [anterior] = await tx
        .select({
          esPagante: schema.barberias.esPagante,
          estado: schema.barberias.estado,
        })
        .from(schema.barberias)
        .where(eq(schema.barberias.id, tenantId));

      if (!anterior) throw new NotFoundException('Negocio no encontrado.');

      const reactivar = pagante && anterior.estado === 'suspendido_pago';

      const [barberia] = await tx
        .update(schema.barberias)
        .set({
          esPagante: pagante,
          ...(reactivar && { estado: 'activo' as const }),
        })
        .where(eq(schema.barberias.id, tenantId))
        .returning();

      await this.auditService.logAction({
        tenantId,
        tablaAfectada: 'barberias',
        accion: 'marcar_pagante',
        payloadAntes: {
          esPagante: anterior.esPagante,
          estado: anterior.estado,
        },
        payloadDespues: {
          esPagante: pagante,
          ...(reactivar && { estado: 'activo' }),
        },
      });

      return barberia;
    });
  }

  /**
   * Toggle Kill-Switch Preventivo de Plataforma con Audit Log
   */
  async toggleKillSwitchPlatform(tenantId: string, bloqueado: boolean) {
    return await runInTenantScope(this.db, tenantId, async (tx) => {
      const [anterior] = await tx
        .select({
          bloqueadoPorPlataforma: schema.barberias.bloqueadoPorPlataforma,
        })
        .from(schema.barberias)
        .where(eq(schema.barberias.id, tenantId));

      const [barberia] = await tx
        .update(schema.barberias)
        .set({ bloqueadoPorPlataforma: bloqueado })
        .where(eq(schema.barberias.id, tenantId))
        .returning();

      if (!barberia) throw new NotFoundException('Barbería no encontrada.');

      await this.auditService.logAction({
        tenantId,
        tablaAfectada: 'barberias',
        accion: 'kill_switch_plataforma',
        payloadAntes: {
          bloqueadoPorPlataforma: anterior?.bloqueadoPorPlataforma,
        },
        payloadDespues: { bloqueadoPorPlataforma: bloqueado },
      });

      return barberia;
    });
  }

  /**
   * Obtener Métricas Avanzadas de Negocio y Barberías en Riesgo
   */
  async obtenerMetricasNegocio() {
    type BarberiaEnRiesgoRaw = {
      id: string;
      nombreComercial: string;
      slug: string;
      estado: string;
      estadoWhatsapp: string | null;
      motivoRiesgo: string[] | string | null;
      ultimaCitaAt: Date | string | null;
    };
    type PlanDistribucionRaw = {
      planId: string;
      nombre: string;
      cantidad: number | string;
    };
    type BusinessMetricsRow = {
      barberias_nuevas_mes: number | string | null;
      barberias_nuevas_semana: number | string | null;
      canceladas_mes: number | string | null;
      plan_basico_count: number | string | null;
      plan_premium_count: number | string | null;
      distribucion_planes?: PlanDistribucionRaw[] | null;
      barberias_en_riesgo: BarberiaEnRiesgoRaw[] | null;
    };
    const result = await this.db.execute<BusinessMetricsRow>(
      sql`SELECT * FROM get_platform_business_metrics()`,
    );
    const row = result.rows[0];
    if (!row) return null;
    const barberiasBasico = Number(row.plan_basico_count || 0);
    const barberiasPremium = Number(row.plan_premium_count || 0);
    const distribucionPlanes = Array.isArray(row.distribucion_planes)
      ? row.distribucion_planes.map((plan) => ({
          planId: plan.planId,
          nombre: plan.nombre,
          cantidad: Number(plan.cantidad || 0),
        }))
      : [
          { planId: 'basico', nombre: 'Básico', cantidad: barberiasBasico },
          { planId: 'premium', nombre: 'Premium', cantidad: barberiasPremium },
        ];
    return {
      nuevasMes: Number(row.barberias_nuevas_mes || 0),
      nuevasSemana: Number(row.barberias_nuevas_semana || 0),
      canceladasMes: Number(row.canceladas_mes || 0),
      barberiasBasico,
      barberiasPremium,
      distribucionPlanes,
      barberiasEnRiesgo: (row.barberias_en_riesgo || []).map((b) => ({
        id: b.id,
        nombreComercial: b.nombreComercial,
        slug: b.slug,
        estadoBarberia: b.estado,
        whatsappConectado: b.estadoWhatsapp === 'conectado',
        motivos: Array.isArray(b.motivoRiesgo)
          ? b.motivoRiesgo
          : [b.motivoRiesgo || 'Inactividad'],
        ultimaCitaFecha: b.ultimaCitaAt,
      })),
    };
  }

  /**
   * Obtener Lista de Alertas de Seguridad de la Plataforma
   */
  async obtenerAlertasSeguridad(atendida?: boolean) {
    if (typeof atendida === 'boolean') {
      return await this.db
        .select()
        .from(schema.alertasSeguridad)
        .where(eq(schema.alertasSeguridad.atendida, atendida))
        .orderBy(desc(schema.alertasSeguridad.createdAt));
    }

    return await this.db
      .select()
      .from(schema.alertasSeguridad)
      .orderBy(desc(schema.alertasSeguridad.createdAt));
  }

  /**
   * Marcar Alerta de Seguridad como Atendida
   */
  async marcarAlertaAtendida(id: string) {
    const [alerta] = await this.db
      .update(schema.alertasSeguridad)
      .set({ atendida: true })
      .where(eq(schema.alertasSeguridad.id, id))
      .returning();

    if (!alerta) {
      throw new NotFoundException('Alerta de seguridad no encontrada.');
    }

    return alerta;
  }
}
