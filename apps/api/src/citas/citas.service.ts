import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Inject,
} from '@nestjs/common';
import {
  eq,
  and,
  lt,
  gt,
  lte,
  gte,
  ne,
  notInArray,
  or,
  isNull,
  inArray,
  sql,
} from 'drizzle-orm';
import {
  citas,
  bloqueosTemporales,
  servicios,
  combos,
  clientes,
  usuarios,
  pacientes,
  barberias,
  inasistencias,
  horarios,
  horariosLocal,
} from '../database/schema';
import {
  TenantContext,
  type TenantDb,
} from '../database/tenant/tenant-context';
import { runInTenantScope } from '../database/tenant/tenant.utils';
import type { AuthUser } from '../common/types/authenticated-request.type';
import { getPgErrorCode } from '../common/utils/pg-error.util';
import { CreateCitaDto } from './dto/create-cita.dto';
import { CreateCitasGrupalesDto } from './dto/create-citas-grupales.dto';
import { BloquearTurnoDto } from './dto/bloquear-turno.dto';
import { DRIZZLE_POOL_DB } from '../database/tenant/database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../database/schema';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { CombosService } from '../combos/combos.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AGENDA_ACTUALIZADA } from '../common/events/agenda-actualizada.event';
import {
  formatFechaPanama,
  inicioDiaPanama,
  parseFechaHoraPanama,
  rangoDiaPanama,
} from '../common/utils/panama-time.util';
import {
  calcularMaxRetrasoMinutos,
  obtenerDiaSemanaPanama,
  obtenerHorarioEfectivoDia,
  resolverHorarioEfectivoDia,
  validarRangoEnHorarioEfectivo,
  type HorarioDiaEfectivo,
} from '../horarios/horario-efectivo.util';

const CITA_PUBLIC_SELECT = {
  id: citas.id,
  tenantId: citas.tenantId,
  clienteId: citas.clienteId,
  empleadoId: citas.empleadoId,
  servicioId: citas.servicioId,
  comboId: citas.comboId,
  pacienteId: citas.pacienteId,
  grupoReservaId: citas.grupoReservaId,
  inicioEstimado: citas.inicioEstimado,
  finEstimado: citas.finEstimado,
  inicioReal: citas.inicioReal,
  finReal: citas.finReal,
  origen: citas.origen,
  estado: citas.estado,
  idempotencyKey: citas.idempotencyKey,
  notas: citas.notas,
  confirmada: citas.confirmada,
  confirmacionSolicitadaEn: citas.confirmacionSolicitadaEn,
  createdAt: citas.createdAt,
} as const;

function omitirTokensCita<T extends object>(
  cita: T,
): Omit<T, 'tokenCliente' | 'tokenExpiraEn'> {
  if (!cita) return cita;
  const {
    tokenCliente: _tokenCliente,
    tokenExpiraEn: _tokenExpiraEn,
    ...publica
  } = cita as T & { tokenCliente?: unknown; tokenExpiraEn?: unknown };
  void _tokenCliente;
  void _tokenExpiraEn;
  return publica;
}

function omitirDatosPrivadosPublicos<T extends object>(
  cita: T,
): Omit<T, 'tokenCliente' | 'tokenExpiraEn' | 'clienteId' | 'pacienteId'> {
  if (!cita) return cita;
  const {
    tokenCliente: _tokenCliente,
    tokenExpiraEn: _tokenExpiraEn,
    clienteId: _clienteId,
    pacienteId: _pacienteId,
    ...publica
  } = cita as T & {
    tokenCliente?: unknown;
    tokenExpiraEn?: unknown;
    clienteId?: unknown;
    pacienteId?: unknown;
  };
  void _tokenCliente;
  void _tokenExpiraEn;
  void _clienteId;
  void _pacienteId;
  return publica;
}

interface CampoPersonalizadoTenant {
  entidad?: string;
  clave?: string;
  requerido?: boolean;
}

function normalizarNombrePaciente(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizarClavePaciente(raw: string): string {
  return normalizarNombrePaciente(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

@Injectable()
export class CitasService {
  constructor(
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
    @InjectQueue('CITAS_QUEUE') private readonly citasQueue: Queue,
    private readonly combosService: CombosService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  private emitirAgendaActualizada(
    tenantId: string,
    empleadoId: string,
    fecha: Date,
  ) {
    this.eventEmitter.emit(AGENDA_ACTUALIZADA, {
      tenantId,
      empleadoId,
      fecha: formatFechaPanama(fecha),
    });
  }

  private static readonly TOLERANCIA_PUBLICA_MS = 5 * 60 * 1000;

  /**
   * Valida que la cita no sea en el pasado según el canal:
   * - Pública: inicio >= ahora - 5 min de tolerancia.
   * - Interna (staff): inicio >= 00:00 del mismo día en Panamá (UTC-5), con
   *   tolerancia de 5 min si el modal se abrió justo antes de medianoche.
   *   QuickWalkInModal construye `new Date(yyyy, m - 1, d, hh, mm).toISOString()`.
   */
  private validarFechaInicioCita(
    inicio: Date,
    esPublica: boolean,
    ahora: Date = new Date(),
  ) {
    const inicioMs = inicio.getTime();
    if (Number.isNaN(inicioMs)) {
      throw new BadRequestException(
        'La fecha de inicio de la cita es inválida.',
      );
    }

    const ahoraMs = ahora.getTime();
    if (esPublica) {
      if (inicioMs < ahoraMs - CitasService.TOLERANCIA_PUBLICA_MS) {
        throw new BadRequestException(
          'No se pueden agendar citas en el pasado.',
        );
      }
      return;
    }

    const inicioDiaPanamaMs = inicioDiaPanama(ahora).getTime();
    const limiteInternoMs = Math.min(
      inicioDiaPanamaMs,
      ahoraMs - CitasService.TOLERANCIA_PUBLICA_MS,
    );

    if (inicioMs < limiteInternoMs) {
      throw new BadRequestException(
        'No se pueden agendar citas en días pasados.',
      );
    }
  }

  private async validarClienteDelTenant(
    db: TenantDb,
    tenantId: string,
    clienteId?: string,
  ): Promise<{ id: string; bloqueado: boolean } | null> {
    if (!clienteId) return null;

    const [cliente] = await db
      .select({ id: clientes.id, bloqueado: clientes.bloqueado })
      .from(clientes)
      .where(and(eq(clientes.id, clienteId), eq(clientes.tenantId, tenantId)));
    if (!cliente) {
      throw new NotFoundException('Cliente no encontrado.');
    }
    return cliente;
  }

  private async validarPacienteDelTenant(
    db: TenantDb,
    tenantId: string,
    pacienteId?: string,
    clienteId?: string,
  ) {
    if (!pacienteId) return;

    const [paciente] = await db
      .select({ id: pacientes.id, clienteId: pacientes.clienteId })
      .from(pacientes)
      .where(
        and(eq(pacientes.id, pacienteId), eq(pacientes.tenantId, tenantId)),
      );
    if (!paciente) {
      throw new NotFoundException('Paciente no encontrado.');
    }
    if (!clienteId || paciente.clienteId !== clienteId) {
      throw new BadRequestException(
        'El paciente seleccionado no pertenece al cliente de la cita.',
      );
    }
  }

  /**
   * Resuelve la duración en minutos de una cita a partir de servicioId o comboId
   * (exactamente uno debe venir — regla de aplicación, ver create-cita.dto.ts).
   * Para combos: duracionAjustadaMinutos si el combo la define, si no la suma de
   * duracionMinutos de sus servicios (ver Plan_Multi_Industria_Fase4_CombosGruposTemplates.md §2).
   */
  private async resolverDuracionMinutos(
    db: TenantDb,
    tenantId: string,
    data: Pick<CreateCitaDto, 'servicioId' | 'comboId'>,
  ): Promise<number> {
    if (data.servicioId && data.comboId) {
      throw new BadRequestException(
        'Una cita no puede tener servicioId y comboId a la vez.',
      );
    }

    if (data.comboId) {
      const combo = await this.combosService.findOne(data.comboId);
      if (combo.duracionAjustadaMinutos) return combo.duracionAjustadaMinutos;
      return combo.servicios.reduce(
        (total: number, cs) => total + cs.servicio.duracionMinutos,
        0,
      );
    }

    if (data.servicioId) {
      const [servicio] = await db
        .select()
        .from(servicios)
        .where(
          and(
            eq(servicios.id, data.servicioId),
            eq(servicios.tenantId, tenantId),
          ),
        );
      if (!servicio) throw new NotFoundException('Servicio no encontrado');
      return servicio.duracionMinutos;
    }

    throw new BadRequestException('Una cita debe tener servicioId o comboId.');
  }

  private async validarHorarioEmpleadoPublico(
    db: TenantDb,
    tenantId: string,
    empleadoId: string,
    inicio: Date,
    fin: Date,
  ): Promise<void> {
    const fechaPanama = formatFechaPanama(inicio);
    const diaSemana = obtenerDiaSemanaPanama(inicio);
    const { horario } = await obtenerHorarioEfectivoDia(
      db,
      tenantId,
      empleadoId,
      diaSemana,
    );

    if (!horario) {
      throw new ConflictException(
        'El empleado no tiene horario disponible en esa fecha.',
      );
    }

    const inicioDia = inicioDiaPanama(fechaPanama);
    const finDia = new Date(inicioDia.getTime() + 24 * 60 * 60 * 1000);

    const citasHoy = await db
      .select({
        inicioEstimado: citas.inicioEstimado,
        inicioReal: citas.inicioReal,
      })
      .from(citas)
      .where(
        and(
          eq(citas.empleadoId, empleadoId),
          gt(citas.finEstimado, inicioDia),
          lt(citas.inicioEstimado, finDia),
          inArray(citas.estado, [
            'programada',
            'en_curso',
            'completada',
            'revision_manual',
          ]),
        ),
      );

    const maxRetrasoMinutos = calcularMaxRetrasoMinutos(citasHoy);
    const validacion = validarRangoEnHorarioEfectivo(
      inicio,
      fin,
      horario,
      maxRetrasoMinutos,
    );

    if (!validacion.valido) {
      if (validacion.motivo === 'almuerzo') {
        throw new ConflictException(
          'El horario seleccionado coincide con el almuerzo del empleado.',
        );
      }
      throw new ConflictException(
        'El horario seleccionado está fuera de la jornada del empleado.',
      );
    }
  }

  /**
   * Resuelve el empleado para una cita aplicando las reglas de rol, horario
   * efectivo (propio > local > ninguno), almuerzo desplazado por retraso y
   * solapamiento de citas/bloqueos.
   */
  private async resolverEmpleadoId(
    db: TenantDb,
    tenantId: string,
    empleadoId: string | undefined,
    inicio: Date,
    fin: Date,
    esPublica: boolean,
  ): Promise<string> {
    if (empleadoId) {
      const [empleado] = await db
        .select({
          id: usuarios.id,
          rol: usuarios.rol,
          recibeReservas: usuarios.recibeReservas,
        })
        .from(usuarios)
        .where(
          and(
            eq(usuarios.id, empleadoId),
            eq(usuarios.tenantId, tenantId),
            eq(usuarios.activo, true),
          ),
        );
      if (!empleado) {
        throw new NotFoundException('Empleado no encontrado o inactivo.');
      }

      if (
        esPublica &&
        empleado.rol !== 'empleado' &&
        empleado.rol !== 'admin'
      ) {
        throw new ConflictException(
          'El usuario seleccionado no atiende reservas públicas.',
        );
      }

      if (esPublica && empleado.recibeReservas === false) {
        throw new ConflictException(
          'Este profesional no está recibiendo reservas en línea en este momento.',
        );
      }

      const bloqueosSolapados = await db
        .select({ id: bloqueosTemporales.id })
        .from(bloqueosTemporales)
        .where(
          and(
            eq(bloqueosTemporales.empleadoId, empleadoId),
            ne(bloqueosTemporales.tipo, 'lock_reserva'),
            lt(bloqueosTemporales.inicio, fin),
            gt(bloqueosTemporales.fin, inicio),
            or(
              gt(bloqueosTemporales.expiraEn, new Date()),
              isNull(bloqueosTemporales.expiraEn),
            ),
          ),
        );
      if (bloqueosSolapados.length > 0) {
        throw new ConflictException(
          'El empleado tiene un bloqueo en ese horario.',
        );
      }

      if (esPublica) {
        await this.validarHorarioEmpleadoPublico(
          db,
          tenantId,
          empleado.id,
          inicio,
          fin,
        );
      }

      return empleado.id;
    }

    const staff = await db
      .select({
        id: usuarios.id,
        rol: usuarios.rol,
        recibeReservas: usuarios.recibeReservas,
      })
      .from(usuarios)
      .where(
        and(
          eq(usuarios.tenantId, tenantId),
          eq(usuarios.activo, true),
          inArray(usuarios.rol, ['empleado', 'admin']),
        ),
      );

    if (staff.length === 0)
      throw new NotFoundException(
        'No hay empleados disponibles en esta barbería.',
      );

    const staffElegible = staff.filter(
      (s: { id: string; rol: string; recibeReservas?: boolean }) =>
        (s.rol === 'empleado' || s.rol === 'admin') &&
        s.recibeReservas !== false,
    );
    if (staffElegible.length === 0) {
      throw new ConflictException(
        'No hay empleados disponibles en ese horario.',
      );
    }

    const staffIds = staffElegible.map((s: { id: string }) => s.id);
    const ahora = new Date();

    const ocupados = await db
      .selectDistinct({ empleadoId: citas.empleadoId })
      .from(citas)
      .where(
        and(
          inArray(citas.empleadoId, staffIds),
          notInArray(citas.estado, ['cancelada', 'ausente_strike']),
          lt(citas.inicioEstimado, fin),
          gt(citas.finEstimado, inicio),
        ),
      );
    const bloqueados = await db
      .selectDistinct({ empleadoId: bloqueosTemporales.empleadoId })
      .from(bloqueosTemporales)
      .where(
        and(
          inArray(bloqueosTemporales.empleadoId, staffIds),
          ne(bloqueosTemporales.tipo, 'lock_reserva'),
          lt(bloqueosTemporales.inicio, fin),
          gt(bloqueosTemporales.fin, inicio),
          or(
            gt(bloqueosTemporales.expiraEn, ahora),
            isNull(bloqueosTemporales.expiraEn),
          ),
        ),
      );
    const idsOcupados = new Set([
      ...ocupados.map((o: { empleadoId: string }) => o.empleadoId),
      ...bloqueados.map((b: { empleadoId: string }) => b.empleadoId),
    ]);

    const libres = staffElegible.filter(
      (s: { id: string }) => !idsOcupados.has(s.id),
    );
    if (libres.length === 0)
      throw new ConflictException(
        'No hay empleados disponibles en ese horario.',
      );

    const libresIds = libres.map((s: { id: string }) => s.id);
    const fechaPanama = formatFechaPanama(inicio);
    const diaSemana = obtenerDiaSemanaPanama(inicio);
    const inicioDia = inicioDiaPanama(fechaPanama);
    const finDia = new Date(inicioDia.getTime() + 24 * 60 * 60 * 1000);

    const filasHorarios = await db
      .select({
        empleadoId: horarios.empleadoId,
        diaSemana: horarios.diaSemana,
        horaInicio: horarios.horaInicio,
        horaFin: horarios.horaFin,
        horaAlmuerzoInicio: horarios.horaAlmuerzoInicio,
        horaAlmuerzoFin: horarios.horaAlmuerzoFin,
        activo: horarios.activo,
      })
      .from(horarios)
      .where(
        and(
          eq(horarios.tenantId, tenantId),
          inArray(horarios.empleadoId, libresIds),
        ),
      );

    const horariosPorEmpleado = new Map<string, HorarioDiaEfectivo[]>();
    for (const fila of filasHorarios) {
      const lista = horariosPorEmpleado.get(fila.empleadoId);
      if (lista) {
        lista.push(fila);
      } else {
        horariosPorEmpleado.set(fila.empleadoId, [fila]);
      }
    }

    const necesitaLocal = libresIds.some(
      (id) => (horariosPorEmpleado.get(id)?.length ?? 0) === 0,
    );
    const filasLocal: HorarioDiaEfectivo[] = necesitaLocal
      ? await db
          .select({
            diaSemana: horariosLocal.diaSemana,
            horaInicio: horariosLocal.horaInicio,
            horaFin: horariosLocal.horaFin,
            horaAlmuerzoInicio: horariosLocal.horaAlmuerzoInicio,
            horaAlmuerzoFin: horariosLocal.horaAlmuerzoFin,
            activo: horariosLocal.activo,
          })
          .from(horariosLocal)
          .where(eq(horariosLocal.tenantId, tenantId))
      : [];

    const resultadosHorario = new Map(
      libresIds.map((id) => [
        id,
        resolverHorarioEfectivoDia(
          horariosPorEmpleado.get(id) ?? [],
          filasLocal,
          diaSemana,
        ),
      ]),
    );

    const conHorarioIds = libresIds.filter(
      (id) => resultadosHorario.get(id)?.horario !== null,
    );
    const citasHoy =
      conHorarioIds.length > 0
        ? await db
            .select({
              empleadoId: citas.empleadoId,
              inicioEstimado: citas.inicioEstimado,
              inicioReal: citas.inicioReal,
            })
            .from(citas)
            .where(
              and(
                inArray(citas.empleadoId, conHorarioIds),
                gt(citas.finEstimado, inicioDia),
                lt(citas.inicioEstimado, finDia),
                inArray(citas.estado, [
                  'programada',
                  'en_curso',
                  'completada',
                  'revision_manual',
                ]),
              ),
            )
        : [];

    const citasPorEmpleado = new Map<
      string,
      Array<{ inicioEstimado: Date | null; inicioReal: Date | null }>
    >();
    for (const c of citasHoy) {
      const lista = citasPorEmpleado.get(c.empleadoId);
      if (lista) {
        lista.push(c);
      } else {
        citasPorEmpleado.set(c.empleadoId, [c]);
      }
    }

    let candidatoSinHorarioId: string | undefined;

    for (const id of libresIds) {
      const resultado = resultadosHorario.get(id)!;
      if (resultado.horario) {
        const maxRetrasoMinutos = calcularMaxRetrasoMinutos(
          citasPorEmpleado.get(id) ?? [],
        );
        const validacion = validarRangoEnHorarioEfectivo(
          inicio,
          fin,
          resultado.horario,
          maxRetrasoMinutos,
        );
        if (validacion.valido) {
          return id;
        }
      } else if (
        !esPublica &&
        resultado.fuente === 'ninguno' &&
        !candidatoSinHorarioId
      ) {
        candidatoSinHorarioId = id;
      }
    }

    if (candidatoSinHorarioId) {
      return candidatoSinHorarioId;
    }

    throw new ConflictException('No hay empleados disponibles en ese horario.');
  }

  /**
   * Config del tenant relevante para crear una cita: ventana de anticipación
   * (horas) para pedir confirmación, e industria (para exigir "motivo" —
   * ver Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §2 y §6).
   */
  private async resolverConfigTenant(
    db: TenantDb,
    tenantId: string,
  ): Promise<{
    horasAntesConfirmacion: number;
    industria: string;
    configCamposPersonalizados: CampoPersonalizadoTenant[];
  }> {
    const [tenant] = await db
      .select({
        horasAntesConfirmacion: barberias.horasAntesConfirmacion,
        industria: barberias.industria,
        configCamposPersonalizados: barberias.configCamposPersonalizados,
      })
      .from(barberias)
      .where(eq(barberias.id, tenantId));
    return {
      horasAntesConfirmacion: tenant?.horasAntesConfirmacion ?? 4,
      industria: tenant?.industria ?? 'barberia',
      configCamposPersonalizados: Array.isArray(
        tenant?.configCamposPersonalizados,
      )
        ? (tenant.configCamposPersonalizados as CampoPersonalizadoTenant[])
        : [],
    };
  }

  private static readonly INDUSTRIAS_QUE_EXIGEN_MOTIVO = [
    'veterinaria',
    'clinica_medica',
  ];

  private static readonly INDUSTRIAS_CON_PACIENTE = [
    'veterinaria',
    'clinica_medica',
  ];

  private static readonly MAX_NOMBRE_PACIENTE = 100;
  private static readonly MAX_ESPECIE_PACIENTE = 60;
  private static readonly MAX_PACIENTES_POR_CLIENTE = 10;

  private validarDatosPacienteCita(
    data: Pick<
      CreateCitaDto,
      'clienteId' | 'pacienteId' | 'pacienteNombre' | 'pacienteEspecie'
    >,
    configTenant: {
      industria: string;
      configCamposPersonalizados: CampoPersonalizadoTenant[];
    },
    esPublica: boolean,
  ): { nombreLimpio: string; especieLimpia: string } {
    if (esPublica && data.pacienteId) {
      throw new BadRequestException(
        'No se permite especificar pacienteId directamente en reservas públicas.',
      );
    }
    if (!esPublica && data.pacienteId && data.pacienteNombre?.trim()) {
      throw new BadRequestException(
        'No puedes enviar pacienteId y pacienteNombre a la vez.',
      );
    }

    const nombreLimpio = data.pacienteNombre
      ? normalizarNombrePaciente(data.pacienteNombre)
      : '';
    const especieLimpia = data.pacienteEspecie
      ? normalizarNombrePaciente(data.pacienteEspecie)
      : '';

    if (nombreLimpio.length > CitasService.MAX_NOMBRE_PACIENTE) {
      throw new BadRequestException(
        `El nombre del paciente no puede superar los ${CitasService.MAX_NOMBRE_PACIENTE} caracteres.`,
      );
    }
    if (especieLimpia.length > CitasService.MAX_ESPECIE_PACIENTE) {
      throw new BadRequestException(
        `La especie no puede superar los ${CitasService.MAX_ESPECIE_PACIENTE} caracteres.`,
      );
    }

    const soportaPaciente = CitasService.INDUSTRIAS_CON_PACIENTE.includes(
      configTenant.industria,
    );
    if (
      !soportaPaciente &&
      (nombreLimpio || especieLimpia || data.pacienteId)
    ) {
      throw new BadRequestException(
        'Este tipo de negocio no registra mascotas ni pacientes externos.',
      );
    }

    if (especieLimpia && configTenant.industria !== 'veterinaria') {
      throw new BadRequestException(
        'El campo especie solo aplica para veterinarias.',
      );
    }

    const campoEspecie = configTenant.configCamposPersonalizados.find(
      (c) => c.entidad === 'paciente' && c.clave === 'especie',
    );

    if (configTenant.industria === 'veterinaria' && esPublica) {
      if (!nombreLimpio) {
        throw new BadRequestException(
          'Indica el nombre de la mascota para continuar.',
        );
      }
      if (campoEspecie?.requerido && !especieLimpia) {
        throw new BadRequestException(
          'Indica la especie de la mascota para continuar.',
        );
      }
    }

    if (nombreLimpio && !data.clienteId) {
      throw new BadRequestException(
        'Se requiere un cliente para registrar el paciente.',
      );
    }

    return {
      nombreLimpio,
      especieLimpia: campoEspecie ? especieLimpia : '',
    };
  }

  private agregarPacienteANotas(
    notasOriginales: string | undefined,
    nombreLimpio: string,
    especieLimpia: string,
  ): string {
    const detallePaciente = especieLimpia
      ? `${nombreLimpio} (${especieLimpia})`
      : nombreLimpio;
    const etiqueta = `[Paciente: ${detallePaciente}]`;
    const base = notasOriginales?.trim();
    return base ? `${base}\n${etiqueta}` : etiqueta;
  }

  private async resolverPacientePorNombreEnTx(
    tx: TenantDb,
    tenantId: string,
    clienteId: string,
    nombreLimpio: string,
    especieLimpia: string,
  ): Promise<string | null> {
    if (typeof (tx as { execute?: unknown }).execute === 'function') {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`${tenantId}:${clienteId}`}))`,
      );
    }

    const existentes = await tx
      .select({ id: pacientes.id, nombre: pacientes.nombre })
      .from(pacientes)
      .where(
        and(
          eq(pacientes.tenantId, tenantId),
          eq(pacientes.clienteId, clienteId),
          eq(pacientes.activo, true),
        ),
      );

    const claveObjetivo = normalizarClavePaciente(nombreLimpio);
    const coincidencia = existentes.find(
      (p) => normalizarClavePaciente(p.nombre) === claveObjetivo,
    );
    if (coincidencia) {
      return coincidencia.id;
    }

    // Sobre el límite de pacientes: no revelar existencia/nombres ni crear registro;
    // la cita se conserva guardando el nombre del paciente en sus notas.
    if (existentes.length >= CitasService.MAX_PACIENTES_POR_CLIENTE) {
      return null;
    }

    const [nuevoPaciente] = await tx
      .insert(pacientes)
      .values({
        tenantId,
        clienteId,
        nombre: nombreLimpio,
        camposPersonalizados: especieLimpia ? { especie: especieLimpia } : {},
      })
      .returning({ id: pacientes.id });

    return nuevoPaciente.id;
  }

  /**
   * Campos de confirmación para una cita nueva. Si se reserva con menos
   * anticipación que la ventana configurada, no tiene sentido pedir
   * confirmación (no habría tiempo de esperar respuesta) — se auto-confirma.
   */
  private construirCamposConfirmacion(
    inicio: Date,
    horasAntesConfirmacion: number,
  ) {
    const msVentana = horasAntesConfirmacion * 60 * 60 * 1000;
    const requiereConfirmacion = inicio.getTime() - Date.now() >= msVentana;
    return {
      confirmada: !requiereConfirmacion,
      tokenCliente: crypto.randomUUID(),
      tokenExpiraEn: inicio,
    };
  }

  /**
   * Reglas anti-abuso que SOLO aplican a la vía pública (el staff creando
   * citas manuales ya tiene contexto real del cliente frente a él — ver
   * Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §3 y §4).
   */
  private async validarReglasAntiAbusoPublicas(
    db: TenantDb,
    clienteId?: string,
    clientePreloaded?: { id: string; bloqueado: boolean } | null,
  ) {
    if (!clienteId) return;

    const cliente =
      clientePreloaded ??
      (
        await db
          .select({ bloqueado: clientes.bloqueado })
          .from(clientes)
          .where(eq(clientes.id, clienteId))
      )[0];
    if (cliente?.bloqueado) {
      throw new ForbiddenException(
        'No fue posible completar la reserva. Por favor contacta directamente al negocio.',
      );
    }

    const [citaPendiente] = await db
      .select({ id: citas.id })
      .from(citas)
      .where(
        and(
          eq(citas.clienteId, clienteId),
          eq(citas.estado, 'programada'),
          eq(citas.confirmada, false),
        ),
      )
      .limit(1);

    if (citaPendiente) {
      throw new ConflictException(
        'Ya tienes una reserva pendiente de confirmar. Confírmala o espera a que se libere para agendar otra.',
      );
    }
  }

  /**
   * Crea una nueva cita, manejando idempotencia y concurrencia.
   * `esPublica` activa las reglas anti-abuso (Fase 2.3) que no aplican
   * cuando el staff agenda manualmente.
   */
  async crearCita(
    data: CreateCitaDto,
    idempotencyKey: string,
    esPublica = false,
  ) {
    try {
      return await this.registrarCita(data, idempotencyKey, esPublica);
    } catch (error: unknown) {
      // Un reintento de una reserva ya creada choca con su propia cita.
      if (!(error instanceof ConflictException)) throw error;
      const [previa] = await this.buscarCitasPorClaves([idempotencyKey]);
      if (!previa) throw error;
      return {
        cita: esPublica
          ? {
              ...omitirDatosPrivadosPublicos(previa),
              notas: data.notas ?? null,
            }
          : omitirTokensCita(previa),
        isExisting: true,
      };
    }
  }

  /** Devuelve [] si la transacción de la petición ya quedó abortada. */
  private async buscarCitasPorClaves(claves: string[]) {
    try {
      return await TenantContext.getDb()
        .select(CITA_PUBLIC_SELECT)
        .from(citas)
        .where(inArray(citas.idempotencyKey, claves));
    } catch {
      return [];
    }
  }

  private async registrarCita(
    data: CreateCitaDto,
    idempotencyKey: string,
    esPublica: boolean,
  ) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();

    const inicio = parseFechaHoraPanama(data.inicioEstimado);
    this.validarFechaInicioCita(inicio, esPublica);

    const cliente = await this.validarClienteDelTenant(
      db,
      tenantId,
      data.clienteId,
    );
    if (esPublica) {
      await this.validarReglasAntiAbusoPublicas(db, data.clienteId, cliente);
    }
    if (esPublica && data.pacienteId) {
      throw new BadRequestException(
        'No se permite especificar pacienteId directamente en reservas públicas.',
      );
    }
    if (!esPublica && data.pacienteId && data.pacienteNombre?.trim()) {
      throw new BadRequestException(
        'No puedes enviar pacienteId y pacienteNombre a la vez.',
      );
    }
    if (!esPublica) {
      await this.validarPacienteDelTenant(
        db,
        tenantId,
        data.pacienteId,
        data.clienteId,
      );
    }

    const duracionMinutos = await this.resolverDuracionMinutos(
      db,
      tenantId,
      data,
    );
    const fin = new Date(inicio.getTime() + duracionMinutos * 60000);
    const resolvedEmpleadoId = await this.resolverEmpleadoId(
      db,
      tenantId,
      data.empleadoId,
      inicio,
      fin,
      esPublica,
    );
    const configTenant = await this.resolverConfigTenant(db, tenantId);
    const { horasAntesConfirmacion, industria } = configTenant;

    if (
      CitasService.INDUSTRIAS_QUE_EXIGEN_MOTIVO.includes(industria) &&
      !data.notas?.trim()
    ) {
      throw new BadRequestException(
        'Indica el motivo de la visita para continuar.',
      );
    }

    const { nombreLimpio, especieLimpia } = this.validarDatosPacienteCita(
      data,
      configTenant,
      esPublica,
    );

    const camposConfirmacion = this.construirCamposConfirmacion(
      inicio,
      horasAntesConfirmacion,
    );

    // 2. Limpieza oportunista de bloqueos temporales expirados (fire and forget)
    db.delete(bloqueosTemporales)
      .where(lte(bloqueosTemporales.expiraEn, new Date()))
      .execute()
      .catch((err: unknown) =>
        console.error('Error en cleanup de bloqueos:', err),
      );

    // 3. Insertar la cita (y buscar/crear paciente en la misma transacción si viene nombre)
    try {
      const formatearSalida = (
        cita: Omit<typeof citas.$inferSelect, 'tokenCliente' | 'tokenExpiraEn'>,
      ) =>
        esPublica
          ? {
              ...omitirDatosPrivadosPublicos(cita),
              // Mantener notas idénticas a las enviadas por el cliente público para que
              // el fallback por límite de pacientes sea indistinguible en la respuesta.
              notas: data.notas ?? null,
            }
          : omitirTokensCita(cita);

      if (nombreLimpio && data.clienteId) {
        const clienteIdSeguro = data.clienteId;
        const resultadoTx = await db.transaction(async (tx) => {
          const [existentePorKey] = await tx
            .select(CITA_PUBLIC_SELECT)
            .from(citas)
            .where(eq(citas.idempotencyKey, idempotencyKey));
          if (existentePorKey) {
            return { cita: existentePorKey, isExisting: true };
          }

          const resolvedPacienteId = await this.resolverPacientePorNombreEnTx(
            tx,
            tenantId,
            clienteIdSeguro,
            nombreLimpio,
            especieLimpia,
          );
          const notasCita = resolvedPacienteId
            ? data.notas
            : this.agregarPacienteANotas(
                data.notas,
                nombreLimpio,
                especieLimpia,
              );

          const [nuevaCita] = await tx
            .insert(citas)
            .values({
              tenantId,
              clienteId: clienteIdSeguro,
              empleadoId: resolvedEmpleadoId,
              servicioId: data.servicioId || null,
              comboId: data.comboId || null,
              pacienteId: resolvedPacienteId,
              notas: notasCita,
              inicioEstimado: inicio,
              finEstimado: fin,
              origen: data.origen,
              idempotencyKey,
              ...camposConfirmacion,
            })
            .onConflictDoNothing({ target: citas.idempotencyKey })
            .returning(CITA_PUBLIC_SELECT);

          if (!nuevaCita) {
            const [citaExistente] = await tx
              .select(CITA_PUBLIC_SELECT)
              .from(citas)
              .where(eq(citas.idempotencyKey, idempotencyKey));
            return { cita: citaExistente, isExisting: true };
          }

          return { cita: nuevaCita, isExisting: false };
        });

        if (resultadoTx.isExisting) {
          return {
            cita: formatearSalida(resultadoTx.cita),
            isExisting: true,
          };
        }

        this.emitirAgendaActualizada(tenantId, resolvedEmpleadoId, inicio);
        await this.encolarJobsCita(
          resultadoTx.cita,
          tenantId,
          inicio,
          horasAntesConfirmacion,
        );

        return {
          cita: formatearSalida(resultadoTx.cita),
          isExisting: false,
        };
      }

      const [nuevaCita] = await db
        .insert(citas)
        .values({
          tenantId,
          clienteId: data.clienteId,
          empleadoId: resolvedEmpleadoId,
          servicioId: data.servicioId || null,
          comboId: data.comboId || null,
          pacienteId: data.pacienteId,
          notas: data.notas,
          inicioEstimado: inicio,
          finEstimado: fin,
          origen: data.origen,
          idempotencyKey,
          ...camposConfirmacion,
        })
        .onConflictDoNothing({ target: citas.idempotencyKey })
        .returning(CITA_PUBLIC_SELECT);

      if (!nuevaCita) {
        // Hubo conflicto de idempotencia, devolvemos la existente
        const [citaExistente] = await db
          .select(CITA_PUBLIC_SELECT)
          .from(citas)
          .where(eq(citas.idempotencyKey, idempotencyKey));
        return { cita: formatearSalida(citaExistente), isExisting: true };
      }

      this.emitirAgendaActualizada(tenantId, resolvedEmpleadoId, inicio);
      await this.encolarJobsCita(
        nuevaCita,
        tenantId,
        inicio,
        horasAntesConfirmacion,
      );

      return { cita: formatearSalida(nuevaCita), isExisting: false };
    } catch (error: unknown) {
      const code = getPgErrorCode(error);

      // Concurrencia: si choca con EXCLUDE constraint (btree_gist)
      if (code === '23P01') {
        throw new ConflictException('Ese horario ya no está disponible.');
      }

      throw error;
    }
  }

  private async encolarJobsCita(
    nuevaCita: Pick<typeof citas.$inferSelect, 'id' | 'confirmada'>,
    tenantId: string,
    inicio: Date,
    horasAntesConfirmacion: number,
  ) {
    const inicioTime = inicio.getTime();
    const now = Date.now();

    const delay24h = inicioTime - now - 24 * 60 * 60 * 1000;
    if (delay24h > 0) {
      await this.citasQueue.add(
        'recordatorio_24h',
        { citaId: nuevaCita.id, tenantId },
        { delay: delay24h, jobId: `recordatorio_${nuevaCita.id}` },
      );
    }

    const delayRetraso = inicioTime - now + 15 * 60 * 1000;
    if (delayRetraso > 0) {
      await this.citasQueue.add(
        'cancelacion_retraso',
        { citaId: nuevaCita.id, tenantId },
        { delay: delayRetraso, jobId: `retraso_${nuevaCita.id}` },
      );
    }

    // Confirmación obligatoria (ver §2 del doc de diseño) — solo si la cita
    // no quedó auto-confirmada por falta de anticipación.
    if (!nuevaCita.confirmada) {
      const deadline = inicioTime - horasAntesConfirmacion * 60 * 60 * 1000;

      const delaySolicitar = deadline - now;
      if (delaySolicitar > 0) {
        await this.citasQueue.add(
          'solicitar_confirmacion',
          { citaId: nuevaCita.id, tenantId },
          { delay: delaySolicitar, jobId: `confirmacion_${nuevaCita.id}` },
        );
      }

      // Margen de 30 min después del deadline para que el cliente alcance a responder.
      const delayLiberar = deadline + 30 * 60 * 1000 - now;
      if (delayLiberar > 0) {
        await this.citasQueue.add(
          'liberar_si_no_confirmo',
          { citaId: nuevaCita.id, tenantId },
          { delay: delayLiberar, jobId: `liberar_${nuevaCita.id}` },
        );
      }
    }
  }

  /**
   * Citas grupales (cliente + acompañante, ver Plan_Multi_Industria_Fase4_CombosGruposTemplates.md
   * §3): crea 2+ citas en una sola operación transaccional, todas con el mismo grupoReservaId
   * generado acá. Si cualquiera choca con el EXCLUDE constraint, toda la operación revierte —
   * no se permite un grupo a medio crear.
   */
  async crearCitasGrupales(
    data: CreateCitasGrupalesDto,
    idempotencyKeyBase: string,
    esPublica = false,
  ) {
    try {
      return await this.registrarCitasGrupales(
        data,
        idempotencyKeyBase,
        esPublica,
      );
    } catch (error: unknown) {
      if (!(error instanceof ConflictException)) throw error;
      const claves = data.citas.map((_, i) => `${idempotencyKeyBase}_${i}`);
      const previas = await this.buscarCitasPorClaves(claves);
      if (previas.length !== claves.length) throw error;
      return {
        citas: previas.map((cita) =>
          esPublica
            ? {
                ...omitirDatosPrivadosPublicos(cita),
                notas:
                  data.citas[claves.indexOf(cita.idempotencyKey)]?.notas ??
                  null,
              }
            : omitirTokensCita(cita),
        ),
        grupoReservaId: previas[0].grupoReservaId,
        isExisting: true,
      };
    }
  }

  private async registrarCitasGrupales(
    data: CreateCitasGrupalesDto,
    idempotencyKeyBase: string,
    esPublica: boolean,
  ) {
    const db = TenantContext.getDb();
    const tenantId = TenantContext.getTenantId();
    const grupoReservaId = crypto.randomUUID();

    for (const citaData of data.citas) {
      this.validarFechaInicioCita(
        parseFechaHoraPanama(citaData.inicioEstimado),
        esPublica,
      );
    }

    const clienteIdsUnicos = [
      ...new Set(data.citas.map((c) => c.clienteId).filter(Boolean)),
    ];
    for (const clienteId of clienteIdsUnicos) {
      const cliente = await this.validarClienteDelTenant(
        db,
        tenantId,
        clienteId,
      );
      if (esPublica) {
        await this.validarReglasAntiAbusoPublicas(db, clienteId, cliente);
      }
    }

    if (esPublica && data.citas.some((c) => Boolean(c.pacienteId))) {
      throw new BadRequestException(
        'No se permite especificar pacienteId directamente en reservas públicas.',
      );
    }

    if (!esPublica) {
      const paresPacienteCliente = new Map<
        string,
        { pacienteId: string; clienteId?: string }
      >();
      for (const c of data.citas) {
        if (!c.pacienteId) continue;
        paresPacienteCliente.set(`${c.clienteId ?? ''}:${c.pacienteId}`, {
          pacienteId: c.pacienteId,
          clienteId: c.clienteId,
        });
      }
      for (const par of paresPacienteCliente.values()) {
        await this.validarPacienteDelTenant(
          db,
          tenantId,
          par.pacienteId,
          par.clienteId,
        );
      }
    }

    const configTenant = await this.resolverConfigTenant(db, tenantId);
    const { horasAntesConfirmacion, industria } = configTenant;

    if (
      CitasService.INDUSTRIAS_QUE_EXIGEN_MOTIVO.includes(industria) &&
      data.citas.some((c) => !c.notas?.trim())
    ) {
      throw new BadRequestException(
        'Indica el motivo de la visita para cada persona del grupo.',
      );
    }

    const pacientesValidados = data.citas.map((c) =>
      this.validarDatosPacienteCita(c, configTenant, esPublica),
    );

    db.delete(bloqueosTemporales)
      .where(lte(bloqueosTemporales.expiraEn, new Date()))
      .execute()
      .catch((err: unknown) =>
        console.error('Error en cleanup de bloqueos:', err),
      );

    const idempotencyKeys = data.citas.map(
      (_, i) => `${idempotencyKeyBase}_${i}`,
    );

    const formatearListaSalida = (
      lista: Omit<
        typeof citas.$inferSelect,
        'tokenCliente' | 'tokenExpiraEn'
      >[],
    ) =>
      esPublica
        ? lista.map((cita, i) => {
            const origenIdx = idempotencyKeys.indexOf(cita.idempotencyKey);
            const notasOriginal =
              (origenIdx >= 0
                ? data.citas[origenIdx]?.notas
                : data.citas[i]?.notas) ?? null;
            return {
              ...omitirDatosPrivadosPublicos(cita),
              notas: notasOriginal,
            };
          })
        : lista.map(omitirTokensCita);

    let nuevasCitas: Omit<
      typeof citas.$inferSelect,
      'tokenCliente' | 'tokenExpiraEn'
    >[];
    try {
      nuevasCitas = await db.transaction(async (tx) => {
        const resultados: Omit<
          typeof citas.$inferSelect,
          'tokenCliente' | 'tokenExpiraEn'
        >[] = [];
        for (let i = 0; i < data.citas.length; i++) {
          const citaData = data.citas[i];
          const { nombreLimpio, especieLimpia } = pacientesValidados[i];
          let resolvedPacienteId: string | null | undefined =
            citaData.pacienteId;
          let notasCita = citaData.notas;
          if (nombreLimpio && citaData.clienteId) {
            resolvedPacienteId = await this.resolverPacientePorNombreEnTx(
              tx,
              tenantId,
              citaData.clienteId,
              nombreLimpio,
              especieLimpia,
            );
            if (!resolvedPacienteId) {
              notasCita = this.agregarPacienteANotas(
                citaData.notas,
                nombreLimpio,
                especieLimpia,
              );
            }
          }

          const duracionMinutos = await this.resolverDuracionMinutos(
            tx,
            tenantId,
            citaData,
          );
          const inicio = parseFechaHoraPanama(citaData.inicioEstimado);
          const fin = new Date(inicio.getTime() + duracionMinutos * 60000);
          const resolvedEmpleadoId = await this.resolverEmpleadoId(
            tx,
            tenantId,
            citaData.empleadoId,
            inicio,
            fin,
            esPublica,
          );
          const camposConfirmacion = this.construirCamposConfirmacion(
            inicio,
            horasAntesConfirmacion,
          );

          const [nuevaCita] = await tx
            .insert(citas)
            .values({
              tenantId,
              clienteId: citaData.clienteId,
              empleadoId: resolvedEmpleadoId,
              servicioId: citaData.servicioId || null,
              comboId: citaData.comboId || null,
              pacienteId: resolvedPacienteId ?? null,
              notas: notasCita,
              grupoReservaId,
              inicioEstimado: inicio,
              finEstimado: fin,
              origen: citaData.origen,
              idempotencyKey: idempotencyKeys[i],
              ...camposConfirmacion,
            })
            .returning(CITA_PUBLIC_SELECT);

          resultados.push(nuevaCita);
        }
        return resultados;
      });
    } catch (error: unknown) {
      const code = getPgErrorCode(error);

      if (code === '23P01') {
        throw new ConflictException(
          'Uno de los horarios del grupo ya no está disponible.',
        );
      }

      if (code === '23505') {
        // Reintento con el mismo idempotencyKeyBase: el grupo ya fue creado antes.
        const existentes = await db
          .select(CITA_PUBLIC_SELECT)
          .from(citas)
          .where(inArray(citas.idempotencyKey, idempotencyKeys));
        if (existentes.length === data.citas.length) {
          return {
            citas: formatearListaSalida(existentes),
            grupoReservaId: existentes[0].grupoReservaId,
            isExisting: true,
          };
        }
      }

      throw error;
    }

    for (const nuevaCita of nuevasCitas) {
      this.emitirAgendaActualizada(
        tenantId,
        nuevaCita.empleadoId,
        new Date(nuevaCita.inicioEstimado),
      );
      await this.encolarJobsCita(
        nuevaCita,
        tenantId,
        new Date(nuevaCita.inicioEstimado),
        horasAntesConfirmacion,
      );
    }

    return {
      citas: formatearListaSalida(nuevasCitas),
      grupoReservaId,
      isExisting: false,
    };
  }

  /**
   * Bloqueo optimista (3 minutos).
   */
  async bloquearTurno(data: BloquearTurnoDto, tenantSlug?: string) {
    const inicio = parseFechaHoraPanama(data.inicio);
    const fin = parseFechaHoraPanama(data.fin);
    if (
      Number.isNaN(inicio.getTime()) ||
      Number.isNaN(fin.getTime()) ||
      inicio >= fin
    ) {
      throw new BadRequestException(
        'La fecha/hora de inicio del bloqueo debe ser anterior a la de fin.',
      );
    }

    let tenantId: string | undefined;
    if (tenantSlug) {
      const tenantResult = await this.db.execute<{ id: string }>(
        sql`SELECT id FROM auth_get_tenant_by_slug(${tenantSlug})`,
      );
      tenantId = tenantResult.rows[0]?.id;
      if (!tenantId) throw new NotFoundException('Negocio no encontrado');
    } else {
      // Es public, usamos SECURITY DEFINER para buscar el tenant del empleado
      const result = await this.db.execute<{ tenant_id: string | null }>(
        sql`SELECT get_tenant_for_usuario(${data.empleadoId}) as tenant_id`,
      );
      tenantId = result.rows[0]?.tenant_id ?? undefined;
      if (!tenantId)
        throw new NotFoundException('Empleado no encontrado o inactivo');
    }

    const expiraEn = new Date(Date.now() + 3 * 60000); // +3 minutos

    // Usamos runInTenantScope para aplicar RLS
    return await runInTenantScope(this.db, tenantId, async (tx) => {
      const [empleado] = await tx
        .select({
          id: usuarios.id,
          rol: usuarios.rol,
          recibeReservas: usuarios.recibeReservas,
        })
        .from(usuarios)
        .where(
          and(
            eq(usuarios.id, data.empleadoId),
            eq(usuarios.tenantId, tenantId),
            eq(usuarios.activo, true),
          ),
        );
      if (!empleado) {
        throw new NotFoundException('Empleado no encontrado o inactivo');
      }
      if (
        empleado.rol &&
        empleado.rol !== 'empleado' &&
        empleado.rol !== 'admin'
      ) {
        throw new ConflictException(
          'El usuario seleccionado no atiende reservas públicas.',
        );
      }
      if (empleado.recibeReservas === false) {
        throw new ConflictException(
          'Este profesional no está recibiendo reservas en línea en este momento.',
        );
      }

      const bloqueosSolapados = await tx
        .select({ id: bloqueosTemporales.id })
        .from(bloqueosTemporales)
        .where(
          and(
            eq(bloqueosTemporales.empleadoId, data.empleadoId),
            ne(bloqueosTemporales.tipo, 'lock_reserva'),
            lt(bloqueosTemporales.inicio, fin),
            gt(bloqueosTemporales.fin, inicio),
            or(
              gt(bloqueosTemporales.expiraEn, new Date()),
              isNull(bloqueosTemporales.expiraEn),
            ),
          ),
        );
      if (bloqueosSolapados.length > 0) {
        throw new ConflictException(
          'Ese horario ya no está disponible para bloqueo.',
        );
      }

      // Cleanup oportunista
      tx.delete(bloqueosTemporales)
        .where(lte(bloqueosTemporales.expiraEn, new Date()))
        .execute()
        .catch((err: unknown) =>
          console.error('Error en cleanup de bloqueos:', err),
        );

      try {
        const [bloqueo] = await tx
          .insert(bloqueosTemporales)
          .values({
            tenantId: tenantId,
            empleadoId: data.empleadoId,
            inicio,
            fin,
            tipo: 'lock_reserva',
            origen: 'sistema',
            notas: data.notas,
            expiraEn,
          })
          .returning();

        this.emitirAgendaActualizada(tenantId, data.empleadoId, inicio);
        return bloqueo;
      } catch (error: unknown) {
        const code = getPgErrorCode(error);
        if (code === '23P01') {
          throw new ConflictException(
            'Ese horario ya no está disponible para bloqueo.',
          );
        }
        throw error;
      }
    });
  }

  /**
   * Obtiene las citas de la agenda para una fecha dada, aplicando filtrado por rol y RLS.
   */
  async obtenerCitasAgenda({
    user,
    fechaStr,
    empleadoId,
    pacienteId,
  }: {
    user: Pick<AuthUser, 'userId' | 'rol'> & { tenantId?: string };
    fechaStr?: string;
    empleadoId?: string;
    /** Solo las citas de esa mascota/paciente (p. ej. para ligar una consulta). */
    pacienteId?: string;
  }) {
    const db = TenantContext.getDb();

    // Normalizar fecha en zona horaria de Panamá (por defecto hoy)
    const { inicioDia, finDia } = rangoDiaPanama(fechaStr);

    const conditions = [
      gte(citas.inicioEstimado, inicioDia),
      lte(citas.inicioEstimado, finDia),
    ];

    // Regla de Autorización: Si es empleado, filtrar ESTRICTAMENTE por su id
    if (user.rol === 'empleado') {
      conditions.push(eq(citas.empleadoId, user.userId));
    } else if (empleadoId) {
      conditions.push(eq(citas.empleadoId, empleadoId));
    }
    if (pacienteId) {
      conditions.push(eq(citas.pacienteId, pacienteId));
    }

    const listaCitas = await db
      .select({
        id: citas.id,
        inicioEstimado: citas.inicioEstimado,
        finEstimado: citas.finEstimado,
        estado: citas.estado,
        origen: citas.origen,
        empleadoId: citas.empleadoId,
        empleadoNombre: usuarios.nombreCompleto,
        clienteId: citas.clienteId,
        clienteNombre: clientes.nombreCompleto,
        clienteTelefono: clientes.telefonoWhatsapp,
        servicioId: citas.servicioId,
        servicioNombre: servicios.nombre,
        servicioPrecio: servicios.precioBase,
        servicioDuracion: servicios.duracionMinutos,
        comboId: citas.comboId,
        comboNombre: combos.nombre,
        comboPrecio: combos.precioTotal,
        pacienteId: citas.pacienteId,
        pacienteNombre: pacientes.nombre,
        grupoReservaId: citas.grupoReservaId,
        // Solo si existe (para no volver a pedirla al cobrar), nunca su contenido.
        tieneConsulta:
          user.rol === 'recepcion'
            ? sql<boolean>`false`
            : sql<boolean>`EXISTS (SELECT 1 FROM notas_clinicas nc WHERE nc.cita_id = ${citas.id})`,
      })
      .from(citas)
      .leftJoin(usuarios, eq(citas.empleadoId, usuarios.id))
      .leftJoin(clientes, eq(citas.clienteId, clientes.id))
      .leftJoin(servicios, eq(citas.servicioId, servicios.id))
      .leftJoin(combos, eq(citas.comboId, combos.id))
      .leftJoin(pacientes, eq(citas.pacienteId, pacientes.id))
      .where(and(...conditions))
      .orderBy(citas.inicioEstimado);

    return listaCitas;
  }

  /**
   * Cambiar estado de una cita (con strike atómico y autorización estricta).
   */
  async cambiarEstado(
    citaId: string,
    nuevoEstado: typeof citas.$inferInsert.estado,
    user?: Pick<AuthUser, 'userId' | 'rol'> & { tenantId?: string },
  ) {
    const db = TenantContext.getDb();

    // 1. Validar propiedad y estado si es un empleado
    if (user && user.rol === 'empleado') {
      const [existente] = await db
        .select({ empleadoId: citas.empleadoId, estado: citas.estado })
        .from(citas)
        .where(eq(citas.id, citaId));
      if (!existente) throw new NotFoundException('Cita no encontrada');
      if (existente.empleadoId !== user.userId) {
        throw new ForbiddenException(
          'No tienes permisos para modificar las citas de otro empleado.',
        );
      }
      if (existente.estado === 'completada') {
        throw new BadRequestException(
          'No se puede modificar ni cancelar una cita que ya fue completada o cobrada.',
        );
      }
    }

    return await db.transaction(async (tx) => {
      // Usar transaction instance directamente, NO tx.query.citas (tipado más seguro).
      // Guard atómico: una cita completada/cobrada es inmutable en estado, y
      // ausente_strike es idempotente (no se reaplica sobre citas ya marcadas).
      const whereClause =
        nuevoEstado === 'ausente_strike'
          ? and(
              eq(citas.id, citaId),
              ne(citas.estado, 'completada'),
              ne(citas.estado, 'ausente_strike'),
            )
          : and(eq(citas.id, citaId), ne(citas.estado, 'completada'));

      // Al pasar a "en curso" se registra la hora real de inicio: la tolerancia de retraso
      // (calcularMaxRetrasoMinutos) la usa en las citas siguientes del día.
      const [cita] = await tx
        .update(citas)
        .set(
          nuevoEstado === 'en_curso'
            ? { estado: nuevoEstado, inicioReal: sql`coalesce(${citas.inicioReal}, now())` }
            : { estado: nuevoEstado },
        )
        .where(whereClause)
        .returning(CITA_PUBLIC_SELECT);

      if (!cita) {
        const [actual] = await tx
          .select(CITA_PUBLIC_SELECT)
          .from(citas)
          .where(eq(citas.id, citaId));
        if (!actual) {
          throw new NotFoundException('Cita no encontrada');
        }
        if (actual.estado === 'completada') {
          throw new BadRequestException(
            'No se puede modificar ni cancelar una cita que ya fue completada o cobrada.',
          );
        }
        if (
          nuevoEstado === 'ausente_strike' &&
          actual.estado === 'ausente_strike'
        ) {
          return omitirTokensCita(actual);
        }
        throw new NotFoundException('Cita no encontrada');
      }

      if (nuevoEstado === 'ausente_strike' && cita.clienteId) {
        const [inasistenciaExistente] = await tx
          .select({ id: inasistencias.id })
          .from(inasistencias)
          .where(eq(inasistencias.citaId, cita.id))
          .limit(1);

        if (!inasistenciaExistente) {
          const [clienteActualizado] = await tx
            .update(clientes)
            .set({ ausenciasStrikes: sql`${clientes.ausenciasStrikes} + 1` })
            .where(eq(clientes.id, cita.clienteId))
            .returning({ id: clientes.id });

          if (clienteActualizado) {
            // Historial con fecha (ver Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §5) —
            // respalda el contador de arriba, insert-only.
            await tx.insert(inasistencias).values({
              tenantId: cita.tenantId,
              clienteId: cita.clienteId,
              citaId: cita.id,
              fecha: cita.inicioEstimado,
            });
          }
        }
      }

      if (nuevoEstado !== 'programada') {
        await this.citasQueue.remove(`recordatorio_${citaId}`).catch(() => {});
        await this.citasQueue.remove(`retraso_${citaId}`).catch(() => {});
        await this.citasQueue.remove(`confirmacion_${citaId}`).catch(() => {});
        await this.citasQueue.remove(`liberar_${citaId}`).catch(() => {});
      }

      if (nuevoEstado === 'cancelada' || nuevoEstado === 'ausente_strike') {
        this.emitirAgendaActualizada(
          cita.tenantId,
          cita.empleadoId,
          new Date(cita.inicioEstimado),
        );
      }

      return omitirTokensCita(cita);
    });
  }

  /**
   * Confirma una cita vía el token público (WhatsApp o link web de respaldo —
   * ver Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §2). Idempotente: confirmar
   * una cita ya confirmada simplemente la devuelve sin error.
   */
  async confirmarCita(citaId: string, token: string) {
    const result = await this.db.execute<{ tenant_id: string | null }>(
      sql`SELECT get_tenant_for_cita(${citaId}) as tenant_id`,
    );
    const tenantId = result.rows[0]?.tenant_id;
    if (!tenantId) throw new NotFoundException('Cita no encontrada');

    return runInTenantScope(this.db, tenantId, async (tx) => {
      const [cita] = await tx.select().from(citas).where(eq(citas.id, citaId));
      if (!cita) throw new NotFoundException('Cita no encontrada');

      if (
        !token ||
        !cita.tokenCliente ||
        cita.tokenCliente !== token ||
        !cita.tokenExpiraEn ||
        cita.tokenExpiraEn < new Date()
      ) {
        throw new BadRequestException(
          'El enlace de confirmación es inválido o ya expiró.',
        );
      }

      if (cita.estado !== 'programada') {
        throw new BadRequestException(
          'Esta cita ya no está programada, no se puede confirmar.',
        );
      }

      if (cita.confirmada) {
        return omitirDatosPrivadosPublicos(cita);
      }

      const [citaConfirmada] = await tx
        .update(citas)
        .set({ confirmada: true })
        .where(eq(citas.id, citaId))
        .returning(CITA_PUBLIC_SELECT);

      await this.citasQueue.remove(`liberar_${citaId}`).catch(() => {});

      return omitirDatosPrivadosPublicos(citaConfirmada);
    });
  }

  /**
   * Cancela una cita dentro del tenant de la sesión actual sin aplicar strike.
   */
  async cancelarPorCliente(
    citaId: string,
    user?: Pick<AuthUser, 'userId' | 'rol'> & { tenantId?: string },
  ) {
    return this.cambiarEstado(citaId, 'cancelada', user);
  }
}
