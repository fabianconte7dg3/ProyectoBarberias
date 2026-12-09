import { formatFechaCorta, formatNumeroExpediente } from './carnet-salud';

export interface Consulta {
  id: string;
  citaId: string | null;
  motivo: string | null;
  diagnostico: string | null;
  tratamiento: string | null;
  proximaRevisionEn: string | null;
  createdAt: string;
  empleadoNombre: string | null;
}

export interface Medicamento {
  nombre: string;
  dosis: string;
  frecuencia: string;
  duracion: string;
  indicaciones?: string;
}

export interface Receta {
  id: string;
  fecha: string;
  medicamentos: Medicamento[];
  indicaciones: string | null;
  anuladaAt: string | null;
  empleadoNombre: string | null;
}

export interface RecetaDetalle extends Receta {
  negocio: {
    nombre: string;
    telefono: string | null;
    ruc: string | null;
    direccion: string | null;
  };
  mascota: { nombre: string; especie: string | null; numeroExpediente: number };
  dueno: { nombre: string | null; telefono: string };
  profesional: { nombre: string | null; registroProfesional: string | null };
}

/** Texto de la receta para enviarla por WhatsApp (la persona decide si lo envía). */
export function construirTextoReceta(r: RecetaDetalle): string {
  const mascota = [r.mascota.especie, formatNumeroExpediente(r.mascota.numeroExpediente)]
    .filter(Boolean)
    .join(', ');
  const medicamentos = r.medicamentos.map((m, i) =>
    [
      `${i + 1}. ${m.nombre}`,
      `   Dosis: ${m.dosis}`,
      `   Frecuencia: ${m.frecuencia}`,
      `   Duración: ${m.duracion}`,
      m.indicaciones ? `   ${m.indicaciones}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  );
  const { nombre, registroProfesional } = r.profesional;

  return [
    `Receta de ${r.negocio.nombre}${r.negocio.telefono ? ` (${r.negocio.telefono})` : ''}`,
    `Fecha: ${formatFechaCorta(r.fecha)}`,
    `Mascota: ${r.mascota.nombre}${mascota ? ` (${mascota})` : ''}`,
    '',
    ...medicamentos,
    r.indicaciones ? `\nIndicaciones: ${r.indicaciones}` : '',
    '',
    `${nombre ?? ''}${registroProfesional ? ` · Idoneidad ${registroProfesional}` : ''}`,
  ]
    .join('\n')
    .trim();
}
