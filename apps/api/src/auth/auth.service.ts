import {
  Inject,
  Injectable,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { calcularFinDeTrial } from '../common/constants/suscripcion.constants';
import { eq, and, inArray, sql } from 'drizzle-orm';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { RegisterBarberiaDto } from './dto/register-barberia.dto';
import { LoginAdminDto } from './dto/login-admin.dto';
import { LoginStaffDto } from './dto/login-staff.dto';
import { runInTenantScope } from '../database/tenant/tenant.utils';
import { TenantContext } from '../database/tenant/tenant-context';
import type {
  AuthUser,
  RequestUser,
} from '../common/types/authenticated-request.type';
import {
  huellaCredencial,
  revocarSesion,
  SESION_INACTIVIDAD_SEG,
  SESION_MAXIMA_SEG,
} from './sesion';

const MENSAJE_BLOQUEO_PLATAFORMA =
  'Esta cuenta ha sido bloqueada preventivamente por la plataforma por razones de seguridad. Contacta a soporte.';

@Injectable()
export class AuthService {
  private failedAttempts = new Map<
    string,
    { count: number; lockUntil: number }
  >();

  constructor(
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async registerBarberia(dto: RegisterBarberiaDto) {
    const resultSlug = await this.db.execute(
      sql`SELECT id FROM auth_get_tenant_by_slug(${dto.slug})`,
    );
    if (resultSlug.rows.length > 0) {
      throw new BadRequestException('El slug ya está en uso.');
    }

    // SECURITY DEFINER to check if email is used
    const resultAdmin = await this.db.execute(
      sql`SELECT id FROM auth_get_user_by_email(${dto.adminEmail})`,
    );
    if (resultAdmin.rows.length > 0) {
      throw new BadRequestException(
        'El email del administrador ya está en uso.',
      );
    }

    const tenantId = crypto.randomUUID();
    const adminId = crypto.randomUUID();
    const hashedPassword = await bcrypt.hash(dto.adminPassword, 10);

    await this.db.transaction(async (tx) => {
      // Solución al problema del huevo y la gallina con el RLS
      await tx.execute(
        sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`,
      );

      await tx.insert(schema.barberias).values({
        id: tenantId,
        nombreComercial: dto.nombreComercial,
        slug: dto.slug,
        // Arranca en prueba gratis, sin tarjeta (Estrategia_Precios.md §2). `esPagante`
        // queda en false hasta que el negocio efectivamente pague; el job de
        // suscripciones suspende al vencimiento si sigue sin pagar.
        trialTerminaEn: calcularFinDeTrial(),
      });

      await tx.insert(schema.usuarios).values({
        id: adminId,
        tenantId: tenantId,
        nombreCompleto: dto.adminNombreCompleto,
        email: dto.adminEmail,
        password: hashedPassword,
        rol: 'admin',
      });
    });

    return {
      message: 'Barbería y administrador creados exitosamente',
      tenantId,
    };
  }

  private ensureNotLockedOut(
    key: string,
  ): { count: number; lockUntil: number } | undefined {
    const record = this.failedAttempts.get(key);
    if (record && record.lockUntil > Date.now()) {
      const seconds = Math.ceil((record.lockUntil - Date.now()) / 1000);
      throw new ForbiddenException(
        `Demasiados intentos. Intenta de nuevo en ${seconds}s.`,
      );
    }
    return record;
  }

  private registerFailedAttempt(
    key: string,
    record?: { count: number; lockUntil: number },
  ): void {
    const count = (record?.count || 0) + 1;
    let lockUntil = 0;

    if (count >= 5) {
      if (count === 5)
        lockUntil = Date.now() + 30 * 1000; // 30s
      else if (count === 6)
        lockUntil = Date.now() + 2 * 60 * 1000; // 2m
      else lockUntil = Date.now() + 5 * 60 * 1000; // 5m
    }

    this.failedAttempts.set(key, { count, lockUntil });
  }

  private firmarSesion(
    identidad: { sub: string; tenantId: string; rol: string },
    hashCredencial: string,
  ): string {
    return this.jwtService.sign(
      {
        ...identidad,
        ini: Math.floor(Date.now() / 1000),
        sid: crypto.randomUUID(),
        cv: huellaCredencial(this.configService, hashCredencial),
      },
      { expiresIn: SESION_INACTIVIDAD_SEG },
    );
  }

  async loginAdmin(dto: LoginAdminDto) {
    const requestedSlug = dto.slug?.trim();
    const lockKey = `admin:${requestedSlug || '*'}:${dto.email.trim().toLowerCase()}`;
    const lockRecord = this.ensureNotLockedOut(lockKey);

    let expectedTenantId: string | null = null;
    if (dto.slug !== undefined) {
      if (!requestedSlug) {
        this.registerFailedAttempt(lockKey, lockRecord);
        throw new UnauthorizedException('Credenciales inválidas.');
      }

      type TenantBySlugRow = { id: string; estado: string };
      const slugResult = await this.db.execute<TenantBySlugRow>(
        sql`SELECT id, estado FROM auth_get_tenant_by_slug(${requestedSlug})`,
      );
      const targetTenant = slugResult.rows[0];
      if (!targetTenant) {
        this.registerFailedAttempt(lockKey, lockRecord);
        throw new UnauthorizedException('Credenciales inválidas.');
      }
      expectedTenantId = targetTenant.id;
    }

    type AuthUserByEmailRow = {
      id: string;
      tenant_id: string;
      password: string | null;
      activo: boolean;
      rol: string;
      nombre_completo: string | null;
    };
    const result = await this.db.execute<AuthUserByEmailRow>(
      sql`SELECT * FROM auth_get_user_by_email(${dto.email})`,
    );
    const adminRow = result.rows[0];

    if (
      !adminRow ||
      adminRow.rol !== 'admin' ||
      (expectedTenantId && adminRow.tenant_id !== expectedTenantId)
    ) {
      this.registerFailedAttempt(lockKey, lockRecord);
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    const admin = {
      id: adminRow.id,
      tenantId: adminRow.tenant_id,
      password: adminRow.password,
      activo: adminRow.activo,
      rol: adminRow.rol,
    };

    if (!admin.password || !admin.activo) {
      this.registerFailedAttempt(lockKey, lockRecord);
      throw new UnauthorizedException(
        'Credenciales inválidas o cuenta no activada.',
      );
    }

    const passwordMatches = await bcrypt.compare(dto.password, admin.password);
    if (!passwordMatches) {
      this.registerFailedAttempt(lockKey, lockRecord);
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    // Checking if the tenant is active & not blocked by platform
    type TenantEstadoRow = {
      slug?: string;
      estado: string;
      bloqueado_por_plataforma: boolean;
    };
    const resultTenant = await runInTenantScope(
      this.db,
      admin.tenantId,
      async (tx) => {
        return await tx.execute<TenantEstadoRow>(
          sql`SELECT slug, estado, bloqueado_por_plataforma FROM barberias WHERE id = ${admin.tenantId}`,
        );
      },
    );

    const tenantRow = resultTenant.rows[0];
    if (tenantRow) {
      if (tenantRow.bloqueado_por_plataforma) {
        throw new ForbiddenException(MENSAJE_BLOQUEO_PLATAFORMA);
      }
      if (tenantRow.estado === 'suspendido_pago') {
        throw new ForbiddenException(
          'La suscripción de la barbería está suspendida por falta de pago. Contacta a soporte.',
        );
      }
      if (tenantRow.estado !== 'activo') {
        throw new ForbiddenException(
          'La suscripción de la barbería está inactiva.',
        );
      }
    }

    this.failedAttempts.delete(lockKey);

    return {
      accessToken: this.firmarSesion(
        { sub: admin.id, tenantId: admin.tenantId, rol: admin.rol },
        admin.password,
      ),
      tenantSlug: tenantRow?.slug ?? requestedSlug,
      usuario: {
        id: admin.id,
        nombreCompleto: adminRow.nombre_completo || 'Administrador (Dueño)',
        rol: admin.rol,
      },
    };
  }

  async getStaffForLogin(slug: string) {
    type TenantBySlugRow = { id: string; estado: string };
    const result = await this.db.execute<TenantBySlugRow>(
      sql`SELECT id, estado FROM auth_get_tenant_by_slug(${slug})`,
    );
    const barberia = result.rows[0];

    if (!barberia) {
      throw new UnauthorizedException('Barbería no encontrada.');
    }

    if (barberia.estado !== 'activo') {
      throw new ForbiddenException(
        'La suscripción de la barbería está inactiva.',
      );
    }

    const staffMembers = await runInTenantScope(
      this.db,
      barberia.id,
      async (tx) => {
        return await tx.query.usuarios.findMany({
          where: and(
            eq(schema.usuarios.tenantId, barberia.id),
            inArray(schema.usuarios.rol, ['empleado', 'recepcion', 'admin']),
            eq(schema.usuarios.activo, true),
          ),
          columns: {
            id: true,
            nombreCompleto: true,
            rol: true,
            recibeReservas: true,
          },
        });
      },
    );

    return staffMembers;
  }

  async loginStaff(dto: LoginStaffDto) {
    const key = `${dto.slug}:${dto.userId}`;
    const record = this.ensureNotLockedOut(key);

    type TenantBySlugRow = { id: string; estado: string };
    const result = await this.db.execute<TenantBySlugRow>(
      sql`SELECT id, estado FROM auth_get_tenant_by_slug(${dto.slug})`,
    );
    const barberia = result.rows[0];

    if (!barberia) {
      throw new UnauthorizedException('Barbería no encontrada.');
    }

    if (barberia.estado !== 'activo') {
      throw new ForbiddenException(
        'La suscripción de la barbería está inactiva.',
      );
    }

    const matchedStaffArray = await runInTenantScope(
      this.db,
      barberia.id,
      async (tx) => {
        return await tx.query.usuarios.findMany({
          where: and(
            eq(schema.usuarios.tenantId, barberia.id),
            eq(schema.usuarios.id, dto.userId),
            inArray(schema.usuarios.rol, ['empleado', 'recepcion']),
          ),
          columns: {
            id: true,
            tenantId: true,
            nombreCompleto: true,
            rol: true,
            pinAcceso: true,
            activo: true,
          },
        });
      },
    );

    const matchedStaff = matchedStaffArray[0];

    if (!matchedStaff || !matchedStaff.pinAcceso) {
      throw new UnauthorizedException('Usuario o PIN inválido.');
    }

    const isMatch = await bcrypt.compare(dto.pin, matchedStaff.pinAcceso);
    if (!isMatch) {
      this.registerFailedAttempt(key, record);
      throw new UnauthorizedException('Usuario o PIN inválido.');
    }

    if (!matchedStaff.activo) {
      throw new ForbiddenException(
        'Esta cuenta está suspendida. Contacta al administrador local.',
      );
    }

    // Después de validar el PIN: quien falla no se entera del estado del negocio.
    const resultTenant = await runInTenantScope(this.db, barberia.id, (tx) =>
      tx.execute<{ bloqueado_por_plataforma: boolean }>(
        sql`SELECT bloqueado_por_plataforma FROM barberias WHERE id = ${barberia.id}`,
      ),
    );
    if (resultTenant.rows[0]?.bloqueado_por_plataforma) {
      throw new ForbiddenException(MENSAJE_BLOQUEO_PLATAFORMA);
    }

    // Login exitoso, limpiamos los intentos
    this.failedAttempts.delete(key);

    return {
      accessToken: this.firmarSesion(
        {
          sub: matchedStaff.id,
          tenantId: matchedStaff.tenantId,
          rol: matchedStaff.rol,
        },
        matchedStaff.pinAcceso,
      ),
      usuario: {
        id: matchedStaff.id,
        nombreCompleto: matchedStaff.nombreCompleto,
        rol: matchedStaff.rol,
      },
    };
  }

  /**
   * Reemite el token de una sesión en uso, sin pasar nunca del tope de 12 h desde
   * el login. La impersonación (y los tokens sin datos de sesión) no se renueva.
   */
  async renovarSesion(user: AuthUser) {
    const { sesion } = user;
    if (!sesion || user.imp) {
      throw new ForbiddenException('Esta sesión no se puede renovar.');
    }

    const [barberia] = await TenantContext.getDb()
      .select({
        estado: schema.barberias.estado,
        bloqueadoPorPlataforma: schema.barberias.bloqueadoPorPlataforma,
      })
      .from(schema.barberias)
      .where(eq(schema.barberias.id, user.tenantId))
      .limit(1);

    if (
      !barberia ||
      barberia.bloqueadoPorPlataforma ||
      barberia.estado !== 'activo'
    ) {
      throw new ForbiddenException('El negocio no está disponible.');
    }

    const restante =
      sesion.ini + SESION_MAXIMA_SEG - Math.floor(Date.now() / 1000);
    if (restante <= 0) {
      throw new UnauthorizedException('La sesión venció.');
    }

    const accessToken = this.jwtService.sign(
      {
        sub: user.userId,
        tenantId: user.tenantId,
        rol: user.rol,
        ...sesion,
      },
      { expiresIn: Math.min(SESION_INACTIVIDAD_SEG, restante) },
    );
    return { accessToken, maxAgeMs: restante * 1000 };
  }

  /** Revoca la sesión del token recibido, para que una renovación en vuelo no la reviva. */
  cerrarSesion(token: unknown): void {
    if (typeof token !== 'string') return;
    try {
      const { sid } = this.jwtService.verify<{ sid?: unknown }>(token);
      if (typeof sid === 'string') revocarSesion(sid);
    } catch {
      // Token vencido o ajeno: no hay sesión que revocar.
    }
  }

  /**
   * Devuelve la identidad de la sesión enriquecida con el `tenantSlug` del negocio
   * al que pertenece el JWT (leyendo vía `TenantContext.getDb()`, bajo RLS).
   * Para superadmin sin tenantId devuelve `user` tal cual sin exigir TenantContext.
   */
  async getMe(user: RequestUser) {
    if (!user.tenantId) {
      return user;
    }

    const db = TenantContext.getDb();
    const [barberia] = await db
      .select({ slug: schema.barberias.slug })
      .from(schema.barberias)
      .where(eq(schema.barberias.id, user.tenantId))
      .limit(1);

    if (!barberia) {
      throw new UnauthorizedException('Negocio de la sesión no encontrado.');
    }

    let nombreCompleto: string | undefined;
    if (user.userId) {
      const [usuario] = await db
        .select({ nombreCompleto: schema.usuarios.nombreCompleto })
        .from(schema.usuarios)
        .where(eq(schema.usuarios.id, user.userId))
        .limit(1);
      nombreCompleto = usuario?.nombreCompleto;
    }

    // Los datos internos de la sesión (ini, sid, cv) no salen al cliente.
    const publico = { ...user };
    delete publico.sesion;

    return {
      ...publico,
      tenantSlug: barberia.slug,
      ...(nombreCompleto ? { nombreCompleto } : {}),
    };
  }
}
