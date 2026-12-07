import React, { useState, useEffect, useCallback } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { Clock, Calendar, Save, Plus, RefreshCw } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { useTenant } from '@/lib/tenant-context';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';

interface HorariosModalProps {
  isOpen: boolean;
  empleadoId: string;
  empleadoNombre: string;
  onClose: () => void;
}

type DiaSemana = 'lunes' | 'martes' | 'miercoles' | 'jueves' | 'viernes' | 'sabado' | 'domingo';

const DIAS_SEMANA_CONFIG: { key: DiaSemana; label: string }[] = [
  { key: 'lunes', label: 'Lunes' },
  { key: 'martes', label: 'Martes' },
  { key: 'miercoles', label: 'Miércoles' },
  { key: 'jueves', label: 'Jueves' },
  { key: 'viernes', label: 'Viernes' },
  { key: 'sabado', label: 'Sábado' },
  { key: 'domingo', label: 'Domingo' },
];

interface DiaState {
  diaSemana: DiaSemana;
  activo: boolean;
  horaInicio: string;
  horaFin: string;
  horaAlmuerzoInicio: string;
  horaAlmuerzoFin: string;
}

// Lo que devuelve GET /horarios/empleado/:id. Los horarios de almuerzo son opcionales:
// el backend los deja en null cuando el empleado no tiene pausa configurada.
interface HorarioApi {
  diaSemana: string;
  activo: boolean;
  horaInicio?: string | null;
  horaFin?: string | null;
  horaAlmuerzoInicio?: string | null;
  horaAlmuerzoFin?: string | null;
}

interface BloqueoItem {
  id: string;
  inicio: string;
  fin: string;
  tipo: string;
  notas?: string;
}

const LABEL_TIPO_BLOQUEO: Record<string, string> = {
  vacaciones: 'Vacaciones',
  permiso_personal: 'Permiso Personal',
  emergencia: 'Emergencia / Médico',
  mantenimiento: 'Capacitación / Evento',
};

// Normaliza horas con segundos (p. ej. "09:00:00" de Postgres) a "HH:mm".
function normalizarHoraHHmm(valor?: string | null): string {
  if (!valor) return '';
  const trimmed = valor.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
  if (match) {
    return `${match[1].padStart(2, '0')}:${match[2]}`;
  }
  return trimmed;
}

export function HorariosModal({ isOpen, empleadoId, empleadoNombre, onClose }: HorariosModalProps) {
  const { terminologiaEmpleado } = useTenant();
  const [activeTab, setActiveTab] = useState<'semanal' | 'bloqueos'>('semanal');
  const [dias, setDias] = useState<Record<DiaSemana, DiaState>>({
    lunes: { diaSemana: 'lunes', activo: true, horaInicio: '09:00', horaFin: '19:00', horaAlmuerzoInicio: '13:00', horaAlmuerzoFin: '14:00' },
    martes: { diaSemana: 'martes', activo: true, horaInicio: '09:00', horaFin: '19:00', horaAlmuerzoInicio: '13:00', horaAlmuerzoFin: '14:00' },
    miercoles: { diaSemana: 'miercoles', activo: true, horaInicio: '09:00', horaFin: '19:00', horaAlmuerzoInicio: '13:00', horaAlmuerzoFin: '14:00' },
    jueves: { diaSemana: 'jueves', activo: true, horaInicio: '09:00', horaFin: '19:00', horaAlmuerzoInicio: '13:00', horaAlmuerzoFin: '14:00' },
    viernes: { diaSemana: 'viernes', activo: true, horaInicio: '09:00', horaFin: '19:00', horaAlmuerzoInicio: '13:00', horaAlmuerzoFin: '14:00' },
    sabado: { diaSemana: 'sabado', activo: true, horaInicio: '09:00', horaFin: '18:00', horaAlmuerzoInicio: '13:00', horaAlmuerzoFin: '14:00' },
    domingo: { diaSemana: 'domingo', activo: false, horaInicio: '09:00', horaFin: '17:00', horaAlmuerzoInicio: '', horaAlmuerzoFin: '' },
  });

  const [bloqueos, setBloqueos] = useState<BloqueoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [sinHorarioGuardado, setSinHorarioGuardado] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Formulario nuevo bloqueo
  const [bloqueoInicio, setBloqueoInicio] = useState('');
  const [bloqueoFin, setBloqueoFin] = useState('');
  const [bloqueoTipo, setBloqueoTipo] = useState('vacaciones');
  const [bloqueoNotas, setBloqueoNotas] = useState('');

  const loadHorarioAndBloqueos = useCallback(async (): Promise<void> => {
    setLoading(true);
    setSinHorarioGuardado(false);
    setError('');
    setSuccessMsg('');
    try {
      const [resHorarios, resBloqueos] = await Promise.all([
        fetchApi<HorarioApi[]>(`/horarios/empleado/${empleadoId}`),
        fetchApi<BloqueoItem[]>(`/horarios/bloqueos/${empleadoId}`),
      ]);

      if (resHorarios && resHorarios.length > 0) {
        setSinHorarioGuardado(false);
        setDias((prev) => {
          const next = { ...prev };
          DIAS_SEMANA_CONFIG.forEach((d) => {
            next[d.key] = { ...next[d.key], activo: false };
          });

          resHorarios.forEach((h) => {
            const k = h.diaSemana as DiaSemana;
            if (next[k]) {
              next[k] = {
                diaSemana: k,
                activo: h.activo,
                horaInicio: normalizarHoraHHmm(h.horaInicio) || '09:00',
                horaFin: normalizarHoraHHmm(h.horaFin) || '19:00',
                horaAlmuerzoInicio: normalizarHoraHHmm(h.horaAlmuerzoInicio),
                horaAlmuerzoFin: normalizarHoraHHmm(h.horaAlmuerzoFin),
              };
            }
          });
          return next;
        });
      } else {
        setSinHorarioGuardado(true);
      }

      setBloqueos(resBloqueos || []);
    } catch (err) {
      console.error('Error cargando horario de empleado:', err);
      setSinHorarioGuardado(false);
      setError(mensajeDeError(err) || 'Error al cargar horario.');
    } finally {
      setLoading(false);
    }
  }, [empleadoId]);

  useEffect(() => {
    if (!isOpen || !empleadoId) return;
    void (async () => {
      await loadHorarioAndBloqueos();
    })();
  }, [isOpen, empleadoId, loadHorarioAndBloqueos]);

  if (!isOpen) return null;

  const handleToggleDia = (key: DiaSemana) => {
    setDias((prev) => ({
      ...prev,
      [key]: { ...prev[key], activo: !prev[key].activo },
    }));
  };

  const handleChangeDia = (key: DiaSemana, field: keyof DiaState, val: string) => {
    setDias((prev) => ({
      ...prev,
      [key]: { ...prev[key], [field]: val },
    }));
  };

  const handleSaveHorarioSemanal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      const diasActivos = Object.values(dias)
        .filter((d) => d.activo)
        .map((d) => {
          const horaAlmuerzoInicio = normalizarHoraHHmm(d.horaAlmuerzoInicio);
          const horaAlmuerzoFin = normalizarHoraHHmm(d.horaAlmuerzoFin);
          return {
            diaSemana: d.diaSemana,
            horaInicio: normalizarHoraHHmm(d.horaInicio),
            horaFin: normalizarHoraHHmm(d.horaFin),
            horaAlmuerzoInicio: horaAlmuerzoInicio || undefined,
            horaAlmuerzoFin: horaAlmuerzoFin || undefined,
          };
        });

      await fetchApi(`/horarios/empleado/${empleadoId}`, {
        method: 'POST',
        body: JSON.stringify({ dias: diasActivos }),
      });

      const sinDiasActivos = diasActivos.length === 0;
      setSinHorarioGuardado(sinDiasActivos);
      setSuccessMsg(
        sinDiasActivos
          ? 'Horario semanal eliminado: sin días activos no habrá turnos disponibles.'
          : 'Jornada laboral semanal guardada correctamente.',
      );
    } catch (err) {
      console.error('Error guardando horario:', err);
      setError(mensajeDeError(err) || 'Error al guardar horario.');
    } finally {
      setSaving(false);
    }
  };

  const handleCrearBloqueo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bloqueoInicio || !bloqueoFin) {
      setError('Debes especificar fecha/hora de inicio y fin para el bloqueo.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      await fetchApi('/horarios/bloqueos', {
        method: 'POST',
        body: JSON.stringify({
          empleadoId,
          inicio: new Date(bloqueoInicio).toISOString(),
          fin: new Date(bloqueoFin).toISOString(),
          tipo: bloqueoTipo,
          motivo: bloqueoNotas,
        }),
      });

      setSuccessMsg('Bloqueo temporal registrado.');
      setBloqueoInicio('');
      setBloqueoFin('');
      setBloqueoNotas('');
      loadHorarioAndBloqueos();
    } catch (err) {
      console.error('Error creando bloqueo:', err);
      setError(mensajeDeError(err) || 'Error al crear bloqueo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="lg" className="overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="size-4 text-primary" aria-hidden="true" />
            <span>Horarios de {empleadoNombre}</span>
          </DialogTitle>
          <DialogDescription>
            Configura la jornada semanal regular y los bloqueos o vacaciones.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as 'semanal' | 'bloqueos')}
          className="flex flex-1 min-h-0 flex-col gap-0"
        >
          <div className="px-5 bg-surface/60">
            <TabsList variant="underline">
              <TabsTrigger value="semanal">
                <Clock className="size-3.5" aria-hidden="true" />
                <span>Plantilla Semanal Regular</span>
              </TabsTrigger>
              <TabsTrigger value="bloqueos">
                <Calendar className="size-3.5" aria-hidden="true" />
                <span>Bloqueos y Vacaciones</span>
              </TabsTrigger>
            </TabsList>
          </div>

          {loading ? (
            <DialogBody>
              <div className="py-10 flex items-center justify-center gap-2 text-muted-foreground text-xs font-medium">
                <RefreshCw className="animate-spin text-primary size-4" aria-hidden="true" />
                <span>Cargando horario del empleado...</span>
              </div>
            </DialogBody>
          ) : (
            <>
              <TabsContent value="semanal" className="flex flex-1 min-h-0 flex-col rounded-none">
                <form onSubmit={handleSaveHorarioSemanal} className="flex flex-1 min-h-0 flex-col">
                  <DialogBody className="space-y-4">
                    {error && (
                      <Alert variant="destructive" onDismiss={() => setError('')}>
                        {error}
                      </Alert>
                    )}

                    {successMsg && (
                      <Alert variant="success" onDismiss={() => setSuccessMsg('')}>
                        {successMsg}
                      </Alert>
                    )}

                    {sinHorarioGuardado && (
                      <Alert variant="warning">
                        Este horario aún no está guardado: los clientes no verán turnos hasta que
                        actives al menos un día y pulses <strong>Guardar Horario Semanal</strong>.
                      </Alert>
                    )}

                    <p className="text-xs text-muted-foreground">
                      Define los días laborables, el horario de atención y el receso de almuerzo
                      para {empleadoNombre}.
                    </p>

                    <div className="space-y-2">
                      {DIAS_SEMANA_CONFIG.map(({ key, label }) => {
                        const d = dias[key];
                        return (
                          <div
                            key={key}
                            className={`rounded-xl border p-3 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                              d.activo
                                ? 'border-border bg-card'
                                : 'border-border/70 bg-surface text-muted-foreground'
                            }`}
                          >
                            <div className="flex items-center justify-between lg:justify-start gap-3 min-w-36">
                              <Switch
                                id={`dia-${key}`}
                                checked={d.activo}
                                onCheckedChange={() => handleToggleDia(key)}
                                aria-label={label}
                              />
                              <label
                                htmlFor={`dia-${key}`}
                                className="text-sm font-medium text-foreground cursor-pointer select-none"
                              >
                                {label}
                              </label>
                            </div>

                            {d.activo ? (
                              <div className="flex flex-wrap items-center gap-3">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs text-muted-foreground font-medium">
                                    Turno:
                                  </span>
                                  <input
                                    type="time"
                                    required
                                    aria-label={`Inicio turno ${label}`}
                                    value={d.horaInicio}
                                    onChange={(e) =>
                                      handleChangeDia(key, 'horaInicio', e.target.value)
                                    }
                                    className="h-9 rounded-lg border border-input bg-card px-2 text-xs font-mono text-foreground tabular focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
                                  />
                                  <span className="text-muted-foreground text-xs">-</span>
                                  <input
                                    type="time"
                                    required
                                    aria-label={`Fin turno ${label}`}
                                    value={d.horaFin}
                                    onChange={(e) => handleChangeDia(key, 'horaFin', e.target.value)}
                                    className="h-9 rounded-lg border border-input bg-card px-2 text-xs font-mono text-foreground tabular focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
                                  />
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs text-muted-foreground font-medium">
                                    Almuerzo:
                                  </span>
                                  <input
                                    type="time"
                                    aria-label={`Inicio almuerzo ${label}`}
                                    value={d.horaAlmuerzoInicio}
                                    onChange={(e) =>
                                      handleChangeDia(key, 'horaAlmuerzoInicio', e.target.value)
                                    }
                                    className="h-9 rounded-lg border border-input bg-card px-2 text-xs font-mono text-foreground tabular focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
                                  />
                                  <span className="text-muted-foreground text-xs">-</span>
                                  <input
                                    type="time"
                                    aria-label={`Fin almuerzo ${label}`}
                                    value={d.horaAlmuerzoFin}
                                    onChange={(e) =>
                                      handleChangeDia(key, 'horaAlmuerzoFin', e.target.value)
                                    }
                                    className="h-9 rounded-lg border border-input bg-card px-2 text-xs font-mono text-foreground tabular focus-visible:outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                No laborable (Cerrado)
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </DialogBody>

                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={onClose}>
                      Cancelar
                    </Button>
                    <Button type="submit" loading={saving}>
                      <Save className="size-4" aria-hidden="true" />
                      <span>{saving ? 'Guardando...' : 'Guardar Horario Semanal'}</span>
                    </Button>
                  </DialogFooter>
                </form>
              </TabsContent>

              <TabsContent value="bloqueos" className="flex flex-1 min-h-0 flex-col rounded-none">
                <DialogBody className="space-y-5">
                  {error && (
                    <Alert variant="destructive" onDismiss={() => setError('')}>
                      {error}
                    </Alert>
                  )}

                  {successMsg && (
                    <Alert variant="success" onDismiss={() => setSuccessMsg('')}>
                      {successMsg}
                    </Alert>
                  )}

                  <Card variant="surface" className="p-4">
                    <form onSubmit={handleCrearBloqueo} className="space-y-3.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <Plus className="size-3.5 text-primary" aria-hidden="true" />
                        <span>Agregar nuevo bloqueo o vacaciones</span>
                      </h3>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label="Fecha / Hora inicio" required>
                          <Input
                            type="datetime-local"
                            required
                            value={bloqueoInicio}
                            onChange={(e) => setBloqueoInicio(e.target.value)}
                            className="font-mono text-xs"
                          />
                        </Field>

                        <Field label="Fecha / Hora fin" required>
                          <Input
                            type="datetime-local"
                            required
                            value={bloqueoFin}
                            onChange={(e) => setBloqueoFin(e.target.value)}
                            className="font-mono text-xs"
                          />
                        </Field>

                        <Field label="Tipo de bloqueo">
                          <Select
                            value={bloqueoTipo}
                            onChange={(e) => setBloqueoTipo(e.target.value)}
                          >
                            <option value="vacaciones">Vacaciones</option>
                            <option value="permiso_personal">Permiso Personal</option>
                            <option value="emergencia">Emergencia / Médico</option>
                            <option value="mantenimiento">Capacitación / Evento</option>
                          </Select>
                        </Field>

                        <Field label="Notas / Motivo (opcional)">
                          <Input
                            type="text"
                            placeholder="ej. Viaje programado"
                            value={bloqueoNotas}
                            onChange={(e) => setBloqueoNotas(e.target.value)}
                          />
                        </Field>
                      </div>

                      <div className="flex justify-end pt-1">
                        <Button type="submit" size="sm" loading={saving}>
                          Registrar Bloqueo
                        </Button>
                      </div>
                    </form>
                  </Card>

                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Bloqueos vigentes
                    </h3>

                    {bloqueos.length === 0 ? (
                      <EmptyState
                        icon={<Calendar />}
                        title="Sin bloqueos vigentes"
                        description={`No hay bloqueos temporales vigentes para este ${terminologiaEmpleado.toLowerCase()}.`}
                      />
                    ) : (
                      <div className="space-y-2">
                        {bloqueos.map((b) => (
                          <div
                            key={b.id}
                            className="p-3.5 bg-card border border-border rounded-xl flex flex-col gap-1.5 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <Badge variant="primary" className="uppercase text-[11px]">
                                {LABEL_TIPO_BLOQUEO[b.tipo] ?? b.tipo}
                              </Badge>
                              <span className="font-mono text-muted-foreground tabular">
                                {new Date(b.inicio).toLocaleString()} —{' '}
                                {new Date(b.fin).toLocaleString()}
                              </span>
                            </div>
                            {b.notas && (
                              <p className="text-xs text-muted-foreground">{b.notas}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </DialogBody>

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={onClose}>
                    Cerrar
                  </Button>
                </DialogFooter>
              </TabsContent>
            </>
          )}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
