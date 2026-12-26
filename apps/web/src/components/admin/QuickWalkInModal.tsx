'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { UserPlus, PawPrint, Users, Trash2 } from 'lucide-react';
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
import { Switch } from '@/components/ui/switch';
import { MAX_ESPECIE_PACIENTE, MAX_NOMBRE_PACIENTE, reservaClienteSchema } from '@/lib/types';
import { coincideTelefonoExactoPorDigitos } from '@/lib/telefono';
import { formatNumeroExpediente, normalizarNombreSalud } from '@/lib/carnet-salud';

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
  numeroExpediente?: number;
}

function formatOpcionPaciente(paciente: Paciente): string {
  const exp = formatNumeroExpediente(paciente.numeroExpediente);
  return exp ? `${paciente.nombre} (${exp})` : paciente.nombre;
}

interface ClienteEncontrado {
  id: string;
  telefonoWhatsapp?: string;
  nombreCompleto?: string | null;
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
const TELEFONO_LOOKUP_DEBOUNCE_MS = 300;

function esMismoTelefonoBusqueda(a: string, b: string): boolean {
  const trimA = a.trim();
  const trimB = b.trim();
  if (!trimA || !trimB) return false;
  return trimA === trimB || coincideTelefonoExactoPorDigitos(trimA, trimB);
}

// ¿Se escribió un nombre que no es el del dueño del teléfono? Ignora tildes y mayúsculas.
function esOtroNombre(registrado: string | null | undefined, escrito: string): boolean {
  const a = normalizarNombreSalud(registrado);
  const b = normalizarNombreSalud(escrito);
  return Boolean(a && b && a !== b);
}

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
  const { industria, terminologiaCliente, terminologiaEmpleado, configCamposPersonalizados } =
    useTenant();
  const mostrarPaciente = requierePaciente(industria);
  const esVeterinaria = industria === 'veterinaria';
  const mostrarMotivo = requiereMotivo(industria);
  const campoEspecie = esVeterinaria
    ? configCamposPersonalizados.find((c) => c.entidad === 'paciente' && c.clave === 'especie')
    : undefined;
  const especieRequerida = Boolean(campoEspecie?.requerido);

  const [nombreCompleto, setNombreCompleto] = useState('');
  const [telefonoWhatsapp, setTelefonoWhatsapp] = useState('');
  const [telefonoTouched, setTelefonoTouched] = useState(false);
  const [servicioId, setServicioId] = useState('');
  const [empleadoId, setEmpleadoId] = useState(empleados[0]?.id || '');
  // La lista de empleados puede llegar después del montaje (el modal se monta al abrirse):
  // si no hay uno elegido, asignar el primero para que el valor del estado coincida con lo visible.
  useEffect(() => {
    if (!empleadoId && empleados.length > 0) setEmpleadoId(empleados[0].id);
  }, [empleados, empleadoId]);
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
  const [sinMascota, setSinMascota] = useState(false);
  const [agregandoMascota, setAgregandoMascota] = useState(false);
  const [nuevaMascotaNombre, setNuevaMascotaNombre] = useState('');
  const [nuevaMascotaEspecie, setNuevaMascotaEspecie] = useState('');
  const [clienteExistenteId, setClienteExistenteId] = useState('');
  const [clienteEncontrado, setClienteEncontrado] = useState<ClienteEncontrado | null>(null);
  const [acompanantes, setAcompanantes] = useState<Acompanante[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  // Mostrar el error donde el usuario lo pueda ver: el formulario hace scroll y el botón está abajo.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [error]);
  const buscarSeqRef = useRef(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ultimaBusquedaRef = useRef('');
  const clienteExistenteIdRef = useRef('');
  const nombreCompletoRef = useRef('');
  const nombreAutocompletadoRef = useRef(false);
  const sinMascotaRef = useRef(false);
  const nuevaMascotaNombreRef = useRef('');
  const bloqueTelefonoRef = useRef<HTMLDivElement>(null);

  const actualizarNombre = useCallback((valor: string, autocompletado: boolean) => {
    nombreCompletoRef.current = valor;
    nombreAutocompletadoRef.current = autocompletado;
    setNombreCompleto(valor);
  }, []);

  const actualizarSinMascota = useCallback((valor: boolean) => {
    sinMascotaRef.current = valor;
    setSinMascota(valor);
  }, []);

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

  const telefonoValidation = reservaClienteSchema.shape.telefono.safeParse(telefonoWhatsapp);
  const telefonoEsValido = telefonoValidation.success;
  const telefonoError =
    !clienteEncontrado &&
    (telefonoWhatsapp.length > 0 || telefonoTouched) &&
    !telefonoValidation.success
      ? telefonoValidation.error.issues[0]?.message
      : undefined;

  const cancelarDebounceTelefono = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const buscarClientePorTelefono = useCallback(
    async (rawTelefono: string) => {
      const trimmed = rawTelefono.trim();
      if (!trimmed || esMismoTelefonoBusqueda(ultimaBusquedaRef.current, trimmed)) return;

      ultimaBusquedaRef.current = trimmed;
      const seq = ++buscarSeqRef.current;

      try {
        const resultados = await fetchApi<ClienteEncontrado[]>(
          `/clientes?q=${encodeURIComponent(trimmed)}`,
        );
        if (seq !== buscarSeqRef.current) return;

        const match =
          resultados.find(
            (c) =>
              !c.telefonoWhatsapp ||
              coincideTelefonoExactoPorDigitos(c.telefonoWhatsapp, trimmed),
          ) ?? null;

        if (match) {
          const mismoCliente = match.id === clienteExistenteIdRef.current;
          if (!mismoCliente) {
            setAcompanantes((prev) =>
              prev.some((a) => a.pacienteId) ? prev.map((a) => ({ ...a, pacienteId: '' })) : prev,
            );
          }
          clienteExistenteIdRef.current = match.id;
          setClienteEncontrado(match);
          setClienteExistenteId(match.id);
          if (match.nombreCompleto) {
            if (!nombreCompletoRef.current.trim() || nombreAutocompletadoRef.current) {
              actualizarNombre(match.nombreCompleto, true);
            }
          } else if (nombreAutocompletadoRef.current) {
            actualizarNombre('', false);
          }
          if (!mostrarPaciente) return;
          const pacientes = await fetchApi<Paciente[]>(`/pacientes?clienteId=${match.id}`);
          if (seq !== buscarSeqRef.current) return;

          const lista = pacientes || [];
          setPacientesDelCliente(lista);
          if (mismoCliente) {
            setPacienteId((prev) => (prev && lista.some((p) => p.id === prev) ? prev : ''));
            return;
          }
          const tieneMascotaEscrita = nuevaMascotaNombreRef.current.trim().length > 0;
          setPacienteId('');
          setAgregandoMascota(lista.length > 0 && tieneMascotaEscrita);
          if (lista.length > 0 && !sinMascotaRef.current && !tieneMascotaEscrita) {
            actualizarSinMascota(false);
          }
        } else {
          clienteExistenteIdRef.current = '';
          setClienteEncontrado(null);
          setClienteExistenteId('');
          setPacientesDelCliente([]);
          setPacienteId('');
          setAgregandoMascota(false);
          setAcompanantes((prev) =>
            prev.some((a) => a.pacienteId) ? prev.map((a) => ({ ...a, pacienteId: '' })) : prev,
          );
          if (nombreAutocompletadoRef.current) {
            actualizarNombre('', false);
          }
        }
      } catch (err) {
        if (seq !== buscarSeqRef.current) return;
        ultimaBusquedaRef.current = '';
        console.error('Error buscando cliente/pacientes existentes:', err);
      }
    },
    [mostrarPaciente, actualizarNombre, actualizarSinMascota],
  );

  useEffect(() => {
    cancelarDebounceTelefono();
    if (!telefonoEsValido) return;
    const trimmed = telefonoWhatsapp.trim();
    if (!trimmed || esMismoTelefonoBusqueda(ultimaBusquedaRef.current, trimmed)) return;

    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      void buscarClientePorTelefono(telefonoWhatsapp);
    }, TELEFONO_LOOKUP_DEBOUNCE_MS);

    return cancelarDebounceTelefono;
  }, [telefonoWhatsapp, telefonoEsValido, buscarClientePorTelefono, cancelarDebounceTelefono]);

  useEffect(() => {
    return () => {
      buscarSeqRef.current += 1;
      cancelarDebounceTelefono();
    };
  }, [cancelarDebounceTelefono]);

  const handleTelefonoBlur = () => {
    setTelefonoTouched(true);
    cancelarDebounceTelefono();
    if (!telefonoWhatsapp.trim()) return;
    void buscarClientePorTelefono(telefonoWhatsapp);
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
    if (!nombreCompleto.trim() || !telefonoWhatsapp.trim() || !servicioId || !empleadoId || !fecha || !inicioHora) {
      setError('Por favor completa todos los campos requeridos');
      return;
    }

    let telefonoLimpio: string | undefined;
    if (!clienteEncontrado) {
      const telefonoResult = reservaClienteSchema.shape.telefono.safeParse(telefonoWhatsapp);
      if (!telefonoResult.success) {
        setTelefonoTouched(true);
        setError(telefonoResult.error.issues[0]?.message || 'Verifica el número ingresado');
        return;
      }
      telefonoLimpio = telefonoResult.data;
    }
    if (acompanantes.some((a) => !a.servicioId || !a.empleadoId)) {
      setError('Completa el servicio y empleado de cada acompañante, o quítalo de la lista.');
      return;
    }
    if (mostrarMotivo && (!notas.trim() || acompanantes.some((a) => !a.notas.trim()))) {
      setError('Indica el motivo de la visita para cada persona.');
      return;
    }

    const pideNuevaMascota =
      esVeterinaria &&
      !sinMascota &&
      (!clienteExistenteId || pacientesDelCliente.length === 0 || agregandoMascota);
    const nombreMascotaLimpio = nuevaMascotaNombre.trim().replace(/\s+/g, ' ');
    const especieMascotaLimpia = nuevaMascotaEspecie.trim().replace(/\s+/g, ' ');

    if (pideNuevaMascota) {
      if (!nombreMascotaLimpio) {
        setError('Indica el nombre de la mascota o marca "Sin mascota".');
        return;
      }
      if (nombreMascotaLimpio.length > MAX_NOMBRE_PACIENTE) {
        setError(`El nombre de la mascota no puede superar los ${MAX_NOMBRE_PACIENTE} caracteres.`);
        return;
      }
      if (campoEspecie && especieRequerida && !especieMascotaLimpia) {
        setError('Indica la especie de la mascota para continuar.');
        return;
      }
      if (especieMascotaLimpia.length > MAX_ESPECIE_PACIENTE) {
        setError(`La especie no puede superar los ${MAX_ESPECIE_PACIENTE} caracteres.`);
        return;
      }
    }

    cancelarDebounceTelefono();
    buscarSeqRef.current += 1;
    setIsLoading(true);
    setError('');

    try {
      // 1. Reutilizar cliente ya encontrado o crear/buscar por teléfono
      let clienteId: string;
      if (clienteEncontrado) {
        clienteId = clienteEncontrado.id;
      } else {
        try {
          const nuevoCliente = await fetchApi<Partial<ClienteEncontrado> & { id: string }>(
            '/clientes',
            {
              method: 'POST',
              body: JSON.stringify({
                nombreCompleto: nombreCompleto.trim(),
                telefonoWhatsapp: telefonoLimpio,
              }),
            },
          );
          const clienteResuelto: ClienteEncontrado = {
            ausenciasStrikes: 0,
            bloqueado: false,
            telefonoWhatsapp: telefonoLimpio,
            nombreCompleto: nombreCompleto.trim(),
            ...nuevoCliente,
          };
          clienteExistenteIdRef.current = clienteResuelto.id;
          ultimaBusquedaRef.current = telefonoWhatsapp.trim();
          setClienteEncontrado(clienteResuelto);
          setClienteExistenteId(clienteResuelto.id);
          clienteId = clienteResuelto.id;
        } catch (err) {
          // Si el cliente ya existe (409 Conflict), buscar por teléfono
          const resultados = await fetchApi<ClienteEncontrado[]>(
            `/clientes?q=${encodeURIComponent(telefonoLimpio!)}`,
          );
          const match = resultados.find(
            (c) =>
              !c.telefonoWhatsapp ||
              coincideTelefonoExactoPorDigitos(c.telefonoWhatsapp, telefonoLimpio!),
          );
          if (match && esOtroNombre(match.nombreCompleto, nombreCompleto)) {
            // Se confirmó antes de que llegara la búsqueda: mostrar el aviso (y las
            // mascotas del cliente) y esperar a que se vuelva a confirmar.
            ultimaBusquedaRef.current = '';
            await buscarClientePorTelefono(telefonoWhatsapp);
            bloqueTelefonoRef.current?.scrollIntoView?.({ block: 'center' });
            return;
          }
          if (match) {
            clienteExistenteIdRef.current = match.id;
            ultimaBusquedaRef.current = telefonoWhatsapp.trim();
            setClienteEncontrado(match);
            setClienteExistenteId(match.id);
            clienteId = match.id;
          } else {
            throw err;
          }
        }
      }

      // 2. Armar fecha y hora exactas (compartida por la persona principal y sus
      // acompañantes — walk-in "ahora mismo", no una secuencia con horarios distintos).
      // En veterinaria, si corresponde mascota nueva, se envía pacienteNombre/pacienteEspecie
      // para que el backend la cree o reutilice dentro de la transacción de la cita.
      const resolvedPacienteId = esVeterinaria && sinMascota ? '' : pacienteId;
      const [yyyy, monthIndex, dd] = fecha.split('-').map(Number);
      const [hh, mm] = inicioHora.split(':').map(Number);
      const inicioEstimado = new Date(yyyy, monthIndex - 1, dd, hh, mm).toISOString();

      const citaPrincipal = {
        clienteId,
        empleadoId,
        servicioId,
        ...(pideNuevaMascota
          ? {
              pacienteNombre: nombreMascotaLimpio,
              ...(especieMascotaLimpia && { pacienteEspecie: especieMascotaLimpia }),
            }
          : mostrarPaciente && resolvedPacienteId
            ? { pacienteId: resolvedPacienteId }
            : {}),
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
      protegerDatos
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

        <form
          onSubmit={handleSubmit}
          onFocus={(e) => {
            // Con el teclado del móvil abierto, el campo enfocado no debe quedar tapado.
            const campo = e.target as HTMLElement;
            if (campo.matches('input, select, textarea')) {
              campo.scrollIntoView?.({ block: 'center' });
            }
          }}
          noValidate
          className="flex flex-1 min-h-0 max-h-[calc(90dvh-7rem)] flex-col overflow-y-auto sm:max-h-[calc(85vh-6rem)]"
        >
          <DialogBody className="space-y-4">
            {error && (
              <div ref={errorRef}>
                <Alert variant="destructive">{error}</Alert>
              </div>
            )}

            <Field label={`Nombre (${terminologiaCliente.toLowerCase()})`} required>
              <Input
                type="text"
                required
                placeholder="Ej. Pedro Gómez"
                value={nombreCompleto}
                onChange={(e) => actualizarNombre(e.target.value, false)}
              />
            </Field>

            <div ref={bloqueTelefonoRef} className="space-y-2">
              <Field label="Teléfono WhatsApp" required error={telefonoError}>
                <Input
                  type="tel"
                  required
                  leadingIcon={
                    <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground tabular-nums">
                      +507
                      <span aria-hidden="true" className="h-4 w-px bg-border" />
                    </span>
                  }
                  className="pl-[4.5rem]"
                  placeholder="Ej. 6123-4567"
                  value={telefonoWhatsapp}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    if (
                      nextVal !== telefonoWhatsapp &&
                      !esMismoTelefonoBusqueda(telefonoWhatsapp, nextVal)
                    ) {
                      buscarSeqRef.current += 1;
                      ultimaBusquedaRef.current = '';
                      clienteExistenteIdRef.current = '';
                      setClienteEncontrado(null);
                      setClienteExistenteId('');
                      setPacientesDelCliente([]);
                      setPacienteId('');
                      setAgregandoMascota(false);
                      setAcompanantes((prev) =>
                        prev.some((a) => a.pacienteId)
                          ? prev.map((a) => ({ ...a, pacienteId: '' }))
                          : prev,
                      );
                      if (nombreAutocompletadoRef.current) {
                        actualizarNombre('', false);
                      }
                    }
                    setTelefonoWhatsapp(nextVal);
                  }}
                  onBlur={handleTelefonoBlur}
                />
              </Field>

              {clienteEncontrado &&
                esOtroNombre(clienteEncontrado.nombreCompleto, nombreCompleto) && (
                  <Alert variant="warning">
                    Este teléfono ya está registrado a nombre de{' '}
                    <strong>{clienteEncontrado.nombreCompleto}</strong>. La cita quedará a su
                    nombre; si es otra persona, usa otro teléfono.
                  </Alert>
                )}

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
              <div className="space-y-2">
                {esVeterinaria ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                        <PawPrint className="size-3.5 text-outline" aria-hidden="true" />
                        <span>Mascota</span>
                      </div>
                      {clienteExistenteId && pacientesDelCliente.length > 0 && (
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          onClick={() => {
                            if (agregandoMascota) {
                              setAgregandoMascota(false);
                              actualizarSinMascota(false);
                            } else {
                              setAgregandoMascota(true);
                              actualizarSinMascota(false);
                              setPacienteId('');
                            }
                          }}
                          className="h-auto min-h-0 px-0 py-0.5 text-xs"
                        >
                          {agregandoMascota ? 'Elegir existente' : '+ Añadir otra mascota'}
                        </Button>
                      )}
                    </div>

                    {clienteExistenteId && pacientesDelCliente.length > 0 && !agregandoMascota ? (
                      <Select
                        aria-label="Mascota"
                        value={pacienteId}
                        onChange={(e) => {
                          setPacienteId(e.target.value);
                          actualizarSinMascota(e.target.value === '');
                        }}
                      >
                        <option value="">Sin mascota</option>
                        {pacientesDelCliente.map((p) => (
                          <option key={p.id} value={p.id}>
                            {formatOpcionPaciente(p)}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <div className="space-y-3 rounded-xl border border-border bg-surface p-3">
                        <Switch
                          id="walkin-sin-mascota"
                          checked={sinMascota}
                          onCheckedChange={(checked) => {
                            actualizarSinMascota(checked);
                            if (checked) {
                              setPacienteId('');
                              setError('');
                            }
                          }}
                          label="Sin mascota"
                          description="Marca esta opción si no se atenderá a una mascota específica"
                        />

                        {!sinMascota && (
                          <div className="space-y-3 pt-1 border-t border-border">
                            <Field id="walkin-mascota-nombre" label="Nombre de la mascota" required>
                              <Input
                                type="text"
                                required
                                maxLength={MAX_NOMBRE_PACIENTE}
                                placeholder="Ej. Firulais, Luna"
                                value={nuevaMascotaNombre}
                                onChange={(e) => {
                                  nuevaMascotaNombreRef.current = e.target.value;
                                  setNuevaMascotaNombre(e.target.value);
                                }}
                              />
                            </Field>

                            {campoEspecie && (
                              <Field
                                id="walkin-mascota-especie"
                                label={campoEspecie.etiqueta}
                                required={especieRequerida}
                              >
                                <Input
                                  type="text"
                                  required={especieRequerida}
                                  maxLength={MAX_ESPECIE_PACIENTE}
                                  placeholder="Ej. Perro, Gato"
                                  value={nuevaMascotaEspecie}
                                  onChange={(e) => setNuevaMascotaEspecie(e.target.value)}
                                />
                              </Field>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <>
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
                              {formatOpcionPaciente(p)}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No tiene pacientes registrados todavía — agrégalo desde Clientes.
                        </p>
                      )
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Escribe el teléfono para buscar su ficha y pacientes registrados.
                      </p>
                    )}
                  </>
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
                                {formatOpcionPaciente(p)}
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
