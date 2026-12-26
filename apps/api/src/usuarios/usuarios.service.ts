import {
  Inject,
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { eq, and, inArray, sql } from 'drizzle-orm';
import * as crypto from 'crypto';
import * as bcrypt from 'bcrypt';
import { InviteStaffDto } from './dto/invite-staff.dto';
import { ActivateStaffDto } from './dto/activate-staff.dto';
import { TenantContext } from '../database/tenant/tenant-context';
import { AuditService } from '../audit/audit.service';
import { tieneHorarioActivoEfectivo } from '../horarios/horario-efectivo.util';
import { rutaLogoArchivo, sanearLogo } from './logo-imagen.util';

const USUARIO_PUBLIC_COLUMNS = {
  id: true,
  tenantId: true,
  nombreCompleto: true,
  email: true,
  rol: true,
  porcentajeComision: true,
  porcentajeComisionProducto: true,
  activo: true,
  recibeReservas: true,
  registroProfesional: true,
  createdAt: true,
} as const;

@Injectable()
export class UsuariosService {
  constructor(
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
    private readonly auditService: AuditService,
  ) {}

  async inviteStaff(dto: InviteStaffDto, tenantId: string) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 48); // 48 horas de vigencia

    const txDb = TenantContext.getDb();

    // 1. Obtener plan actual y su límite de empleados
    const [barberia] = await txDb
      .select({ planId: schema.barberias.planId })
      .from(schema.barberias)
      .where(eq(schema.barberias.id, tenantId))
      .limit(1);

    const planId = barberia?.planId || 'basico';
    const [plan] = await this.db
      .select({ limiteEmpleados: schema.planes.limiteEmpleados })
      .from(schema.planes)
      .where(eq(schema.planes.id, planId))
      .limit(1);

    const limiteMaximo = plan?.limiteEmpleados || 3;

    // 2. Contar empleados de este tenant
    const resultCount = await txDb
      .select({ count: sql<number>`count(*)` })
      .from(schema.usuarios)
      .where(
        and(
          eq(schema.usuarios.tenantId, tenantId),
          eq(schema.usuarios.rol, 'empleado'),
        ),
      );

    const totalActual = Number(resultCount[0]?.count || 0);

    if (totalActual >= limiteMaximo) {
      throw new BadRequestException(
        `Has alcanzado el límite de ${limiteMaximo} empleados de tu plan actual (${planId.toUpperCase()}). Actualiza tu plan para agregar más personal.`,
      );
    }

    const [nuevoUsuario] = await txDb
      .insert(schema.usuarios)
      .values({
        tenantId,
        nombreCompleto: dto.nombreCompleto,
        rol: dto.rol,
        porcentajeComision: dto.porcentajeComision
          ? dto.porcentajeComision.toString()
          : null,
        porcentajeComisionProducto: dto.porcentajeComisionProducto
          ? dto.porcentajeComisionProducto.toString()
          : null,
        tokenActivacion: token,
        tokenExpiraEn: expiresAt,
        activo: false, // Inactivo hasta que establezca el PIN
      })
      .returning({
        id: schema.usuarios.id,
        token: schema.usuarios.tokenActivacion,
      });

    return {
      message: 'Invitación generada con éxito.',
      activationToken: nuevoUsuario.token,
    };
  }

  async toggleKillSwitch(
    tenantId: string,
    adminId: string,
    activo: boolean,
    ipOrigen?: string,
    userAgent?: string,
  ) {
    // El tenantId del admin que ejecuta esto ya está forzado por el interceptor RLS.
    // Solo permitimos modificar el propio tenant.
    const txDb = TenantContext.getDb();

    // Obtenemos el estado anterior
    const [barberiaActual] = await txDb
      .select({ killSwitchActivo: schema.barberias.killSwitchActivo })
      .from(schema.barberias)
      .where(eq(schema.barberias.id, tenantId));

    if (!barberiaActual) {
      throw new NotFoundException('Negocio no encontrado.');
    }

    if (barberiaActual.killSwitchActivo === activo) {
      return {
        message: `El Kill Switch ya se encuentra ${activo ? 'activado' : 'desactivado'}.`,
      };
    }

    await txDb
      .update(schema.barberias)
      .set({ killSwitchActivo: activo })
      .where(eq(schema.barberias.id, tenantId));

    await this.auditService.logAction({
      tenantId,
      usuarioId: adminId,
      tablaAfectada: 'barberias',
      registroId: tenantId,
      accion: 'kill_switch',
      payloadAntes: { killSwitchActivo: barberiaActual.killSwitchActivo },
      payloadDespues: { killSwitchActivo: activo },
      ipOrigen,
      userAgent,
    });

    return {
      message: `El Kill Switch ha sido ${activo ? 'ACTIVADO. Todas las mutaciones están bloqueadas.' : 'DESACTIVADO. Sistema operando normalmente.'}`,
      killSwitchActivo: activo,
    };
  }

  async obtenerIdentidad(tenantId: string) {
    const txDb = TenantContext.getDb();
    const [barberia] = await txDb
      .select({
        nombreComercial: schema.barberias.nombreComercial,
        ruc: schema.barberias.ruc,
        telefonoNegocio: schema.barberias.telefonoNegocio,
        direccion: schema.barberias.direccion,
        colorPrimario: schema.barberias.colorPrimario,
        logoUrl: schema.barberias.logoUrl,
        slug: schema.barberias.slug,
      })
      .from(schema.barberias)
      .where(eq(schema.barberias.id, tenantId));

    if (!barberia) {
      throw new NotFoundException('Negocio no encontrado.');
    }

    // `logoUrl` sigue siendo el enlace externo tal como se guardó; el archivo
    // subido (que tiene prioridad al mostrarse) llega aparte, ya versionado.
    const { slug, ...identidad } = barberia;
    return {
      ...identidad,
      logoArchivoUrl: await this.rutaLogoArchivoActual(tenantId, slug),
    };
  }

  private async rutaLogoArchivoActual(
    tenantId: string,
    slug: string,
  ): Promise<string | null> {
    const txDb = TenantContext.getDb();
    const [logo] = await txDb
      .select({ actualizadoAt: schema.barberiasLogos.actualizadoAt })
      .from(schema.barberiasLogos)
      .where(eq(schema.barberiasLogos.tenantId, tenantId))
      .limit(1);
    return logo ? rutaLogoArchivo(slug, logo.actualizadoAt) : null;
  }

  /** Guarda (o reemplaza) el logo subido como archivo; solo JPEG/PNG saneados. */
  async guardarLogo(
    tenantId: string,
    adminId: string,
    archivo: Buffer | undefined,
    ipOrigen?: string,
    userAgent?: string,
  ): Promise<{ logoArchivoUrl: string }> {
    if (!archivo || archivo.length === 0) {
      throw new BadRequestException(
        'Debes adjuntar una imagen PNG o JPG en el campo "file".',
      );
    }
    const { imagen, tipo } = sanearLogo(archivo);
    const txDb = TenantContext.getDb();

    const [barberia] = await txDb
      .select({ slug: schema.barberias.slug })
      .from(schema.barberias)
      .where(eq(schema.barberias.id, tenantId));
    if (!barberia) throw new NotFoundException('Negocio no encontrado.');

    const ahora = new Date();
    await txDb
      .insert(schema.barberiasLogos)
      .values({
        tenantId,
        imagen,
        tipo,
        subidoPor: adminId,
        actualizadoAt: ahora,
      })
      .onConflictDoUpdate({
        target: schema.barberiasLogos.tenantId,
        set: { imagen, tipo, subidoPor: adminId, actualizadoAt: ahora },
      });

    await this.auditService.logAction({
      tenantId,
      usuarioId: adminId,
      tablaAfectada: 'barberias',
      registroId: tenantId,
      accion: 'actualizar_identidad',
      payloadDespues: { logoArchivo: 'subido', tipo, bytes: imagen.length },
      ipOrigen,
      userAgent,
    });

    return { logoArchivoUrl: rutaLogoArchivo(barberia.slug, ahora) };
  }

  async quitarLogo(
    tenantId: string,
    adminId: string,
    ipOrigen?: string,
    userAgent?: string,
  ): Promise<{ logoArchivoUrl: null }> {
    const txDb = TenantContext.getDb();
    const borrados = await txDb
      .delete(schema.barberiasLogos)
      .where(eq(schema.barberiasLogos.tenantId, tenantId))
      .returning({ tenantId: schema.barberiasLogos.tenantId });

    if (borrados.length > 0) {
      await this.auditService.logAction({
        tenantId,
        usuarioId: adminId,
        tablaAfectada: 'barberias',
        registroId: tenantId,
        accion: 'actualizar_identidad',
        payloadDespues: { logoArchivo: 'quitado' },
        ipOrigen,
        userAgent,
      });
    }
    return { logoArchivoUrl: null };
  }

  async actualizarIdentidad(
    tenantId: string,
    adminId: string,
    cambios: {
      nombreComercial?: string;
      ruc?: string;
      telefonoNegocio?: string;
      direccion?: string;
      colorPrimario?: string;
      logoUrl?: string;
    },
    ipOrigen?: string,
    userAgent?: string,
  ) {
    const txDb = TenantContext.getDb();

    const [barberiaActual] = await txDb
      .select({
        nombreComercial: schema.barberias.nombreComercial,
        ruc: schema.barberias.ruc,
        telefonoNegocio: schema.barberias.telefonoNegocio,
        direccion: schema.barberias.direccion,
        colorPrimario: schema.barberias.colorPrimario,
        logoUrl: schema.barberias.logoUrl,
      })
      .from(schema.barberias)
      .where(eq(schema.barberias.id, tenantId));

    if (!barberiaActual) {
      throw new NotFoundException('Negocio no encontrado.');
    }

    const [barberiaActualizada] = await txDb
      .update(schema.barberias)
      .set({
        ...cambios,
        // Cadena vacía = borrar la dirección (la columna es opcional).
        ...(cambios.direccion !== undefined && {
          direccion: cambios.direccion.trim() || null,
        }),
      })
      .where(eq(schema.barberias.id, tenantId))
      .returning({
        nombreComercial: schema.barberias.nombreComercial,
        ruc: schema.barberias.ruc,
        telefonoNegocio: schema.barberias.telefonoNegocio,
        direccion: schema.barberias.direccion,
        colorPrimario: schema.barberias.colorPrimario,
        logoUrl: schema.barberias.logoUrl,
      });

    await this.auditService.logAction({
      tenantId,
      usuarioId: adminId,
      tablaAfectada: 'barberias',
      registroId: tenantId,
      accion: 'actualizar_identidad',
      payloadAntes: barberiaActual,
      payloadDespues: cambios,
      ipOrigen,
      userAgent,
    });

    return barberiaActualizada;
  }

  /**
   * Reseteo de PIN de staff por el admin (Fase 6-I) — cubre el caso de un
   * empleado/recepción que olvidó su PIN y no puede loguearse para cambiarlo
   * él mismo. También sirve para activar de una vez a alguien que aún no
   * había usado su enlace de invitación (mismo efecto que `activateStaff`
   * sobre `activo`/`tokenActivacion`, sin depender del token).
   */
  async resetPin(
    usuarioId: string,
    adminId: string,
    nuevoPin: string,
    ipOrigen?: string,
    userAgent?: string,
  ) {
    const txDb = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    const [usuario] = await txDb
      .select({
        id: schema.usuarios.id,
        nombreCompleto: schema.usuarios.nombreCompleto,
        rol: schema.usuarios.rol,
      })
      .from(schema.usuarios)
      .where(
        and(
          eq(schema.usuarios.id, usuarioId),
          eq(schema.usuarios.tenantId, tenantId),
        ),
      );

    if (!usuario) {
      throw new NotFoundException('Integrante del equipo no encontrado.');
    }

    if (usuario.rol === 'admin') {
      throw new BadRequestException(
        'Los administradores no usan PIN de acceso; no aplica el reseteo.',
      );
    }

    const pinHash = await bcrypt.hash(nuevoPin, 10);

    await txDb
      .update(schema.usuarios)
      .set({
        pinAcceso: pinHash,
        activo: true,
        tokenActivacion: null,
        tokenExpiraEn: null,
      })
      .where(eq(schema.usuarios.id, usuarioId));

    // El PIN nunca se guarda en el log de auditoría, ni siquiera hasheado —
    // solo se registra que ocurrió el reseteo y sobre quién.
    await this.auditService.logAction({
      tenantId,
      usuarioId: adminId,
      tablaAfectada: 'usuarios',
      registroId: usuarioId,
      accion: 'reset_pin_staff',
      payloadAntes: { nombreCompleto: usuario.nombreCompleto },
      payloadDespues: { pinReseteado: true },
      ipOrigen,
      userAgent,
    });

    return {
      message: `PIN de ${usuario.nombreCompleto} actualizado correctamente.`,
    };
  }

  async updateComision(
    usuarioId: string,
    porcentaje: number,
    porcentajeProducto?: number,
    adminId?: string,
    ipOrigen?: string,
    userAgent?: string,
  ) {
    const txDb = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    const [usuarioActual] = await txDb
      .select({
        porcentajeComision: schema.usuarios.porcentajeComision,
        porcentajeComisionProducto: schema.usuarios.porcentajeComisionProducto,
      })
      .from(schema.usuarios)
      .where(
        and(
          eq(schema.usuarios.id, usuarioId),
          eq(schema.usuarios.tenantId, tenantId),
        ),
      );

    if (!usuarioActual) {
      throw new NotFoundException('Usuario no encontrado.');
    }

    const anteriorComision = usuarioActual.porcentajeComision;
    const anteriorComisionProducto = usuarioActual.porcentajeComisionProducto;

    const updateFields: Partial<typeof schema.usuarios.$inferInsert> = {
      porcentajeComision: porcentaje.toString(),
    };
    if (porcentajeProducto !== undefined) {
      updateFields.porcentajeComisionProducto = porcentajeProducto.toString();
    }

    await txDb
      .update(schema.usuarios)
      .set(updateFields)
      .where(
        and(
          eq(schema.usuarios.id, usuarioId),
          eq(schema.usuarios.tenantId, tenantId),
        ),
      );

    await this.auditService.logAction({
      tenantId,
      usuarioId: adminId || 'admin',
      tablaAfectada: 'usuarios',
      registroId: usuarioId,
      accion: 'cambio_comision',
      payloadAntes: {
        porcentajeComision: anteriorComision,
        porcentajeComisionProducto: anteriorComisionProducto,
      },
      payloadDespues: updateFields,
      ipOrigen,
      userAgent,
    });

    return {
      success: true,
      porcentajeComision: porcentaje,
      porcentajeComisionProducto: porcentajeProducto,
    };
  }

  async updateDisponibilidad(
    usuarioId: string,
    recibeReservas: boolean,
    adminId: string,
    ipOrigen?: string,
    userAgent?: string,
  ) {
    const txDb = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    const [usuarioActual] = await txDb
      .select({
        id: schema.usuarios.id,
        rol: schema.usuarios.rol,
        recibeReservas: schema.usuarios.recibeReservas,
      })
      .from(schema.usuarios)
      .where(
        and(
          eq(schema.usuarios.id, usuarioId),
          eq(schema.usuarios.tenantId, tenantId),
        ),
      );

    if (!usuarioActual) {
      throw new NotFoundException('Usuario no encontrado.');
    }

    if (usuarioActual.rol !== 'empleado' && usuarioActual.rol !== 'admin') {
      throw new BadRequestException(
        'Solo los usuarios con rol empleado o administrador pueden recibir reservas.',
      );
    }

    const anterior = usuarioActual.recibeReservas;

    await txDb
      .update(schema.usuarios)
      .set({ recibeReservas })
      .where(
        and(
          eq(schema.usuarios.id, usuarioId),
          eq(schema.usuarios.tenantId, tenantId),
        ),
      );

    await this.auditService.logAction({
      tenantId,
      usuarioId: adminId,
      tablaAfectada: 'usuarios',
      registroId: usuarioId,
      accion: 'cambio_disponibilidad',
      payloadAntes: { recibeReservas: anterior },
      payloadDespues: { recibeReservas },
      ipOrigen,
      userAgent,
    });

    return {
      success: true,
      id: usuarioId,
      recibeReservas,
    };
  }

  /** Número de idoneidad que sale en las recetas; vacío lo borra. */
  async updateRegistroProfesional(usuarioId: string, registro: string) {
    const [actualizado] = await TenantContext.getDb()
      .update(schema.usuarios)
      .set({ registroProfesional: registro.trim() || null })
      .where(
        and(
          eq(schema.usuarios.id, usuarioId),
          eq(schema.usuarios.tenantId, TenantContext.getTenantId()),
        ),
      )
      .returning({
        id: schema.usuarios.id,
        registroProfesional: schema.usuarios.registroProfesional,
      });

    if (!actualizado) {
      throw new NotFoundException('Usuario no encontrado.');
    }
    return actualizado;
  }

  async verificarTokenActivacion(token: string): Promise<{ valido: boolean }> {
    type ActivationTokenRow = {
      id: string;
      token_expira_en: Date | string | null;
    };
    const result = await this.db.execute<ActivationTokenRow>(
      sql`SELECT * FROM auth_get_user_by_activation_token(${token})`,
    );
    const usuario = result.rows[0];

    if (!usuario) {
      return { valido: false };
    }

    if (
      usuario.token_expira_en &&
      new Date(usuario.token_expira_en) < new Date()
    ) {
      return { valido: false };
    }

    return { valido: true };
  }

  async activateStaff(dto: ActivateStaffDto) {
    // Buscar globalmente por token (no requiere tenantId en el request, por eso puede ser Public)
    type UsuarioTokenRow = {
      id: string;
      tenantId: string;
      tokenExpiraEn: Date | string | null;
    };
    const result = await this.db.execute<UsuarioTokenRow>(
      sql`SELECT id, tenant_id as "tenantId", token_expira_en as "tokenExpiraEn" FROM auth_get_user_by_token(${dto.token})`,
    );
    const usuario = result.rows[0];

    if (!usuario) {
      throw new NotFoundException('Token inválido o no encontrado.');
    }

    if (usuario.tokenExpiraEn && new Date(usuario.tokenExpiraEn) < new Date()) {
      throw new BadRequestException('El token ha expirado.');
    }

    const hashedPin = await bcrypt.hash(dto.pin, 10);

    // Como esta ruta es public, necesitamos asegurar el tenant_id si vamos a hacer un update usando el interceptor?
    // En este caso, haremos el update directamente, pero debemos asegurar que el RLS lo permita,
    // o hacer el update abriendo una transacción con el tenantId del usuario encontrado.
    const activados = await this.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT set_config('app.current_tenant_id', ${usuario.tenantId}, true)`,
      );

      return tx
        .update(schema.usuarios)
        .set({
          pinAcceso: hashedPin,
          tokenActivacion: null,
          tokenExpiraEn: null,
          activo: true, // Activar la cuenta
        })
        .where(
          and(
            eq(schema.usuarios.id, usuario.id),
            eq(schema.usuarios.tokenActivacion, dto.token),
            inArray(schema.usuarios.rol, ['empleado', 'recepcion']),
          ),
        )
        .returning({ id: schema.usuarios.id });
    });

    if (activados.length === 0) {
      throw new NotFoundException('Token inválido o no encontrado.');
    }

    return {
      message:
        'Cuenta activada exitosamente. Ya puedes iniciar sesión con tu PIN.',
    };
  }

  async findAll() {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    // El RLS a nivel de base de datos filtrará automáticamente solo los usuarios del tenant actual!
    const lista = await db.query.usuarios.findMany({
      columns: USUARIO_PUBLIC_COLUMNS,
    });
    if (lista.length === 0) return [];

    const [horariosEmpleados, horariosLocal] = await Promise.all([
      db
        .select({
          empleadoId: schema.horarios.empleadoId,
          activo: schema.horarios.activo,
        })
        .from(schema.horarios)
        .where(eq(schema.horarios.tenantId, tenantId)),
      db
        .select({
          activo: schema.horariosLocal.activo,
        })
        .from(schema.horariosLocal)
        .where(eq(schema.horariosLocal.tenantId, tenantId)),
    ]);

    const horariosPorEmpleado = new Map<string, Array<{ activo: boolean }>>();
    for (const fila of horariosEmpleados) {
      const grupo = horariosPorEmpleado.get(fila.empleadoId);
      if (grupo) {
        grupo.push({ activo: fila.activo });
      } else {
        horariosPorEmpleado.set(fila.empleadoId, [{ activo: fila.activo }]);
      }
    }

    return lista.map((u) => ({
      ...u,
      tieneHorarioEfectivo: tieneHorarioActivoEfectivo(
        horariosPorEmpleado.get(u.id) ?? [],
        horariosLocal,
      ),
    }));
  }

  async findOne(id: string) {
    const db = TenantContext.getDb();
    const usuario = await db.query.usuarios.findFirst({
      where: eq(schema.usuarios.id, id),
      columns: USUARIO_PUBLIC_COLUMNS,
    });

    if (!usuario) {
      throw new NotFoundException(`Usuario con ID ${id} no encontrado.`);
    }

    return usuario;
  }
}
