// Multi-industria (Fase 2.1): industrias cuyo sujeto de servicio es un
// paciente/mascota propio, distinto del cliente que agenda. Ver
// docs/02-arquitectura-y-db/Plan_Multi_Industria_Fase3_DatosPorVertical.md.
const INDUSTRIAS_CON_PACIENTES = new Set(['veterinaria', 'clinica_medica']);

export function requierePaciente(industria: string): boolean {
  return INDUSTRIAS_CON_PACIENTES.has(industria);
}

export function tieneCarnetSalud(industria: string): boolean {
  return industria === 'veterinaria';
}

// Fase 2.3: mismas industrias hoy, pero es un concepto distinto (motivo de la
// visita vs. sujeto del servicio) — ver CitasService.INDUSTRIAS_QUE_EXIGEN_MOTIVO
// en el backend y Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §6.
const INDUSTRIAS_QUE_EXIGEN_MOTIVO = new Set(['veterinaria', 'clinica_medica']);

export function requiereMotivo(industria: string): boolean {
  return INDUSTRIAS_QUE_EXIGEN_MOTIVO.has(industria);
}

export interface TerminologiaAtencion {
  esBarberia: boolean;
  enCursoLabel: string;
  enCursoBadgeLabel: string;
  enCursoAriaLabel: string;
  iniciarAtencionLabel: string;
  miEspacioLabel: string;
  nadieEnEspacioLabel: string;
  cargandoMiEspacioLabel: string;
  reglaUnSoloEnAtencion: string;
}

const TERMINOLOGIA_ATENCION_BARBERIA: TerminologiaAtencion = {
  esBarberia: true,
  enCursoLabel: 'En silla',
  enCursoBadgeLabel: 'En la silla',
  enCursoAriaLabel: 'Cliente en silla',
  iniciarAtencionLabel: 'Pasar a silla',
  miEspacioLabel: 'Mi silla',
  nadieEnEspacioLabel: 'Nadie en la silla',
  cargandoMiEspacioLabel: 'Cargando Mi silla...',
  reglaUnSoloEnAtencion: 'Cobra o finaliza la atención en silla antes de pasar a otro cliente.',
};

const TERMINOLOGIA_ATENCION_NEUTRA: TerminologiaAtencion = {
  esBarberia: false,
  enCursoLabel: 'En atención',
  enCursoBadgeLabel: 'En atención',
  enCursoAriaLabel: 'Atención en curso',
  iniciarAtencionLabel: 'Iniciar atención',
  miEspacioLabel: 'Mi turno',
  nadieEnEspacioLabel: 'Sin atención en curso',
  cargandoMiEspacioLabel: 'Cargando Mi turno...',
  reglaUnSoloEnAtencion: 'Cobra o finaliza la atención en curso antes de pasar a otro turno.',
};

export function getTerminologiaAtencion(industria: string): TerminologiaAtencion {
  return industria === 'barberia'
    ? TERMINOLOGIA_ATENCION_BARBERIA
    : TERMINOLOGIA_ATENCION_NEUTRA;
}
