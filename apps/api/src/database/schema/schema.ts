import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  decimal,
  integer,
  jsonb,
  date,
  time,
  unique,
  uniqueIndex,
  index,
  customType,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

// ============================================================================
// ENUMS
// ============================================================================

export const planSuscripcionEnum = pgEnum('plan_suscripcion', [
  'independiente',
  'basico',
  'pro',
  'premium',
]);
export const estadoTenantEnum = pgEnum('estado_barberia', [
  'activo',
  'suspendido_pago',
  'cancelado',
]);
export const rolUsuarioEnum = pgEnum('rol_usuario', [
  'superadmin',
  'admin',
  'empleado',
  'recepcion',
]);
export const diaSemanaEnum = pgEnum('dia_semana', [
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
]);
export const origenCitaEnum = pgEnum('origen_cita', [
  'bot_whatsapp',
  'walk_in',
  'manual_admin',
  'web_publica',
  'importacion_historica',
]);
export const estadoCitaEnum = pgEnum('estado_cita', [
  'programada',
  'en_curso',
  'completada',
  'ausente_strike',
  'cancelada',
  'revision_manual',
]);
export const metodoPagoEnum = pgEnum('metodo_pago', [
  'efectivo',
  'yappy',
  'mixto',
  'deuda',
]);
export const estadoDgiEnum = pgEnum('estado_dgi', [
  'pendiente',
  'procesando',
  'emitida',
  'error_pac',
]);
export const tipoBloqueoEnum = pgEnum('tipo_bloqueo', [
  'almuerzo_dinamico',
  'walk_in',
  'lock_reserva',
  'emergencia',
  'extension_turno',
  'vacaciones',
  'permiso_personal',
  'mantenimiento',
]);
export const origenBloqueoEnum = pgEnum('origen_bloqueo', [
  'sistema',
  'empleado',
  'admin',
]);
export const accionAuditEnum = pgEnum('accion_audit', [
  'login',
  'logout',
  'cobro',
  'update_intento',
  'delete_intento',
  'kill_switch',
  'cambio_comision',
  'cierre_emergencia',
  'conciliacion_yappy',
  'crear_tenant',
  'cambiar_estado_tenant',
  'cambiar_plan_tenant',
  'kill_switch_plataforma',
  'impersonacion',
  'actualizar_identidad',
  'reset_pin_staff',
  'marcar_pagante',
  'suspender_trial_vencido',
  'cambio_disponibilidad',
  'eliminar_bloqueo',
  'anular_receta',
  'recuperacion_acceso_admin',
]);
export const estadoWhatsappEnum = pgEnum('estado_whatsapp', [
  'conectado',
  'desconectado',
  'pendiente_qr',
  'suspendido',
]);
export const estadoCierreEnum = pgEnum('estado_cierre', [
  'cuadrado',
  'faltante',
  'sobrante',
]);
export const tipoPlantillaEnum = pgEnum('tipo_plantilla', [
  'confirmacion_reserva',
  'recordatorio_24h',
  'confirmacion_pago',
  'recordatorio_deuda',
  'cierre_emergencia',
  'bienvenida_bot',
]);
export const yappyModoEnum = pgEnum('yappy_modo', ['manual', 'comercial']);
export const tipoImportacionEnum = pgEnum('tipo_importacion', [
  'clientes',
  'productos',
  'servicios',
  'citas_historicas',
]);
export const estadoTrabajoImportacionEnum = pgEnum(
  'estado_trabajo_importacion',
  ['procesando', 'completado', 'completado_con_errores', 'fallido'],
);
export const tipoItemEnum = pgEnum('tipo_item', ['servicio', 'producto']);
export const industriaNegocioEnum = pgEnum('industria_negocio', [
  'barberia',
  'salon_belleza',
  'spa_masajes',
  'veterinaria',
  'clinica_medica',
  'taller_mecanico',
  'espacio_alquiler',
  'otro',
]);

// ============================================================================
// TABLA 1: barberias (tenant maestro — NO lleva tenant_id, ES el tenant)
// ============================================================================

export const planes = pgTable('planes', {
  id: varchar('id', { length: 50 }).primaryKey(),
  nombre: varchar('nombre', { length: 255 }).notNull(),
  precioMensual: decimal('precio_mensual', {
    precision: 10,
    scale: 2,
  }).notNull(),
  limiteEmpleados: integer('limite_empleados').notNull().default(3),
  activo: boolean('activo').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const barberias = pgTable('barberias', {
  id: uuid('id').primaryKey().defaultRandom(),
  nombreComercial: varchar('nombre_comercial', { length: 255 }).notNull(),
  ruc: varchar('ruc', { length: 50 }),
  telefonoNegocio: varchar('telefono_negocio', { length: 30 }),
  // Migración 0035: dirección opcional, se imprime en la receta. No se expone en rutas públicas.
  direccion: varchar('direccion', { length: 200 }),
  planSuscripcion: planSuscripcionEnum('plan_suscripcion')
    .notNull()
    .default('basico'),
  planId: varchar('plan_id', { length: 50 })
    .references(() => planes.id)
    .default('basico'),
  estado: estadoTenantEnum('estado').notNull().default('activo'),
  slug: varchar('slug', { length: 255 }).notNull().unique(),
  killSwitchActivo: boolean('kill_switch_activo').notNull().default(false),
  bloqueadoPorPlataforma: boolean('bloqueado_por_plataforma')
    .notNull()
    .default(false),
  // Suscripción de prueba (migración 0023 — ver docs/01-vision-y-plan/Estrategia_Precios.md §2):
  // `trialTerminaEn` es la fecha de corte de la prueba gratis (NULL = nunca tuvo prueba).
  // `esPagante` distingue "activo porque está en prueba" de "activo porque paga" — con solo
  // `estado='activo'` no se puede diferenciar, y el job que suspende pruebas vencidas
  // suspendería también a los clientes reales.
  trialTerminaEn: timestamp('trial_termina_en', { withTimezone: true }),
  esPagante: boolean('es_pagante').notNull().default(false),
  colorPrimario: varchar('color_primario', { length: 7 }),
  logoUrl: text('logo_url'),
  // Multi-industria (Fase 1 — ver docs/02-arquitectura-y-db/Plan_Multi_Industria_Schema.md):
  // controla la terminología dinámica del frontend sin tocar nombres de columnas existentes.
  industria: industriaNegocioEnum('industria').notNull().default('barberia'),
  terminologiaEmpleado: varchar('terminologia_empleado', { length: 100 })
    .notNull()
    .default('Barbero'),
  terminologiaServicio: varchar('terminologia_servicio', { length: 100 })
    .notNull()
    .default('Servicio'),
  terminologiaCliente: varchar('terminologia_cliente', { length: 100 })
    .notNull()
    .default('Cliente'),
  // Multi-industria (Fase 2.1 — ver docs/02-arquitectura-y-db/Plan_Multi_Industria_Fase3_DatosPorVertical.md):
  // define la forma de camposPersonalizados en `pacientes`/`clientes.datosAdicionales` para este tenant.
  configCamposPersonalizados: jsonb('config_campos_personalizados')
    .notNull()
    .default([]),
  // Multi-industria (Fase 2.2 — ver docs/02-arquitectura-y-db/Plan_Multi_Industria_Fase4_CombosGruposTemplates.md):
  // array de claves de widget + orden para la zona de widgets destacados del dashboard.
  configWidgetsDestacados: jsonb('config_widgets_destacados')
    .notNull()
    .default([]),
  // Multi-industria / Fase 2.3 (ver docs/02-arquitectura-y-db/Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md):
  // ventana de anticipación (horas) para pedir confirmación de una cita antes de que empiece.
  horasAntesConfirmacion: integer('horas_antes_confirmacion')
    .notNull()
    .default(4),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ============================================================================
// TABLA 2: usuarios (empleados y admins)
// ============================================================================

export const usuarios = pgTable('usuarios', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  nombreCompleto: varchar('nombre_completo', { length: 255 }).notNull(),
  email: varchar('email', { length: 255 }).unique(),
  password: varchar('password', { length: 255 }),
  rol: rolUsuarioEnum('rol').notNull(),
  porcentajeComision: decimal('porcentaje_comision', {
    precision: 4,
    scale: 2,
  }),
  porcentajeComisionProducto: decimal('porcentaje_comision_producto', {
    precision: 4,
    scale: 2,
  }),
  pinAcceso: varchar('pin_acceso', { length: 255 }), // hash (nullable para admin)
  tokenActivacion: varchar('token_activacion', { length: 255 }),
  tokenExpiraEn: timestamp('token_expira_en', { withTimezone: true }),
  webauthnCredentialId: text('webauthn_credential_id'),
  activo: boolean('activo').notNull().default(true),
  recibeReservas: boolean('recibe_reservas').notNull().default(true),
  // Número de idoneidad del profesional (opcional), sale en las recetas.
  registroProfesional: varchar('registro_profesional', { length: 60 }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ============================================================================
// TABLA 3: servicios
// ============================================================================

export const servicios = pgTable('servicios', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  nombre: varchar('nombre', { length: 255 }).notNull(),
  duracionMinutos: integer('duracion_minutos').notNull(),
  precioBase: decimal('precio_base', { precision: 10, scale: 2 }).notNull(),
  activo: boolean('activo').notNull().default(true),
});

// ============================================================================
// TABLA 3.5: productos (catálogo e inventario retail)
// ============================================================================

export const productos = pgTable(
  'productos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => barberias.id, { onDelete: 'cascade' }),
    nombre: varchar('nombre', { length: 255 }).notNull(),
    descripcion: text('descripcion'),
    precioVenta: decimal('precio_venta', { precision: 10, scale: 2 }).notNull(),
    costoCompra: decimal('costo_compra', { precision: 10, scale: 2 }).notNull(),
    stockActual: integer('stock_actual').notNull().default(0),
    stockMinimo: integer('stock_minimo').notNull().default(2),
    activo: boolean('activo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    idxProductosTenantStock: index('idx_productos_tenant_stock').on(
      table.tenantId,
      table.stockActual,
    ),
  }),
);

// ============================================================================
// TABLA 3.6: combos (bundle de servicios rastreado — ver
// docs/02-arquitectura-y-db/Plan_Multi_Industria_Fase4_CombosGruposTemplates.md)
// ============================================================================
// "Bundle rastreado": la cita agenda el combo como un bloque, pero al cobrar cada
// servicio interno se sigue itemizando por separado (detallesTransaccion) para
// reportes y comisión — ver combo_servicios y transacciones.service.ts.

export const combos = pgTable('combos', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  nombre: varchar('nombre', { length: 255 }).notNull(),
  precioTotal: decimal('precio_total', { precision: 10, scale: 2 }).notNull(),
  // NULL = usar la suma de duracionMinutos de los servicios del combo.
  duracionAjustadaMinutos: integer('duracion_ajustada_minutos'),
  activo: boolean('activo').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ============================================================================
// TABLA 3.7: combo_servicios (líneas del combo)
// ============================================================================
// Desviación deliberada del diseño (que proponía PK compuesta combo_id+servicio_id):
// se usa id surrogate + unique(comboId, servicioId), consistente con el resto del
// esquema (ninguna otra tabla usa PK compuesta) y con tenantId propio para que la
// policy RLS sea directa, igual que detalles_transaccion.

export const comboServicios = pgTable(
  'combo_servicios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => barberias.id, { onDelete: 'cascade' }),
    comboId: uuid('combo_id')
      .notNull()
      .references(() => combos.id, { onDelete: 'cascade' }),
    servicioId: uuid('servicio_id')
      .notNull()
      .references(() => servicios.id),
    orden: integer('orden').notNull().default(0),
    // Porción del precioTotal atribuida a este servicio — usada para poblar
    // detallesTransaccion (y por tanto la comisión) al cobrar el combo.
    precioAsignado: decimal('precio_asignado', {
      precision: 10,
      scale: 2,
    }).notNull(),
  },
  (table) => ({
    comboServicioUnico: unique().on(table.comboId, table.servicioId),
  }),
);

// ============================================================================
// TABLA 4: clientes
// ============================================================================

export const clientes = pgTable(
  'clientes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => barberias.id, { onDelete: 'cascade' }),
    telefonoWhatsapp: varchar('telefono_whatsapp', { length: 30 }).notNull(),
    nombreCompleto: varchar('nombre_completo', { length: 255 }),
    empleadoFrecuenteId: uuid('empleado_frecuente_id').references(
      () => usuarios.id,
    ),
    notasPreferencia: text('notas_preferencia'),
    totalAsistencias: integer('total_asistencias').notNull().default(0),
    ausenciasStrikes: integer('ausencias_strikes').notNull().default(0),
    totalGastado: decimal('total_gastado', { precision: 12, scale: 2 })
      .notNull()
      .default('0'),
    emailFacturacion: varchar('email_facturacion', { length: 255 }),
    bloqueado: boolean('bloqueado').notNull().default(false),
    aceptaMarketing: boolean('acepta_marketing').notNull().default(false),
    ultimoMensajeRecibidoAt: timestamp('ultimo_mensaje_recibido_at', {
      withTimezone: true,
    }),
    // Multi-industria: campos estructurados específicos del vertical (ej. nombre_mascota/raza
    // en veterinarias, alergias en clínicas) sin normalizar una tabla nueva por industria.
    datosAdicionales: jsonb('datos_adicionales').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    telefonoPorTenantUnico: unique().on(table.tenantId, table.telefonoWhatsapp),
  }),
);

// ============================================================================
// TABLA 4.5: pacientes (sujeto del servicio, opcional — veterinaria/clínica)
// ============================================================================
// Ver docs/02-arquitectura-y-db/Plan_Multi_Industria_Fase3_DatosPorVertical.md.
// Barbería/salón no usan esta tabla: el cliente sigue siendo el sujeto, sin cambios.

export const pacientes = pgTable(
  'pacientes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => barberias.id, { onDelete: 'cascade' }),
    clienteId: uuid('cliente_id')
      .notNull()
      .references(() => clientes.id, { onDelete: 'cascade' }),
    nombre: varchar('nombre', { length: 255 }).notNull(),
    camposPersonalizados: jsonb('campos_personalizados').notNull().default({}),
    carnetToken: varchar('carnet_token', { length: 64 }),
    numeroExpediente: integer('numero_expediente').notNull().default(0),
    activo: boolean('activo').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    idxPacientesCarnetToken: uniqueIndex('idx_pacientes_carnet_token').on(
      table.carnetToken,
    ),
    idxPacientesTenantNumeroExpediente: uniqueIndex(
      'idx_pacientes_tenant_numero_expediente',
    ).on(table.tenantId, table.numeroExpediente),
  }),
);

// Contador interno de número de expediente por negocio (gestionado solo por trigger SQL)
export const pacientesExpedienteContadores = pgTable(
  'pacientes_expediente_contadores',
  {
    tenantId: uuid('tenant_id')
      .primaryKey()
      .references(() => barberias.id, { onDelete: 'cascade' }),
    ultimoNumero: integer('ultimo_numero').notNull().default(0),
  },
);

// ============================================================================
// TABLA 4.5: pacientes_fotos (foto JPEG de la mascota, solo veterinaria)
// ============================================================================

export const pacientesFotos = pgTable('pacientes_fotos', {
  pacienteId: uuid('paciente_id')
    .primaryKey()
    .references(() => pacientes.id, { onDelete: 'cascade' }),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  imagen: bytea('imagen').notNull(),
  subidoPor: uuid('subido_por').references(() => usuarios.id),
  actualizadoAt: timestamp('actualizado_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Logo del negocio subido como archivo (JPEG/PNG, máx. 300 KB). Tabla aparte
// 1:1 con barberias para no cargar el binario en las lecturas normales; la
// lectura pública por slug pasa por la función SQL logo_negocio_publico().
export const barberiasLogos = pgTable('barberias_logos', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  imagen: bytea('imagen').notNull(),
  tipo: varchar('tipo', { length: 20 }).notNull(),
  subidoPor: uuid('subido_por').references(() => usuarios.id),
  actualizadoAt: timestamp('actualizado_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ============================================================================
// TABLA 5: citas (núcleo operativo)
// ============================================================================

export const citas = pgTable(
  'citas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => barberias.id, { onDelete: 'cascade' }),
    clienteId: uuid('cliente_id').references(() => clientes.id),
    empleadoId: uuid('empleado_id')
      .notNull()
      .references(() => usuarios.id),
    // Exactamente uno de servicioId/comboId debe estar presente — regla de aplicación
    // (no constraint SQL, a propósito, ver Plan_Multi_Industria_Fase4_CombosGruposTemplates.md §2).
    servicioId: uuid('servicio_id').references(() => servicios.id),
    comboId: uuid('combo_id').references(() => combos.id),
    // Multi-industria: sujeto del servicio cuando no es el cliente mismo (mascota/paciente).
    // Nula siempre para barbería/salón; requerida a nivel de aplicación para veterinaria/clínica.
    pacienteId: uuid('paciente_id').references(() => pacientes.id),
    // Citas grupales (cliente + acompañante): NULL = cita individual, sin cambios.
    // Mismo valor en 2+ citas = una sola visita para UX/cobro conjunto (ver transacciones
    // .grupoReservaId). No afecta el motor de disponibilidad — es puramente de presentación/cobro.
    grupoReservaId: uuid('grupo_reserva_id'),
    inicioEstimado: timestamp('inicio_estimado', {
      withTimezone: true,
    }).notNull(),
    finEstimado: timestamp('fin_estimado', { withTimezone: true }).notNull(),
    inicioReal: timestamp('inicio_real', { withTimezone: true }),
    finReal: timestamp('fin_real', { withTimezone: true }),
    origen: origenCitaEnum('origen').notNull(),
    estado: estadoCitaEnum('estado').notNull().default('programada'),
    idempotencyKey: varchar('idempotency_key', { length: 255 })
      .notNull()
      .unique(),
    tokenCliente: varchar('token_cliente', { length: 255 }),
    tokenExpiraEn: timestamp('token_expira_en', { withTimezone: true }),
    // Multi-industria: nota por visita (ej. evolución clínica), distinta de
    // clientes.notasPreferencia que vive a nivel de perfil, no por cita puntual.
    notas: text('notas'),
    // Fase 2.3 — confirmación obligatoria (ver Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §2).
    // Flag independiente del estado_cita (no interfiere con la máquina de estados existente).
    confirmada: boolean('confirmada').notNull().default(false),
    // Cuándo se encoló/envió el pedido de confirmación — evita reenviar duplicado si el job corre 2 veces.
    confirmacionSolicitadaEn: timestamp('confirmacion_solicitada_en', {
      withTimezone: true,
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    idxCitasTenantEmpleadoInicio: index('idx_citas_tenant_empleado_inicio').on(
      table.tenantId,
      table.empleadoId,
      table.inicioEstimado,
    ),
    idxCitasGrupoReserva: index('idx_citas_grupo_reserva').on(
      table.grupoReservaId,
    ),
  }),
);

// ============================================================================
// TABLA 5.5: notas_clinicas (historial estructurado, confidencial por autor)
// ============================================================================
// Confidencialidad NO es una policy RLS — es un filtro de servicio (ver
// notas-clinicas.service.ts), igual al patrón ya usado en citas por empleado.

export const notasClinicas = pgTable('notas_clinicas', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  // Nula en las consultas registradas sin cita (veterinaria).
  citaId: uuid('cita_id').references(() => citas.id, { onDelete: 'cascade' }),
  pacienteId: uuid('paciente_id')
    .notNull()
    .references(() => pacientes.id, { onDelete: 'cascade' }),
  empleadoId: uuid('empleado_id')
    .notNull()
    .references(() => usuarios.id), // autor / profesional responsable
  motivo: text('motivo'),
  diagnostico: text('diagnostico'),
  tratamiento: text('tratamiento'),
  proximaRevisionEn: date('proxima_revision_en'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ============================================================================
// TABLA 5.5a: recetas (veterinaria — se anulan, no se editan ni se borran)
// ============================================================================

export interface MedicamentoReceta {
  nombre: string;
  dosis: string;
  frecuencia: string;
  duracion: string;
  indicaciones?: string;
}

export const recetas = pgTable(
  'recetas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => barberias.id, { onDelete: 'cascade' }),
    pacienteId: uuid('paciente_id')
      .notNull()
      .references(() => pacientes.id, { onDelete: 'cascade' }),
    notaId: uuid('nota_id').references(() => notasClinicas.id, {
      onDelete: 'set null',
    }),
    empleadoId: uuid('empleado_id')
      .notNull()
      .references(() => usuarios.id), // autor
    fecha: date('fecha').notNull(),
    medicamentos: jsonb('medicamentos').$type<MedicamentoReceta[]>().notNull(),
    indicaciones: varchar('indicaciones', { length: 2000 }),
    anuladaAt: timestamp('anulada_at', { withTimezone: true }),
    anuladaPor: uuid('anulada_por').references(() => usuarios.id),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    idxRecetasTenantPaciente: index('idx_recetas_tenant_paciente').on(
      table.tenantId,
      table.pacienteId,
    ),
  }),
);

// ============================================================================
// TABLA 5.5b: registros_salud (carnet de salud veterinario — vacunas, desparasitación, controles)
// ============================================================================

export const registrosSalud = pgTable(
  'registros_salud',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => barberias.id, { onDelete: 'cascade' }),
    pacienteId: uuid('paciente_id')
      .notNull()
      .references(() => pacientes.id, { onDelete: 'cascade' }),
    tipo: varchar('tipo', { length: 20 }).notNull(),
    fecha: date('fecha').notNull(),
    nombre: varchar('nombre', { length: 150 }),
    lote: varchar('lote', { length: 60 }),
    fechaCaducidad: date('fecha_caducidad'),
    pesoLb: decimal('peso_lb', { precision: 6, scale: 2 }),
    temperaturaC: decimal('temperatura_c', { precision: 4, scale: 1 }),
    proximaDosis: date('proxima_dosis'),
    notas: varchar('notas', { length: 1000 }),
    externo: boolean('externo').notNull().default(false),
    empleadoId: uuid('empleado_id')
      .notNull()
      .references(() => usuarios.id),
    avisoEnviadoAt: timestamp('aviso_enviado_at', { withTimezone: true }),
    anuladoAt: timestamp('anulado_at', { withTimezone: true }),
    anuladoPor: uuid('anulado_por').references(() => usuarios.id),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    idxRegistrosSaludTenantPaciente: index(
      'idx_registros_salud_tenant_paciente',
    ).on(table.tenantId, table.pacienteId),
    idxRegistrosSaludTenantProxima: index(
      'idx_registros_salud_tenant_proxima',
    ).on(table.tenantId, table.proximaDosis),
  }),
);

// ============================================================================
// TABLA 5.6: inasistencias (historial con fechas — Fase 2.3, ver
// Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §5). clientes.ausenciasStrikes
// se mantiene como contador rápido; esta tabla respalda el detalle por fecha.
// Insert-only: se escribe en los mismos 2 puntos donde hoy se incrementa el
// contador (citas.service.ts:cambiarEstado y citas.processor.ts:handleCancelacionRetraso).
// ============================================================================

export const inasistencias = pgTable('inasistencias', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  clienteId: uuid('cliente_id')
    .notNull()
    .references(() => clientes.id, { onDelete: 'cascade' }),
  citaId: uuid('cita_id')
    .notNull()
    .references(() => citas.id, { onDelete: 'cascade' }),
  fecha: timestamp('fecha', { withTimezone: true }).notNull(), // inicioEstimado de la cita a la que faltó
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const inasistenciasRelations = relations(inasistencias, ({ one }) => ({
  barberia: one(barberias, {
    fields: [inasistencias.tenantId],
    references: [barberias.id],
  }),
  cliente: one(clientes, {
    fields: [inasistencias.clienteId],
    references: [clientes.id],
  }),
  cita: one(citas, { fields: [inasistencias.citaId], references: [citas.id] }),
}));

// ============================================================================
// TABLA 6: transacciones (append-only — finanzas + DGI)
// ============================================================================

export const transacciones = pgTable(
  'transacciones',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => barberias.id, { onDelete: 'cascade' }),
    citaId: uuid('cita_id').references(() => citas.id), // NULLABLE para ventas directas de mostrador o cobro de grupo
    // Citas grupales: tag compartido cuando esta transacción cubre 2+ citas del mismo
    // grupoReservaId en un solo checkout. citaId queda NULL en ese caso — cada cita del
    // grupo se enlaza vía detallesTransaccion.citaId, no aquí (ver transacciones.service.ts).
    grupoReservaId: uuid('grupo_reserva_id'),
    idempotencyKey: varchar('idempotency_key', { length: 255 })
      .notNull()
      .unique(),
    metodoPago: metodoPagoEnum('metodo_pago').notNull(),
    totalFacturado: decimal('total_facturado', {
      precision: 10,
      scale: 2,
    }).notNull(),
    montoEfectivoIngresado: decimal('monto_efectivo_ingresado', {
      precision: 10,
      scale: 2,
    }),
    comisionEmpleado: decimal('comision_empleado', {
      precision: 10,
      scale: 2,
    }).notNull(),
    propinaEmpleado: decimal('propina_empleado', { precision: 10, scale: 2 })
      .notNull()
      .default('0'),
    estadoDgi: estadoDgiEnum('estado_dgi').notNull().default('pendiente'),
    numeroFacturaDgi: varchar('numero_factura_dgi', { length: 100 }),
    rucCliente: varchar('ruc_cliente', { length: 50 }),
    nombreFiscalCliente: varchar('nombre_fiscal_cliente', { length: 255 }),
    yappyOrderId: varchar('yappy_order_id', { length: 15 }),
    yappyTransactionId: varchar('yappy_transaction_id', { length: 255 }),
    yappyWebhookReceivedAt: timestamp('yappy_webhook_received_at', {
      withTimezone: true,
    }),
    yappyWebhookPayload: jsonb('yappy_webhook_payload'),
    confirmadoPorId: uuid('confirmado_por_id').references(() => usuarios.id),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    idxTransaccionesTenantCreated: index('idx_transacciones_tenant_created').on(
      table.tenantId,
      table.createdAt,
    ),
  }),
);

// ============================================================================
// TABLA 6.5: detalles_transaccion (líneas de venta itemizadas)
// ============================================================================

export const detallesTransaccion = pgTable('detalles_transaccion', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  transaccionId: uuid('transaccion_id')
    .notNull()
    .references(() => transacciones.id, { onDelete: 'cascade' }),
  tipoItem: tipoItemEnum('tipo_item').notNull(),
  servicioId: uuid('servicio_id').references(() => servicios.id),
  productoId: uuid('producto_id').references(() => productos.id),
  // Qué cita generó esta línea de servicio — poblado siempre que se conoce la cita, no
  // solo en cobro grupal: un combo genera varias líneas para la misma cita, y este campo
  // permite deduplicarlas al contar citas en reportes.service.ts. NULL en líneas de producto.
  citaId: uuid('cita_id').references(() => citas.id),
  // Citas grupales (cobro conjunto): qué empleado realizó este servicio puntual, para
  // atribuir comisión correctamente cuando el grupo tiene empleados distintos. NULL en
  // transacciones de un solo empleado — los reportes usan este valor con fallback a
  // cita.empleadoId (ver reportes.service.ts).
  empleadoId: uuid('empleado_id').references(() => usuarios.id),
  cantidad: integer('cantidad').notNull().default(1),
  precioUnitario: decimal('precio_unitario', {
    precision: 10,
    scale: 2,
  }).notNull(),
  subtotal: decimal('subtotal', { precision: 10, scale: 2 }).notNull(),
  comisionAplicada: decimal('comision_aplicada', { precision: 10, scale: 2 })
    .notNull()
    .default('0'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ============================================================================
// TABLA 7: horarios (disponibilidad base por empleado)
// ============================================================================

export const horarios = pgTable('horarios', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  empleadoId: uuid('empleado_id')
    .notNull()
    .references(() => usuarios.id),
  diaSemana: diaSemanaEnum('dia_semana').notNull(),
  horaInicio: time('hora_inicio').notNull(),
  horaFin: time('hora_fin').notNull(),
  horaAlmuerzoInicio: time('hora_almuerzo_inicio'),
  horaAlmuerzoFin: time('hora_almuerzo_fin'),
  activo: boolean('activo').notNull().default(true),
});

// ============================================================================
// TABLA 7b: horarios_local (disponibilidad base del negocio)
// ============================================================================

export const horariosLocal = pgTable(
  'horarios_local',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => barberias.id, { onDelete: 'cascade' }),
    diaSemana: diaSemanaEnum('dia_semana').notNull(),
    horaInicio: time('hora_inicio').notNull(),
    horaFin: time('hora_fin').notNull(),
    horaAlmuerzoInicio: time('hora_almuerzo_inicio'),
    horaAlmuerzoFin: time('hora_almuerzo_fin'),
    activo: boolean('activo').notNull().default(true),
  },
  (table) => [
    unique('uq_horarios_local_tenant_dia').on(table.tenantId, table.diaSemana),
  ],
);

// ============================================================================
// TABLA 8: bloqueos_temporales (locks dinámicos de agenda)
// ============================================================================

export const bloqueosTemporales = pgTable('bloqueos_temporales', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  empleadoId: uuid('empleado_id')
    .notNull()
    .references(() => usuarios.id),
  inicio: timestamp('inicio', { withTimezone: true }).notNull(),
  fin: timestamp('fin', { withTimezone: true }).notNull(),
  tipo: tipoBloqueoEnum('tipo').notNull(),
  expiraEn: timestamp('expira_en', { withTimezone: true }),
  origen: origenBloqueoEnum('origen').notNull(),
  notas: text('notas'),
});

// ============================================================================
// TABLA 9: audit_logs (trazabilidad inmutable — insert-only)
// ============================================================================

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').references(() => barberias.id), // nullable: acciones globales del sistema
  usuarioId: uuid('usuario_id').references(() => usuarios.id),
  tablaAfectada: varchar('tabla_afectada', { length: 100 }).notNull(),
  registroId: uuid('registro_id').notNull(),
  accion: accionAuditEnum('accion').notNull(),
  payloadAntes: jsonb('payload_antes'),
  payloadDespues: jsonb('payload_despues'),
  ipOrigen: varchar('ip_origen', { length: 45 }).notNull(),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ============================================================================
// TABLA 10: whatsapp_config (instancia Evolution API por tenant)
// ============================================================================

export const whatsappConfig = pgTable('whatsapp_config', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  numeroWhatsapp: varchar('numero_whatsapp', { length: 30 }).notNull(),
  evolutionInstanceName: varchar('evolution_instance_name', {
    length: 255,
  }).notNull(),
  evolutionServerUrl: text('evolution_server_url').notNull(),
  estado: estadoWhatsappEnum('estado').notNull().default('pendiente_qr'),
  ultimoPing: timestamp('ultimo_ping', { withTimezone: true }),
  qrCodeUrl: text('qr_code_url'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ============================================================================
// TABLA 11: cierres_de_caja (arqueo diario — cierre ciego)
// ============================================================================

export const cierresDeCaja = pgTable('cierres_de_caja', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  declaradoPorId: uuid('declarado_por_id')
    .notNull()
    .references(() => usuarios.id),
  fechaCierre: date('fecha_cierre').notNull(),
  efectivoDeclarado: decimal('efectivo_declarado', {
    precision: 10,
    scale: 2,
  }).notNull(),
  efectivoEsperado: decimal('efectivo_esperado', {
    precision: 10,
    scale: 2,
  }).notNull(),
  // `diferencia` se genera en Postgres como columna calculada — ver migración SQL.
  estado: estadoCierreEnum('estado').notNull(),
  notasAdmin: text('notas_admin'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ============================================================================
// TABLA 12: plantillas_whatsapp
// ============================================================================

export const plantillasWhatsapp = pgTable('plantillas_whatsapp', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  tipo: tipoPlantillaEnum('tipo').notNull(),
  contenido: text('contenido').notNull(),
  activo: boolean('activo').notNull().default(true),
});

// ============================================================================
// TABLA 13: yappy_config
// ============================================================================

export const yappyConfig = pgTable('yappy_config', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  modo: yappyModoEnum('modo').notNull().default('manual'),
  numeroPersonal: varchar('numero_personal', { length: 30 }),
  merchantId: varchar('merchant_id', { length: 255 }),
  secretKeyCifrada: text('secret_key_cifrada'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ============================================================================
// RELATIONS (para queries anidadas con db.query.*)
// ============================================================================

export const barberiasRelations = relations(barberias, ({ many, one }) => ({
  usuarios: many(usuarios),
  servicios: many(servicios),
  productos: many(productos),
  clientes: many(clientes),
  citas: many(citas),
  pacientes: many(pacientes),
  whatsappConfig: one(whatsappConfig),
  yappyConfig: one(yappyConfig),
  horariosLocal: many(horariosLocal),
}));

export const usuariosRelations = relations(usuarios, ({ one, many }) => ({
  barberia: one(barberias, {
    fields: [usuarios.tenantId],
    references: [barberias.id],
  }),
  horarios: many(horarios),
  citasComoEmpleado: many(citas),
}));

export const productosRelations = relations(productos, ({ one, many }) => ({
  barberia: one(barberias, {
    fields: [productos.tenantId],
    references: [barberias.id],
  }),
  detalles: many(detallesTransaccion),
}));

export const clientesRelations = relations(clientes, ({ one, many }) => ({
  barberia: one(barberias, {
    fields: [clientes.tenantId],
    references: [barberias.id],
  }),
  empleadoFrecuente: one(usuarios, {
    fields: [clientes.empleadoFrecuenteId],
    references: [usuarios.id],
  }),
  citas: many(citas),
  pacientes: many(pacientes),
}));

export const pacientesRelations = relations(pacientes, ({ one, many }) => ({
  barberia: one(barberias, {
    fields: [pacientes.tenantId],
    references: [barberias.id],
  }),
  cliente: one(clientes, {
    fields: [pacientes.clienteId],
    references: [clientes.id],
  }),
  citas: many(citas),
  notasClinicas: many(notasClinicas),
  registrosSalud: many(registrosSalud),
}));

export const citasRelations = relations(citas, ({ one }) => ({
  barberia: one(barberias, {
    fields: [citas.tenantId],
    references: [barberias.id],
  }),
  cliente: one(clientes, {
    fields: [citas.clienteId],
    references: [clientes.id],
  }),
  empleado: one(usuarios, {
    fields: [citas.empleadoId],
    references: [usuarios.id],
  }),
  servicio: one(servicios, {
    fields: [citas.servicioId],
    references: [servicios.id],
  }),
  combo: one(combos, { fields: [citas.comboId], references: [combos.id] }),
  paciente: one(pacientes, {
    fields: [citas.pacienteId],
    references: [pacientes.id],
  }),
  transaccion: one(transacciones, {
    fields: [citas.id],
    references: [transacciones.citaId],
  }),
}));

export const combosRelations = relations(combos, ({ one, many }) => ({
  barberia: one(barberias, {
    fields: [combos.tenantId],
    references: [barberias.id],
  }),
  servicios: many(comboServicios),
}));

export const comboServiciosRelations = relations(comboServicios, ({ one }) => ({
  barberia: one(barberias, {
    fields: [comboServicios.tenantId],
    references: [barberias.id],
  }),
  combo: one(combos, {
    fields: [comboServicios.comboId],
    references: [combos.id],
  }),
  servicio: one(servicios, {
    fields: [comboServicios.servicioId],
    references: [servicios.id],
  }),
}));

export const notasClinicasRelations = relations(notasClinicas, ({ one }) => ({
  barberia: one(barberias, {
    fields: [notasClinicas.tenantId],
    references: [barberias.id],
  }),
  cita: one(citas, { fields: [notasClinicas.citaId], references: [citas.id] }),
  paciente: one(pacientes, {
    fields: [notasClinicas.pacienteId],
    references: [pacientes.id],
  }),
  empleado: one(usuarios, {
    fields: [notasClinicas.empleadoId],
    references: [usuarios.id],
  }),
}));

export const registrosSaludRelations = relations(registrosSalud, ({ one }) => ({
  barberia: one(barberias, {
    fields: [registrosSalud.tenantId],
    references: [barberias.id],
  }),
  paciente: one(pacientes, {
    fields: [registrosSalud.pacienteId],
    references: [pacientes.id],
  }),
  empleado: one(usuarios, {
    fields: [registrosSalud.empleadoId],
    references: [usuarios.id],
  }),
  anulador: one(usuarios, {
    fields: [registrosSalud.anuladoPor],
    references: [usuarios.id],
  }),
}));

export const transaccionesRelations = relations(
  transacciones,
  ({ one, many }) => ({
    barberia: one(barberias, {
      fields: [transacciones.tenantId],
      references: [barberias.id],
    }),
    cita: one(citas, {
      fields: [transacciones.citaId],
      references: [citas.id],
    }),
    detalles: many(detallesTransaccion),
  }),
);

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  barberia: one(barberias, {
    fields: [auditLogs.tenantId],
    references: [barberias.id],
  }),
  usuario: one(usuarios, {
    fields: [auditLogs.usuarioId],
    references: [usuarios.id],
  }),
}));

export const horariosLocalRelations = relations(horariosLocal, ({ one }) => ({
  barberia: one(barberias, {
    fields: [horariosLocal.tenantId],
    references: [barberias.id],
  }),
}));

export const bloqueosTemporalesRelations = relations(
  bloqueosTemporales,
  ({ one }) => ({
    barberia: one(barberias, {
      fields: [bloqueosTemporales.tenantId],
      references: [barberias.id],
    }),
    empleado: one(usuarios, {
      fields: [bloqueosTemporales.empleadoId],
      references: [usuarios.id],
    }),
  }),
);

export const detallesTransaccionRelations = relations(
  detallesTransaccion,
  ({ one }) => ({
    barberia: one(barberias, {
      fields: [detallesTransaccion.tenantId],
      references: [barberias.id],
    }),
    transaccion: one(transacciones, {
      fields: [detallesTransaccion.transaccionId],
      references: [transacciones.id],
    }),
    servicio: one(servicios, {
      fields: [detallesTransaccion.servicioId],
      references: [servicios.id],
    }),
    producto: one(productos, {
      fields: [detallesTransaccion.productoId],
      references: [productos.id],
    }),
    cita: one(citas, {
      fields: [detallesTransaccion.citaId],
      references: [citas.id],
    }),
    empleado: one(usuarios, {
      fields: [detallesTransaccion.empleadoId],
      references: [usuarios.id],
    }),
  }),
);

// ============================================================================
// TABLA 18: trabajos_importacion (auditoría y estado de cargas masivas)
// ============================================================================

export const trabajosImportacion = pgTable('trabajos_importacion', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => barberias.id, { onDelete: 'cascade' }),
  iniciadoPorId: uuid('iniciado_por_id').references(() => usuarios.id, {
    onDelete: 'set null',
  }),
  tipo: tipoImportacionEnum('tipo').notNull(),
  nombreArchivo: varchar('nombre_archivo', { length: 255 }).notNull(),
  estado: estadoTrabajoImportacionEnum('estado')
    .notNull()
    .default('procesando'),
  totalFilas: integer('total_filas').notNull().default(0),
  filasCreadas: integer('filas_creadas').notNull().default(0),
  filasActualizadas: integer('filas_actualizadas').notNull().default(0),
  filasConError: integer('filas_con_error').notNull().default(0),
  detalleErrores: jsonb('detalle_errores').default([]),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  completadoAt: timestamp('completado_at', { withTimezone: true }),
});

export const trabajosImportacionRelations = relations(
  trabajosImportacion,
  ({ one }) => ({
    barberia: one(barberias, {
      fields: [trabajosImportacion.tenantId],
      references: [barberias.id],
    }),
    iniciadoPor: one(usuarios, {
      fields: [trabajosImportacion.iniciadoPorId],
      references: [usuarios.id],
    }),
  }),
);

// ============================================================================
// TABLA 19: plataforma_admins (Administradores globales del SaaS - fuera de RLS)
// ============================================================================

export const plataformaAdmins = pgTable('plataforma_admins', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  totpSecretCifrado: text('totp_secret_cifrado').notNull(),
  totpHabilitado: boolean('totp_habilitado').notNull().default(true),
  activo: boolean('activo').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ============================================================================
// TABLA 20: alertas_seguridad (observabilidad de seguridad y salud del SaaS)
// ============================================================================

export const alertasSeguridad = pgTable('alertas_seguridad', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').references(() => barberias.id, {
    onDelete: 'cascade',
  }),
  tipo: varchar('tipo', { length: 50 }).notNull(),
  nivel: varchar('nivel', { length: 20 }).notNull().default('info'),
  mensaje: text('mensaje').notNull(),
  metadatos: jsonb('metadatos').default({}),
  atendida: boolean('atendida').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const alertasSeguridadRelations = relations(
  alertasSeguridad,
  ({ one }) => ({
    barberia: one(barberias, {
      fields: [alertasSeguridad.tenantId],
      references: [barberias.id],
    }),
  }),
);
