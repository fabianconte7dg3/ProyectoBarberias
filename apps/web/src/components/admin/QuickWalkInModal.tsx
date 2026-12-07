'use client';

import React, { useState, useEffect } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { UserPlus, Phone, PawPrint, Users, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import { fetchApi } from '@/lib/api';
import { useTenant } from '@/lib/tenant-context';
import { requierePaciente, requiereMotivo } from '@/lib/industrias';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';

interface Empleado {
  id: string;
  nombreCompleto: string;
}

interface Servicio {
  id: string;
  nombre: string;
  duracionMinutos: number;
  precioBase: number;
  activo: boolean;
}

interface Paciente {
  id: string;
  nombre: string;
}

interface ClienteEncontrado {
  id: string;
  ausenciasStrikes: number;
  bloqueado: boolean;
}

// Citas grupales (cliente + acompañante) — ver
// docs/02-arquitectura-y-db/Plan_Multi_Industria_Fase4_CombosGruposTemplates.md §3.
// Todos los acompañantes comparten fecha/hora con la persona principal (walk-in
// "ahora mismo", no una secuencia con horarios distintos — decisión de alcance).
interface Acompanante {
  pacienteId: string;
  servicioId: string;
  empleadoId: string;
  notas: string;
}

// Coherente con @ArrayMaxSize(10) en CreateCitasGrupalesDto (1 titular + hasta 9 acompañantes).
export const MAX_ACOMPANANTES_POR_GRUPO = 9;

interface QuickWalkInModalProps {
  onClose: () => void;
  onSuccess: () => void;
  empleados: Empleado[];
  initialDate?: Date;
}

export function QuickWalkInModal({
  onClose,
  onSuccess,
  empleados,
  initialDate,
}: QuickWalkInModalProps) {
  const { industria, terminologiaCliente, terminologiaEmpleado } = useTenant();
  const mostrarPaciente = requierePaciente(industria);
  const mostrarMotivo = requiereMotivo(industria);

  const [nombreCompleto, setNombreCompleto] = useState('');
  const [telefonoWhatsapp, setTelefonoWhatsapp] = useState('');
  const [servicioId, setServicioId] = useState('');
  const [empleadoId, setEmpleadoId] = useState(empleados[0]?.id || '');
  const [notas, setNotas] = useState('');

  // Prellenado de la apertura: el día que el admin está mirando en la agenda (o hoy)
  // y la hora actual. Antes lo hacía un efecto al abrir; ahora que el modal se monta
  // recién cuando se abre, el valor inicial alcanza.
  const [fecha, setFecha] = useState(() => format(initialDate || new Date(), 'yyyy-MM-dd'));
  const [inicioHora, setInicioHora] = useState(() => {
    const ahora = new Date();
    return `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`;
  });

  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [pacientesDelCliente, setPacientesDelCliente] = useState<Paciente[]>([]);
  const [pacienteId, setPacienteId] = useState('');
  const [clienteExistenteId, setClienteExistenteId] = useState('');
  const [clienteEncontrado, setClienteEncontrado] = useState<ClienteEncontrado | null>(null);
  const [acompanantes, setAcompanantes] = useState<Acompanante[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  // Solo la carga del catálogo: el resto del formulario ya nace prellenado en los
  // useState de arriba. El padre monta este modal únicamente cuando está abierto,
  // así que cada apertura es un montaje nuevo y no hace falta ningún efecto que
  // resetee el formulario (que era lo que provocaba renders en cascada).
  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        // Solo activos — /servicios retorna también inactivos para que el catálogo
        // admin pueda reactivarlos.
        const data = await fetchApi<Servicio[]>('/servicios');
        if (cancelado) return;
        const activos = data.filter((s) => s.activo);
        setServicios(activos);
        if (activos.length > 0) setServicioId(activos[0].id);
      } catch (err) {
        console.error('Error cargando servicios:', err);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, []);

  const handleTelefonoBlur = async () => {
    if (!telefonoWhatsapp.trim()) return;
    try {
      const resultados = await fetchApi<ClienteEncontrado[]>(
        `/clientes?q=${encodeURIComponent(telefonoWhatsapp.trim())}`,
      );
      if (resultados.length > 0) {
        setClienteEncontrado(resultados[0]);
        if (!mostrarPaciente) return;
        setClienteExistenteId(resultados[0].id);
        const pacientes = await fetchApi<Paciente[]>(
          `/pacientes?clienteId=${resultados[0].id}`,
        );
        setPacientesDelCliente(pacientes || []);
      } else {
        setClienteEncontrado(null);
        setClienteExistenteId('');
        setPacientesDelCliente([]);
      }
    } catch (err) {
      console.error('Error buscando cliente/pacientes existentes:', err);
    }
  };

  const handleAddAcompanante = () => {
    setAcompanantes((prev) => {
      if (prev.length >= MAX_ACOMPANANTES_POR_GRUPO) return prev;
      return [
        ...prev,
        { pacienteId: '', servicioId: servicios[0]?.id || '', empleadoId, notas: '' },
      ];
    });
  };

  const handleRemoveAcompanante = (idx: number) => {
    setAcompanantes((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAcompananteChange = (idx: number, campo: keyof Acompanante, valor: string) => {
    setAcompanantes((prev) => prev.map((a, i) => (i === idx ? { ...a, [campo]: valor } : a)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreCompleto || !telefonoWhatsapp || !servicioId || !empleadoId || !fecha || !inicioHora) {
      setError('Por favor completa todos los campos requeridos');
      return;
    }
    if (acompanantes.some((a) => !a.servicioId || !a.empleadoId)) {
      setError('Completa el servicio y empleado de cada acompañante, o quítalo de la lista.');
      return;
    }
    if (mostrarMotivo && (!notas.trim() || acompanantes.some((a) => !a.notas.trim()))) {
      setError('Indica el motivo de la visita para cada persona.');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      // 1. Crear o buscar cliente
      let clienteId: string;
      try {
        const nuevoCliente = await fetchApi<{ id: string }>('/clientes', {
          method: 'POST',
          body: JSON.stringify({ nombreCompleto, telefonoWhatsapp }),
        });
        clienteId = nuevoCliente.id;
      } catch (err) {
        // Si el cliente ya existe (409 Conflict), buscar por teléfono
        const resultados = await fetchApi<{ id: string }[]>(
          `/clientes?q=${encodeURIComponent(telefonoWhatsapp)}`,
        );
        if (resultados.length > 0) {
          clienteId = resultados[0].id;
        } else {
          throw err;
        }
      }

      // 2. Armar fecha y hora exactas (compartida por la persona principal y sus
      // acompañantes — walk-in "ahora mismo", no una secuencia con horarios distintos)
      const [yyyy, monthIndex, dd] = fecha.split('-').map(Number);
      const [hh, mm] = inicioHora.split(':').map(Number);
      const inicioEstimado = new Date(yyyy, monthIndex - 1, dd, hh, mm).toISOString();

      const citaPrincipal = {
        clienteId,
        empleadoId,
        servicioId,
        ...(mostrarPaciente && pacienteId && { pacienteId }),
        ...(notas.trim() && { notas: notas.trim() }),
        inicioEstimado,
        origen: 'walk_in' as const,
      };

      if (acompanantes.length === 0) {
        // 3a. Cita individual (comportamiento sin cambios)
        await fetchApi('/citas', {
          method: 'POST',
          body: JSON.stringify(citaPrincipal),
        });
      } else {
        // 3b. Cita grupal: la persona principal + cada acompañante, mismo cliente,
        // agrupadas por grupoReservaId generado en el servidor (transaccional — si
        // un horario choca, ningún acompañante queda a medio agendar).
        const citasGrupo = [
          citaPrincipal,
          ...acompanantes.map((a) => ({
            clienteId,
            empleadoId: a.empleadoId,
            servicioId: a.servicioId,
            ...(mostrarPaciente && a.pacienteId && { pacienteId: a.pacienteId }),
            ...(a.notas.trim() && { notas: a.notas.trim() }),
            inicioEstimado,
            origen: 'walk_in' as const,
          })),
        ];
        await fetchApi('/citas/grupo', {
          method: 'POST',
          body: JSON.stringify({ citas: citasGrupo }),
        });
      }

      onSuccess();
      onClose();
    } catch (err) {
      console.error('Error al agendar cita manual:', err);
      setError(mensajeDeError(err) || 'Error al agendar la cita');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isLoading) onClose();
      }}
      disablePointerDismissal={isLoading}
    >
      <DialogContent size="md" className="overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="size-4 text-primary shrink-0" aria-hidden="true" />
            <span>Nueva cita</span>
          </DialogTitle>
          <DialogDescription>
            Registra una cita manual o walk-in para atención presencial.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-1 min-h-0 flex-col">
          <DialogBody className="space-y-4">
            {error && <Alert variant="destructive">{error}</Alert>}

            <Field label={`Nombre del ${terminologiaCliente.toLowerCase()}`} required>
              <Input
                type="text"
                required
                placeholder="Ej. Pedro Gómez"
                value={nombreCompleto}
                onChange={(e) => setNombreCompleto(e.target.value)}
              />
            </Field>

            <div className="space-y-2">
              <Field label="Teléfono WhatsApp" required>
                <Input
                  type="tel"
                  required
                  leadingIcon={<Phone />}
                  placeholder="61234567"
                  value={telefonoWhatsapp}
                  onChange={(e) => setTelefonoWhatsapp(e.target.value)}
                  onBlur={handleTelefonoBlur}
                />
              </Field>

              {/* Alerta de inasistencias/bloqueo — no bloquea automático, solo informa al
                  staff (ver Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §3) */}
              {clienteEncontrado &&
                (clienteEncontrado.ausenciasStrikes > 0 || clienteEncontrado.bloqueado) && (
                  <Alert variant="warning">
                    {clienteEncontrado.bloqueado && 'Este cliente está bloqueado. '}
                    {clienteEncontrado.ausenciasStrikes > 0 &&
                      `${clienteEncontrado.ausenciasStrikes} ${
                        clienteEncontrado.ausenciasStrikes === 1
                          ? 'inasistencia registrada'
                          : 'inasistencias registradas'
                      }.`}
                  </Alert>
                )}
            </div>

            {/* Selección de Paciente (mascota) — solo industrias que lo requieren */}
            {mostrarPaciente && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                  <PawPrint className="size-3.5 text-outline" aria-hidden="true" />
                  <span>Paciente</span>
                </div>
                {clienteExistenteId ? (
                  pacientesDelCliente.length > 0 ? (
                    <Select
                      aria-label="Paciente"
                      value={pacienteId}
                      onChange={(e) => setPacienteId(e.target.value)}
                    >
                      <option value="">Sin especificar</option>
                      {pacientesDelCliente.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Este {terminologiaCliente.toLowerCase()} no tiene pacientes registrados todavía — agrégalo desde Clientes.
                    </p>
                  )
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Escribe el teléfono para buscar al {terminologiaCliente.toLowerCase()} y sus pacientes registrados.
                  </p>
                )}
              </div>
            )}

            <Field label={`${terminologiaEmpleado} asignado`} required>
              <Select value={empleadoId} onChange={(e) => setEmpleadoId(e.target.value)}>
                {empleados.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nombreCompleto}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Servicio" required>
              <Select value={servicioId} onChange={(e) => setServicioId(e.target.value)}>
                {servicios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} (${s.precioBase} · {s.duracionMinutos} min)
                  </option>
                ))}
              </Select>
            </Field>

            {mostrarMotivo && (
              <Field label="Motivo de la visita" required>
                <Textarea
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  placeholder="Ej. Chequeo de rutina, vacunación..."
                  rows={2}
                  className="min-h-16"
                />
              </Field>
            )}

            {/* Acompañantes (citas grupales) */}
            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                  <Users className="size-3.5 text-outline" aria-hidden="true" />
                  <span>Acompañantes</span>
                </span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={handleAddAcompanante}
                  disabled={acompanantes.length >= MAX_ACOMPANANTES_POR_GRUPO}
                  className="h-auto min-h-0 px-0 py-1 text-xs"
                >
                  + Agregar acompañante
                </Button>
              </div>

              {acompanantes.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  ¿Vino acompañado? Agrega otra persona para atenderla en la misma visita.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {acompanantes.map((a, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-border bg-surface p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-foreground">
                          Acompañante {idx + 1}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleRemoveAcompanante(idx)}
                          aria-label={`Quitar acompañante ${idx + 1}`}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      </div>

                      {mostrarPaciente &&
                        (pacientesDelCliente.length > 0 ? (
                          <Select
                            aria-label={`Paciente del acompañante ${idx + 1}`}
                            value={a.pacienteId}
                            onChange={(e) =>
                              handleAcompananteChange(idx, 'pacienteId', e.target.value)
                            }
                          >
                            <option value="">Sin especificar paciente</option>
                            {pacientesDelCliente.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.nombre}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            Escribe el teléfono arriba para elegir el paciente del acompañante.
                          </p>
                        ))}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <Select
                          aria-label={`Servicio del acompañante ${idx + 1}`}
                          value={a.servicioId}
                          onChange={(e) =>
                            handleAcompananteChange(idx, 'servicioId', e.target.value)
                          }
                        >
                          {servicios.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.nombre}
                            </option>
                          ))}
                        </Select>
                        <Select
                          aria-label={`${terminologiaEmpleado} del acompañante ${idx + 1}`}
                          value={a.empleadoId}
                          onChange={(e) =>
                            handleAcompananteChange(idx, 'empleadoId', e.target.value)
                          }
                        >
                          {empleados.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.nombreCompleto}
                            </option>
                          ))}
                        </Select>
                        {mostrarMotivo && (
                          <Textarea
                            value={a.notas}
                            onChange={(e) =>
                              handleAcompananteChange(idx, 'notas', e.target.value)
                            }
                            placeholder="Motivo de la visita"
                            rows={2}
                            className="sm:col-span-2 min-h-16"
                          />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Fecha y Hora de inicio */}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Fecha" required>
                <Input
                  type="date"
                  required
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                />
              </Field>

              <Field label="Hora de inicio" required>
                <Input
                  type="time"
                  required
                  value={inicioHora}
                  onChange={(e) => setInicioHora(e.target.value)}
                />
              </Field>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isLoading}>
              Cancelar
            </Button>
            <Button type="submit" loading={isLoading}>
              {isLoading ? 'Agendando...' : 'Confirmar cita'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
