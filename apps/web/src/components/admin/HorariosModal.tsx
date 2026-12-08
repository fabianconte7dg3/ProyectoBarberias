import React, { useState, useEffect, useCallback, useRef } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { Clock, Calendar, Save, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { fetchApi } from '@/lib/api';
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
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  aplicarHorariosApi,
  crearDiasPorDefecto,
  HorarioSemanalRows,
  serializarDiasParaGuardar,
  type DiaSemana,
  type DiaState,
  type HorarioApi,
} from './HorarioSemanalEditor';

interface HorariosModalProps {
  isOpen: boolean;
  empleadoId: string;
  empleadoNombre: string;
  onClose: () => void;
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

export function HorariosModal({ isOpen, empleadoId, empleadoNombre, onClose }: HorariosModalProps) {
  const [activeTab, setActiveTab] = useState<'semanal' | 'bloqueos'>('semanal');
  const [dias, setDias] = useState<Record<DiaSemana, DiaState>>(crearDiasPorDefecto);
  const [horarioLocalGuardado, setHorarioLocalGuardado] = useState<HorarioApi[]>([]);
  const [tieneHorarioPropio, setTieneHorarioPropio] = useState(false);
  const [usandoHorarioLocal, setUsandoHorarioLocal] = useState(false);

  const [bloqueos, setBloqueos] = useState<BloqueoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [sinHorarioGuardado, setSinHorarioGuardado] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmHeredarOpen, setConfirmHeredarOpen] = useState(false);
  const [bloqueoAEliminar, setBloqueoAEliminar] = useState<BloqueoItem | null>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const loadRequestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  // Formulario nuevo bloqueo
  const [bloqueoInicio, setBloqueoInicio] = useState('');
  const [bloqueoFin, setBloqueoFin] = useState('');
  const [bloqueoTipo, setBloqueoTipo] = useState('vacaciones');
  const [bloqueoNotas, setBloqueoNotas] = useState('');

  const hayHorarioLocal = horarioLocalGuardado.length > 0;

  const loadHorarioAndBloqueos = useCallback(async (): Promise<void> => {
    const requestId = ++loadRequestIdRef.current;
    setLoading(true);
    setLoadError('');
    setSinHorarioGuardado(false);
    setUsandoHorarioLocal(false);
    setTieneHorarioPropio(false);
    setConfirmHeredarOpen(false);
    setBloqueoAEliminar(null);
    setError('');
    setSuccessMsg('');
    try {
      const [resHorarios, resBloqueos, resLocal] = await Promise.all([
        fetchApi<HorarioApi[]>(`/horarios/empleado/${empleadoId}`),
        fetchApi<BloqueoItem[]>(`/horarios/bloqueos/${empleadoId}`),
        fetchApi<HorarioApi[]>('/horarios/local'),
      ]);
      if (!isMountedRef.current || requestId !== loadRequestIdRef.current) return;

      const localRows = Array.isArray(resLocal) ? resLocal : [];
      setHorarioLocalGuardado(localRows);

      if (resHorarios && resHorarios.length > 0) {
        setTieneHorarioPropio(true);
        setUsandoHorarioLocal(false);
        setSinHorarioGuardado(false);
        setDias(aplicarHorariosApi(resHorarios));
      } else if (localRows.length > 0) {
        setTieneHorarioPropio(false);
        setUsandoHorarioLocal(true);
        setSinHorarioGuardado(false);
        setDias(aplicarHorariosApi(localRows));
      } else {
        setTieneHorarioPropio(false);
        setUsandoHorarioLocal(false);
        setSinHorarioGuardado(true);
        setDias(crearDiasPorDefecto());
      }

      setBloqueos(resBloqueos || []);
    } catch (err) {
      if (!isMountedRef.current || requestId !== loadRequestIdRef.current) return;
      console.error('Error cargando horario de empleado:', err);
      setHorarioLocalGuardado([]);
      setSinHorarioGuardado(false);
      setUsandoHorarioLocal(false);
      setTieneHorarioPropio(false);
      setConfirmHeredarOpen(false);
      setLoadError(mensajeDeError(err) || 'Error al cargar horario.');
    } finally {
      if (isMountedRef.current && requestId === loadRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, [empleadoId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen || !empleadoId) return;
    void (async () => {
      await loadHorarioAndBloqueos();
    })();
    return () => {
      loadRequestIdRef.current += 1;
    };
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
    if (loadError) return;
    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      const payloadDias = serializarDiasParaGuardar(dias, hayHorarioLocal);

      await fetchApi(`/horarios/empleado/${empleadoId}`, {
        method: 'POST',
        body: JSON.stringify({ dias: payloadDias }),
      });

      if (hayHorarioLocal) {
        setTieneHorarioPropio(true);
        setUsandoHorarioLocal(false);
        setSinHorarioGuardado(false);
        setSuccessMsg('Jornada laboral semanal guardada correctamente.');
      } else {
        const sinDiasActivos = payloadDias.length === 0;
        setTieneHorarioPropio(!sinDiasActivos);
        setUsandoHorarioLocal(false);
        setSinHorarioGuardado(sinDiasActivos);
        setSuccessMsg(
          sinDiasActivos
            ? 'Horario semanal eliminado: sin días activos no habrá turnos disponibles.'
            : 'Jornada laboral semanal guardada correctamente.',
        );
      }
    } catch (err) {
      console.error('Error guardando horario:', err);
      setError(mensajeDeError(err) || 'Error al guardar horario.');
    } finally {
      setSaving(false);
    }
  };

  const handleVolverAHeredar = async () => {
    if (loadError) return;
    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      await fetchApi(`/horarios/empleado/${empleadoId}`, {
        method: 'DELETE',
      });

      setConfirmHeredarOpen(false);
      setTieneHorarioPropio(false);
      if (hayHorarioLocal) {
        setUsandoHorarioLocal(true);
        setSinHorarioGuardado(false);
        setDias(aplicarHorariosApi(horarioLocalGuardado));
        setSuccessMsg(`Horario propio eliminado. ${empleadoNombre} ahora usa el horario del local.`);
      } else {
        setUsandoHorarioLocal(false);
        setSinHorarioGuardado(true);
        setDias(crearDiasPorDefecto());
        setSuccessMsg('Horario propio eliminado.');
      }
    } catch (err) {
      console.error('Error eliminando horario propio:', err);
      setConfirmHeredarOpen(false);
      setError(mensajeDeError(err) || 'Error al quitar el horario propio.');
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

  const handleConfirmEliminarBloqueo = async () => {
    if (!bloqueoAEliminar) return;
    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      await fetchApi(`/horarios/bloqueos/${bloqueoAEliminar.id}`, {
        method: 'DELETE',
      });
      setBloqueoAEliminar(null);
      await loadHorarioAndBloqueos();
      setSuccessMsg('Bloqueo eliminado correctamente.');
    } catch (err) {
      console.error('Error eliminando bloqueo:', err);
      setBloqueoAEliminar(null);
      setError(mensajeDeError(err) || 'Error al quitar el bloqueo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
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
            ) : loadError ? (
              <>
                <DialogBody className="space-y-4">
                  <Alert variant="destructive">{loadError}</Alert>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void loadHorarioAndBloqueos()}
                    >
                      <RefreshCw className="size-4" aria-hidden="true" />
                      <span>Reintentar</span>
                    </Button>
                  </div>
                </DialogBody>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={onClose}>
                    Cerrar
                  </Button>
                </DialogFooter>
              </>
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

                      {usandoHorarioLocal && (
                        <Alert variant="info" title="Usando el horario del local">
                          {empleadoNombre} no tiene un horario propio guardado, así que usa
                          automáticamente las horas del local precargadas abajo. Si guardas cambios,
                          pasará a tener un horario propio.
                        </Alert>
                      )}

                      {tieneHorarioPropio && hayHorarioLocal && (
                        <Alert
                          variant="neutral"
                          title={`Horario propio de ${empleadoNombre}`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <span>
                              Este horario propio reemplaza al horario del local. Puedes quitarlo
                              para volver a heredar el del negocio.
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={saving}
                              onClick={() => setConfirmHeredarOpen(true)}
                              className="shrink-0 w-full sm:w-auto"
                            >
                              <RotateCcw className="size-3.5" aria-hidden="true" />
                              <span>Usar horario del local</span>
                            </Button>
                          </div>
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

                      <HorarioSemanalRows
                        dias={dias}
                        idPrefix="dia"
                        onToggleDia={handleToggleDia}
                        onChangeDia={handleChangeDia}
                      />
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
                          description={`No hay bloqueos temporales vigentes para ${empleadoNombre}.`}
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
                                {b.tipo !== 'lock_reserva' && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    disabled={saving}
                                    onClick={() => setBloqueoAEliminar(b)}
                                    title="Quitar bloqueo"
                                    aria-label={`Quitar bloqueo ${LABEL_TIPO_BLOQUEO[b.tipo] ?? b.tipo}`}
                                    className="text-muted-foreground hover:text-destructive shrink-0"
                                  >
                                    <Trash2 className="size-3.5" aria-hidden="true" />
                                  </Button>
                                )}
                              </div>
                              <p className="font-mono text-muted-foreground tabular break-words">
                                {new Date(b.inicio).toLocaleString([], {
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                })}{' '}
                                —{' '}
                                {new Date(b.fin).toLocaleString([], {
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                })}
                              </p>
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

      <ConfirmDialog
        open={confirmHeredarOpen}
        onOpenChange={setConfirmHeredarOpen}
        title="¿Volver al horario del local?"
        description={`Se eliminará el horario propio de ${empleadoNombre} y volverá a usar el horario general del local.`}
        confirmLabel="Usar horario del local"
        cancelLabel="Cancelar"
        loading={saving}
        onConfirm={handleVolverAHeredar}
      />

      <ConfirmDialog
        open={Boolean(bloqueoAEliminar)}
        onOpenChange={(open) => {
          if (!open && !saving) setBloqueoAEliminar(null);
        }}
        title="¿Quitar bloqueo?"
        description={
          bloqueoAEliminar
            ? `Se eliminará el bloqueo (${LABEL_TIPO_BLOQUEO[bloqueoAEliminar.tipo] ?? bloqueoAEliminar.tipo}) de ${empleadoNombre} y el horario volverá a estar disponible.`
            : ''
        }
        variant="destructive"
        confirmLabel="Quitar bloqueo"
        cancelLabel="Cancelar"
        loading={saving}
        onConfirm={handleConfirmEliminarBloqueo}
      />
    </>
  );
}
