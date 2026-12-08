import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Inject,
  MessageEvent,
} from '@nestjs/common';
import {
  TenantContext,
  type TenantDb,
} from '../database/tenant/tenant-context';
import * as schema from '../database/schema';
import { eq, and, gt, lt, or, isNull, asc, sql, desc } from 'drizzle-orm';
import {
  UpsertHorarioSemanalDto,
  DiaHorarioDto,
} from './dto/upsert-horario-semanal.dto';
import { CreateBloqueoDto } from './dto/create-bloqueo.dto';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { runInTenantScope } from '../database/tenant/tenant.utils';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  AGENDA_ACTUALIZADA,
  AgendaActualizadaPayload,
} from '../common/events/agenda-actualizada.event';
import {
  formatFechaPanama,
  inicioDiaPanama,
  parseFechaHoraPanama,
} from '../common/utils/panama-time.util';
import { Observable, interval, merge } from 'rxjs';
import { filter, map } from 'rxjs/operators';
import {
  obtenerHorarioEfectivoDia,
  type DiaSemana,
} from './horario-efectivo.util';

export const MAX_DIAS_EMISION_BLOQUEO = 60;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

@Injectable()
export class HorariosService {
  constructor(
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  // Helpers para validación de tiempo "HH:mm"
  private parseTime(timeStr: string): number {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m; // minutos desde medianoche
  }

  private validateDia(dia: DiaHorarioDto) {
    if (dia.activo === false) {
      return;
    }

    const inicio = this.parseTime(dia.horaInicio);
    const fin = this.parseTime(dia.horaFin);

    if (inicio >= fin) {
      throw new BadRequestException(
        `Para el día ${dia.diaSemana}, la hora de inicio (${dia.horaInicio}) debe ser anterior a la hora de fin (${dia.horaFin}).`,
      );
    }

    if (dia.horaAlmuerzoInicio && dia.horaAlmuerzoFin) {
      const almInicio = this.parseTime(dia.horaAlmuerzoInicio);
      const almFin = this.parseTime(dia.horaAlmuerzoFin);

      if (almInicio >= almFin) {
        throw new BadRequestException(
          `Para el día ${dia.diaSemana}, el inicio del almuerzo debe ser anterior a su fin.`,
        );
      }

      if (almInicio < inicio || almFin > fin) {
        throw new BadRequestException(
          `Para el día ${dia.diaSemana}, el horario de almuerzo debe estar contenido dentro de la jornada laboral.`,
        );
      }
    } else if (dia.horaAlmuerzoInicio || dia.horaAlmuerzoFin) {
      throw new BadRequestException(
        `Para el día ${dia.diaSemana}, debe especificar inicio y fin de almuerzo, o ninguno de los dos.`,
      );
    }
  }

  private validateDias(dias: DiaHorarioDto[]) {
    const vistos = new Set<string>();
    for (const dia of dias) {
      if (vistos.has(dia.diaSemana)) {
        throw new BadRequestException(
          `El día ${dia.diaSemana} está duplicado en la plantilla semanal.`,
        );
      }
      vistos.add(dia.diaSemana);
      this.validateDia(dia);
    }
  }

  private async validarEmpleadoActivoDelTenant(
    db: TenantDb,
    tenantId: string,
    empleadoId: string,
  ) {
    const [empleado] = await db
      .select({ id: schema.usuarios.id })
      .from(schema.usuarios)
      .where(
        and(
          eq(schema.usuarios.id, empleadoId),
          eq(schema.usuarios.tenantId, tenantId),
          eq(schema.usuarios.activo, true),
        ),
      );
    if (!empleado) {
      throw new NotFoundException('Empleado no encontrado o inactivo.');
    }
  }

  async setHorarioSemanal(empleadoId: string, dto: UpsertHorarioSemanalDto) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    await this.validarEmpleadoActivoDelTenant(db, tenantId, empleadoId);

    // 1. Validar reglas de negocio para todos los días
    this.validateDias(dto.dias);

    // 2. Transacción para reemplazar horarios existentes
    return await db.transaction(async (tx) => {
      // Eliminar configuración anterior
      await tx
        .delete(schema.horarios)
        .where(
          and(
            eq(schema.horarios.tenantId, tenantId),
            eq(schema.horarios.empleadoId, empleadoId),
          ),
        );

      // Insertar nuevos días
      if (dto.dias.length > 0) {
        const valores = dto.dias.map((d) => ({
          tenantId,
          empleadoId,
          diaSemana: d.diaSemana,
          horaInicio: d.horaInicio,
          horaFin: d.horaFin,
          horaAlmuerzoInicio: d.horaAlmuerzoInicio || null,
          horaAlmuerzoFin: d.horaAlmuerzoFin || null,
          activo: d.activo ?? true,
        }));
        await tx.insert(schema.horarios).values(valores);
      }

      return { message: 'Horario semanal actualizado correctamente.' };
    });
  }

  async getHorarioSemanal(empleadoId: string) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    return await db.query.horarios.findMany({
      where: and(
        eq(schema.horarios.tenantId, tenantId),
        eq(schema.horarios.empleadoId, empleadoId),
      ),
    });
  }

  async deleteHorarioSemanal(empleadoId: string) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    await this.validarEmpleadoActivoDelTenant(db, tenantId, empleadoId);

    await db
      .delete(schema.horarios)
      .where(
        and(
          eq(schema.horarios.tenantId, tenantId),
          eq(schema.horarios.empleadoId, empleadoId),
        ),
      );

    return {
      message: 'Horario propio eliminado. El empleado heredará el del local.',
    };
  }

  async getHorarioLocal() {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    return await db.query.horariosLocal.findMany({
      where: eq(schema.horariosLocal.tenantId, tenantId),
    });
  }

  async setHorarioLocal(dto: UpsertHorarioSemanalDto) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    this.validateDias(dto.dias);

    return await db.transaction(async (tx) => {
      await tx
        .delete(schema.horariosLocal)
        .where(eq(schema.horariosLocal.tenantId, tenantId));

      if (dto.dias.length > 0) {
        const valores = dto.dias.map((d) => ({
          tenantId,
          diaSemana: d.diaSemana,
          horaInicio: d.horaInicio,
          horaFin: d.horaFin,
          horaAlmuerzoInicio: d.horaAlmuerzoInicio || null,
          horaAlmuerzoFin: d.horaAlmuerzoFin || null,
          activo: d.activo ?? true,
        }));
        await tx.insert(schema.horariosLocal).values(valores);
      }

      return { message: 'Horario del local actualizado correctamente.' };
    });
  }

  async createBloqueo(dto: CreateBloqueoDto) {
    if ((dto.tipo as string) === 'lock_reserva') {
      throw new BadRequestException(
        'El tipo lock_reserva es exclusivo para bloqueos temporales del flujo de reserva.',
      );
    }

    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    await this.validarEmpleadoActivoDelTenant(db, tenantId, dto.empleadoId);

    const inicio = parseFechaHoraPanama(dto.inicio);
    const fin = parseFechaHoraPanama(dto.fin);

    if (
      Number.isNaN(inicio.getTime()) ||
      Number.isNaN(fin.getTime()) ||
      inicio >= fin
    ) {
      throw new BadRequestException(
        'La fecha/hora de inicio del bloqueo debe ser anterior a la de fin.',
      );
    }

    const [bloqueo] = await db
      .insert(schema.bloqueosTemporales)
      .values({
        tenantId,
        empleadoId: dto.empleadoId,
        inicio,
        fin,
        tipo: dto.tipo,
        origen: 'admin', // En este hito, todo es originado por admin/sistema
        notas: dto.motivo,
        // Los bloqueos administrativos no deben borrarse con el cleanup de locks temporales
        // para conservar el historial de ausencias/vacaciones en /horarios/bloqueos-historial.
        expiraEn: null,
      })
      .returning();

    this.emitAgendaActualizadaRango(tenantId, dto.empleadoId, inicio, fin);

    return bloqueo;
  }

  private emitAgendaActualizadaRango(
    tenantId: string,
    empleadoId: string,
    inicio: Date,
    fin: Date,
  ): void {
    const fechaInicio = formatFechaPanama(inicio);
    const finInclusivo = new Date(
      Math.max(inicio.getTime(), fin.getTime() - 1),
    );
    const fechaFin = formatFechaPanama(finInclusivo);

    let cursorMs = inicioDiaPanama(fechaInicio).getTime();
    const finDiaMs = inicioDiaPanama(fechaFin).getTime();
    let emitidos = 0;

    while (cursorMs <= finDiaMs && emitidos < MAX_DIAS_EMISION_BLOQUEO) {
      this.eventEmitter.emit(AGENDA_ACTUALIZADA, {
        tenantId,
        empleadoId,
        fecha: formatFechaPanama(new Date(cursorMs)),
      } satisfies AgendaActualizadaPayload);

      cursorMs += MS_POR_DIA;
      emitidos += 1;
    }
  }

  async getBloqueosVigentes(empleadoId: string) {
    const db = TenantContext.getDb();
    const ahora = new Date();

    return await db.query.bloqueosTemporales.findMany({
      where: and(
        eq(schema.bloqueosTemporales.empleadoId, empleadoId),
        gt(schema.bloqueosTemporales.fin, ahora),
        or(
          gt(schema.bloqueosTemporales.expiraEn, ahora),
          isNull(schema.bloqueosTemporales.expiraEn),
        ),
      ),
      orderBy: [asc(schema.bloqueosTemporales.inicio)],
    });
  }

  async getHistorialBloqueosStaff() {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    return await db.query.bloqueosTemporales.findMany({
      where: eq(schema.bloqueosTemporales.tenantId, tenantId),
      orderBy: [desc(schema.bloqueosTemporales.inicio)],
      limit: 100,
      with: {
        empleado: {
          columns: {
            id: true,
            nombreCompleto: true,
            rol: true,
          },
        },
      },
    });
  }

  async getDisponibilidad(empleadoId: string, fechaYYYYMMDD: string) {
    // Buscar tenant del empleado con SECURITY DEFINER
    const res = await this.db.execute<{ tenant_id: string | null }>(
      sql`SELECT get_tenant_for_usuario(${empleadoId}) as tenant_id`,
    );
    const tenantId = res.rows[0]?.tenant_id;

    if (!tenantId) {
      return { disponible: false, jornada: null, ocupados: [], almuerzo: null };
    }

    return runInTenantScope(this.db, tenantId, async () => {
      const db = TenantContext.getDb();
      const fechaDate = new Date(`${fechaYYYYMMDD}T00:00:00Z`); // UTC start of day

      const diasSemana = [
        'domingo',
        'lunes',
        'martes',
        'miercoles',
        'jueves',
        'viernes',
        'sabado',
      ];
      const diaString = diasSemana[fechaDate.getUTCDay()] as DiaSemana;

      const { horario } = await obtenerHorarioEfectivoDia(
        db,
        tenantId,
        empleadoId,
        diaString,
      );

      if (!horario) {
        return {
          disponible: false,
          jornada: null,
          ocupados: [],
          almuerzo: null,
        };
      }

      // Buscar citas del día en hora local de Panamá (UTC-5)
      const inicioDia = inicioDiaPanama(fechaYYYYMMDD);
      const finDia = new Date(inicioDia.getTime() + 24 * 60 * 60 * 1000);

      const citasHoy = await db.query.citas.findMany({
        where: and(
          eq(schema.citas.empleadoId, empleadoId),
          gt(schema.citas.finEstimado, inicioDia),
          lt(schema.citas.inicioEstimado, finDia),
          or(
            eq(schema.citas.estado, 'programada'),
            eq(schema.citas.estado, 'en_curso'),
            eq(schema.citas.estado, 'completada'),
            eq(schema.citas.estado, 'revision_manual'),
          ),
        ),
      });

      const bloqueosHoy = await db.query.bloqueosTemporales.findMany({
        where: and(
          eq(schema.bloqueosTemporales.empleadoId, empleadoId),
          gt(schema.bloqueosTemporales.fin, inicioDia),
          lt(schema.bloqueosTemporales.inicio, finDia),
          or(
            gt(schema.bloqueosTemporales.expiraEn, new Date()),
            isNull(schema.bloqueosTemporales.expiraEn),
          ),
        ),
      });

      // Calcular máximo retraso acumulado del día
      let maxRetrasoMinutos = 0;
      for (const c of citasHoy) {
        if (c.inicioReal && c.inicioEstimado) {
          const diffMs = c.inicioReal.getTime() - c.inicioEstimado.getTime();
          if (diffMs > 0) {
            const diffMins = Math.floor(diffMs / 60000);
            if (diffMins > maxRetrasoMinutos) {
              maxRetrasoMinutos = diffMins;
            }
          }
        }
      }

      // Calcular auto-almuerzo dinámico
      let almuerzoCalculado = null;
      if (horario.horaAlmuerzoInicio && horario.horaAlmuerzoFin) {
        const almInicioMins =
          this.parseTime(horario.horaAlmuerzoInicio) + maxRetrasoMinutos;
        const jornadaFinMins = this.parseTime(horario.horaFin);
        const duracionOriginalMins =
          this.parseTime(horario.horaAlmuerzoFin) -
          this.parseTime(horario.horaAlmuerzoInicio);

        let almFinMins = almInicioMins + duracionOriginalMins;

        // Regla de compresión contra horaFin
        if (almFinMins > jornadaFinMins) {
          almFinMins = jornadaFinMins;
        }

        if (almInicioMins < jornadaFinMins && almFinMins > almInicioMins) {
          almuerzoCalculado = {
            inicioMinutos: almInicioMins,
            finMinutos: almFinMins,
            strInicio: `${Math.floor(almInicioMins / 60)
              .toString()
              .padStart(
                2,
                '0',
              )}:${(almInicioMins % 60).toString().padStart(2, '0')}`,
            strFin: `${Math.floor(almFinMins / 60)
              .toString()
              .padStart(
                2,
                '0',
              )}:${(almFinMins % 60).toString().padStart(2, '0')}`,
          };
        }
      }

      // Formatear bloques ocupados para el frontend
      const ocupados = [
        ...citasHoy.map((c) => ({
          tipo: 'cita',
          id: c.id,
          inicio: c.inicioEstimado,
          fin: c.finEstimado,
        })),
        ...bloqueosHoy.map((b) => ({
          tipo: 'bloqueo',
          id: b.id,
          inicio: b.inicio,
          fin: b.fin,
        })),
      ];

      return {
        disponible: true,
        jornada: { inicio: horario.horaInicio, fin: horario.horaFin },
        retrasoActualMinutos: maxRetrasoMinutos,
        almuerzo: almuerzoCalculado,
        ocupados,
      };
    });
  }

  /**
   * Calendario en tiempo real (SSE, ver Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §1).
   * No manda el payload de disponibilidad en el propio evento — solo avisa que algo
   * cambió para ese empleado+fecha; el frontend vuelve a pedir /disponibilidad al
   * recibirlo. Limitación conocida y documentada: EventEmitter2 vive en memoria del
   * proceso, no escala a 2+ instancias de apps/api sin enrutar por Redis pub/sub.
   */
  getDisponibilidadStream(
    empleadoId: string,
    fecha: string,
  ): Observable<MessageEvent> {
    const eventos$ = new Observable<AgendaActualizadaPayload>((subscriber) => {
      const handler = (payload: AgendaActualizadaPayload) => {
        subscriber.next(payload);
      };
      this.eventEmitter.on(AGENDA_ACTUALIZADA, handler);
      return () => {
        this.eventEmitter.off(AGENDA_ACTUALIZADA, handler);
      };
    }).pipe(
      filter(
        (payload) =>
          payload.empleadoId === empleadoId && payload.fecha === fecha,
      ),
      map((): MessageEvent => ({ data: { tipo: 'actualizacion' } })),
    );

    // Heartbeat cada 20s para mantener viva la conexión SSE a través de proxies.
    const heartbeat$ = interval(20000).pipe(
      map((): MessageEvent => ({ data: { tipo: 'heartbeat' } })),
    );

    return merge(eventos$, heartbeat$);
  }
}
