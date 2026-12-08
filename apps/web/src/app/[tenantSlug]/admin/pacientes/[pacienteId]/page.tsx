'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Ban,
  BellRing,
  Bug,
  Check,
  ClipboardList,
  Copy,
  Edit,
  ExternalLink,
  Link2,
  MessageCircle,
  PawPrint,
  RefreshCw,
  Save,
  Scale,
  ShieldAlert,
  Syringe,
  Thermometer,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { FotoMascotaEditor } from '@/components/pacientes/FotoMascotaEditor';
import { mensajeDeError } from '@/lib/errores';
import { tieneCarnetSalud } from '@/lib/industrias';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { useTenant } from '@/lib/tenant-context';
import {
  calcularEdadMascota,
  construirUrlWhatsApp,
  esFechaCalendarioValida,
  extraerDosisPendientesFicha,
  formatFechaCorta,
  formatFechaHoraCorta,
  formatHabitatLabel,
  formatNumeroExpediente,
  formatNumeroLimpio,
  formatPesoLbYKg,
  formatSexoLabel,
  hoyPanamaYYYYMMDD,
  type PacienteFichaData,
  type PacienteFichaResponse,
  type RegistroSaludItem,
  type TipoRegistroSalud,
} from '@/lib/carnet-salud';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { PesoChart } from '@/components/carnet/PesoChart';
import { RegistrarSaludDialog } from '@/components/carnet/RegistrarSaludDialog';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ToastProvider, useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';

interface NotaClinicaMias {
  id: string;
  pacienteId: string;
  diagnostico: string | null;
  tratamiento: string | null;
  proximaRevisionEn: string | null;
  createdAt: string;
  cita: { inicioEstimado: string; notas: string | null } | null;
}

interface FichaFormState {
  nombre: string;
  especie: string;
  raza: string;
  sexo: string;
  color: string;
  fecha_nacimiento: string;
  microchip: string;
  habitat: string;
  alergias: string;
  observaciones: string;
}

function buildFichaForm(p: PacienteFichaData): FichaFormState {
  return {
    nombre: p.nombre || '',
    especie: p.especie || '',
    raza: p.raza || '',
    sexo: p.sexo || '',
    color: p.color || '',
    fecha_nacimiento: p.fecha_nacimiento || '',
    microchip: p.microchip || '',
    habitat: p.habitat || '',
    alergias: p.alergias || '',
    observaciones: p.observaciones || '',
  };
}

function FichaPacienteContent() {
  const params = useParams<{ tenantSlug: string; pacienteId: string }>();
  const tenantSlug = params.tenantSlug;
  const pacienteId = params.pacienteId;
  const toast = useToast();

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({ tenantSlug });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));
  const { industria, nombreComercial } = useTenant();
  const esVeterinaria = tieneCarnetSalud(industria);

  const [ficha, setFicha] = useState<PacienteFichaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Notas clínicas propias del usuario actual filtradas por esta mascota
  const [misNotas, setMisNotas] = useState<NotaClinicaMias[]>([]);
  const [loadingNotas, setLoadingNotas] = useState(true);
  const [errorNotas, setErrorNotas] = useState<string | null>(null);

  // Diálogo de nuevo registro
  const [dialogAbierto, setDialogAbierto] = useState(false);
  const [dialogTipo, setDialogTipo] = useState<TipoRegistroSalud>('vacuna');
  const [dialogInitialNombre, setDialogInitialNombre] = useState('');

  // Anular registro
  const [registroParaAnular, setRegistroParaAnular] = useState<RegistroSaludItem | null>(null);
  const [anulando, setAnulando] = useState(false);

  // Edición de datos de la mascota
  const [editandoFicha, setEditandoFicha] = useState(false);
  const [fichaForm, setFichaForm] = useState<FichaFormState>(() =>
    buildFichaForm({
      id: '',
      nombre: '',
      numeroExpediente: 0,
      activo: true,
      tieneEnlaceCarnet: false,
      especie: null,
      raza: null,
      alergias: null,
      sexo: null,
      color: null,
      fecha_nacimiento: null,
      microchip: null,
      habitat: null,
      observaciones: null,
    }),
  );
  const [guardandoFicha, setGuardandoFicha] = useState(false);
  const [errorFicha, setErrorFicha] = useState<string | null>(null);

  // Carnet del dueño
  const [carnetToken, setCarnetToken] = useState<string | null>(null);
  const [carnetLoading, setCarnetLoading] = useState(false);
  const [carnetError, setCarnetError] = useState<string | null>(null);
  const [copiadoEnlace, setCopiadoEnlace] = useState(false);
  const [confirmRegenerarOpen, setConfirmRegenerarOpen] = useState(false);
  const [confirmRevocarOpen, setConfirmRevocarOpen] = useState(false);
  const carnetInputRef = useRef<HTMLInputElement | null>(null);

  const ensureCarnetToken = useCallback(
    async (regenerar = false, silencioso = false): Promise<string | null> => {
      setCarnetLoading(true);
      setCarnetError(null);
      try {
        const res = await fetchApi<{ token: string }>(
          `/pacientes/${pacienteId}/carnet-enlace`,
          {
            method: 'POST',
            body: JSON.stringify(regenerar ? { regenerar: true } : {}),
          },
        );
        setCarnetToken(res.token);
        setFicha((prev) =>
          prev
            ? {
                ...prev,
                paciente: { ...prev.paciente, tieneEnlaceCarnet: true },
              }
            : prev,
        );
        return res.token;
      } catch (err) {
        const msg = mensajeDeError(err, 'No se pudo obtener el enlace del carnet.');
        setCarnetError(msg);
        if (!silencioso) {
          toast.error('No se pudo obtener el enlace del carnet', msg);
        }
        return null;
      } finally {
        setCarnetLoading(false);
      }
    },
    [pacienteId, toast],
  );

  const cargarFicha = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi<PacienteFichaResponse>(`/pacientes/${pacienteId}/ficha`);
      setFicha(res);
      setFichaForm(buildFichaForm(res.paciente));
      if (res.paciente.tieneEnlaceCarnet && res.paciente.activo) {
        void ensureCarnetToken(false, true);
      } else {
        setCarnetToken(null);
        setCarnetError(null);
      }
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo cargar la ficha del paciente.'));
    } finally {
      setLoading(false);
    }
  }, [pacienteId, ensureCarnetToken]);

  const cargarMisNotas = useCallback(async () => {
    setLoadingNotas(true);
    setErrorNotas(null);
    try {
      const res = await fetchApi<NotaClinicaMias[]>('/notas-clinicas/mias');
      setMisNotas((res || []).filter((n) => n.pacienteId === pacienteId));
    } catch (err) {
      setErrorNotas(mensajeDeError(err, 'No se pudieron cargar tus notas de consulta.'));
    } finally {
      setLoadingNotas(false);
    }
  }, [pacienteId]);

  useEffect(() => {
    if (!canRender || !esVeterinaria) return;
    void Promise.resolve().then(() => {
      void cargarFicha();
      void cargarMisNotas();
    });
  }, [canRender, esVeterinaria, cargarFicha, cargarMisNotas]);

  const vacunas = useMemo(
    () => (ficha?.registros || []).filter((r) => r.tipo === 'vacuna'),
    [ficha],
  );
  const desparasitaciones = useMemo(
    () => (ficha?.registros || []).filter((r) => r.tipo === 'desparasitacion'),
    [ficha],
  );
  const dosisPendientes = useMemo(
    () => extraerDosisPendientesFicha(ficha?.registros || [], 30),
    [ficha],
  );

  // Mediciones de peso activas (no anuladas) en orden descendente (más reciente primero)
  const medicionesPesoDesc = useMemo(
    () =>
      (ficha?.registros || []).filter(
        (r) => !r.anuladoAt && r.pesoLb !== null && Number.isFinite(r.pesoLb),
      ),
    [ficha],
  );

  // Lista unificada para la sección Peso: controles y registros activos con peso
  const registrosPesoYControl = useMemo(
    () =>
      (ficha?.registros || []).filter(
        (r) => r.tipo === 'control' || (!r.anuladoAt && r.pesoLb !== null && Number.isFinite(r.pesoLb)),
      ),
    [ficha],
  );

  // Puntos cronológicos (más antiguo -> más reciente) para la gráfica SVG
  const puntosGraficaPeso = useMemo(
    () =>
      [...medicionesPesoDesc]
        .reverse()
        .map((r) => ({ fecha: r.fecha, pesoLb: r.pesoLb as number })),
    [medicionesPesoDesc],
  );

  const ultimoPesoLb = medicionesPesoDesc[0]?.pesoLb ?? null;

  const esRecepcion = currentUser?.rol === 'recepcion';

  const puedeAnularRegistro = (registro: RegistroSaludItem) => {
    if (registro.anuladoAt) return false;
    if (currentUser?.rol === 'admin') return true;
    return currentUser?.rol === 'empleado' && registro.empleadoId === currentUser.id;
  };

  const abrirRegistro = (tipo: TipoRegistroSalud, initialNombre = '') => {
    setDialogTipo(tipo);
    setDialogInitialNombre(initialNombre);
    setDialogAbierto(true);
  };

  const handleRegistroCreado = (nuevo: RegistroSaludItem) => {
    setFicha((prev) => {
      if (!prev) return prev;
      const actualizados = [nuevo, ...prev.registros].sort((a, b) => {
        const cmpFecha = b.fecha.localeCompare(a.fecha);
        if (cmpFecha !== 0) return cmpFecha;
        return b.createdAt.localeCompare(a.createdAt);
      });
      return { ...prev, registros: actualizados };
    });
    const etiqueta =
      nuevo.tipo === 'vacuna'
        ? 'Vacuna registrada'
        : nuevo.tipo === 'desparasitacion'
          ? 'Desparasitación registrada'
          : 'Control registrado';
    toast.success(etiqueta, nuevo.nombre || undefined);
  };

  const handleConfirmarAnular = async () => {
    if (!registroParaAnular) return;
    setAnulando(true);
    try {
      const actualizado = await fetchApi<RegistroSaludItem>(
        `/registros-salud/${registroParaAnular.id}/anular`,
        { method: 'PATCH' },
      );
      setFicha((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          registros: prev.registros.map((r) => (r.id === actualizado.id ? actualizado : r)),
        };
      });
      setRegistroParaAnular(null);
      toast.success('Registro anulado');
    } catch (err) {
      toast.error('No se pudo anular el registro', mensajeDeError(err));
    } finally {
      setAnulando(false);
    }
  };

  const handleGuardarFicha = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorFicha(null);

    if (!fichaForm.nombre.trim()) {
      setErrorFicha('El nombre de la mascota no puede estar vacío.');
      return;
    }

    if (fichaForm.fecha_nacimiento.trim()) {
      const hoy = hoyPanamaYYYYMMDD();
      const fn = fichaForm.fecha_nacimiento.trim();
      if (!esFechaCalendarioValida(fn) || fn < '1900-01-01' || fn > hoy) {
        setErrorFicha('La fecha de nacimiento debe ser una fecha válida y no futura.');
        return;
      }
    }

    setGuardandoFicha(true);
    try {
      const actualizada = await fetchApi<PacienteFichaResponse>(
        `/pacientes/${pacienteId}/ficha`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            nombre: fichaForm.nombre.trim(),
            especie: fichaForm.especie.trim(),
            raza: fichaForm.raza.trim(),
            sexo: fichaForm.sexo.trim(),
            color: fichaForm.color.trim(),
            fecha_nacimiento: fichaForm.fecha_nacimiento.trim(),
            microchip: fichaForm.microchip.trim(),
            habitat: fichaForm.habitat.trim(),
            alergias: fichaForm.alergias.trim(),
            observaciones: fichaForm.observaciones.trim(),
          }),
        },
      );
      setFicha(actualizada);
      setFichaForm(buildFichaForm(actualizada.paciente));
      setEditandoFicha(false);
      toast.success('Datos de la mascota actualizados');
    } catch (err) {
      setErrorFicha(mensajeDeError(err, 'No se pudieron guardar los datos.'));
    } finally {
      setGuardandoFicha(false);
    }
  };

  const buildCarnetUrl = (token: string) => {
    const origen = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origen}/${tenantSlug}/carnet/${token}`;
  };

  const seleccionarEnlaceRespaldo = () => {
    const input = carnetInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  };

  const handleCrearEnlace = async () => {
    const token = await ensureCarnetToken(false);
    if (token) {
      toast.success('Enlace del carnet listo', 'Ya puedes copiarlo o enviarlo por WhatsApp.');
    }
  };

  const handleCopiarEnlace = () => {
    if (!carnetToken) return;
    const url = buildCarnetUrl(carnetToken);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void Promise.resolve(navigator.clipboard.writeText(url)).then(
          () => {
            setCopiadoEnlace(true);
            toast.success('Enlace copiado');
            setTimeout(() => setCopiadoEnlace(false), 2500);
          },
          () => {
            seleccionarEnlaceRespaldo();
            toast.error(
              'No se pudo copiar automáticamente',
              'Usa el recuadro de arriba para copiar el enlace.',
            );
          },
        );
      } else {
        seleccionarEnlaceRespaldo();
        toast.error(
          'Portapapeles no disponible',
          'Usa el recuadro de arriba para copiar el enlace.',
        );
      }
    } catch {
      seleccionarEnlaceRespaldo();
      toast.error(
        'No se pudo copiar automáticamente',
        'Usa el recuadro de arriba para copiar el enlace.',
      );
    }
  };

  const handleConfirmarRegenerar = async () => {
    const token = await ensureCarnetToken(true);
    setConfirmRegenerarOpen(false);
    if (token) {
      toast.success('Nuevo enlace generado', 'El enlace anterior dejó de servir.');
    }
  };

  const handleConfirmarRevocar = async () => {
    setCarnetLoading(true);
    try {
      await fetchApi<{ ok: true }>(`/pacientes/${pacienteId}/carnet-enlace`, {
        method: 'DELETE',
      });
      setCarnetToken(null);
      setFicha((prev) =>
        prev
          ? {
              ...prev,
              paciente: { ...prev.paciente, tieneEnlaceCarnet: false },
            }
          : prev,
      );
      setConfirmRevocarOpen(false);
      toast.success('Enlace desactivado', 'El dueño ya no podrá acceder con el enlace anterior.');
    } catch (err) {
      toast.error('No se pudo desactivar el enlace', mensajeDeError(err));
    } finally {
      setCarnetLoading(false);
    }
  };

  if (!canRender) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 text-sm font-medium text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  if (!esVeterinaria) {
    return (
      <div className="flex-1 min-w-0 flex flex-col bg-background text-foreground">
        <AdminPageHeader title="Ficha del paciente" />
        <main className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6">
          <EmptyState
            icon={<PawPrint />}
            title="Disponible solo para veterinarias"
            description="El carnet de salud está habilitado únicamente para negocios veterinarios."
          />
        </main>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex-1 min-w-0 flex flex-col bg-background text-foreground">
        <div className="border-b border-border px-4 sm:px-6 py-4 space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-7 w-52" />
        </div>
        <main className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6 space-y-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
          </div>
          <Skeleton className="h-56 w-full rounded-xl" />
        </main>
      </div>
    );
  }

  if (error || !ficha) {
    return (
      <div className="flex-1 min-w-0 flex flex-col items-center justify-center bg-background text-foreground p-4">
        <div className="max-w-md w-full">
          <EmptyState
            icon={<PawPrint />}
            title="No se pudo cargar la ficha"
            description={error || 'Paciente no encontrado.'}
            action={
              <Link
                href={`/${tenantSlug}/admin/pacientes`}
                className={buttonVariants({ variant: 'outline' })}
              >
                <ArrowLeft aria-hidden="true" />
                <span>Volver a pacientes</span>
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  const { paciente, cliente } = ficha;
  const expedienteLabel = formatNumeroExpediente(paciente.numeroExpediente);
  const edad = calcularEdadMascota(paciente.fecha_nacimiento);
  const sexoLabel = formatSexoLabel(paciente.sexo);
  const habitatLabel = formatHabitatLabel(paciente.habitat);
  const resumenMascota = [expedienteLabel, paciente.especie, paciente.raza, sexoLabel, edad]
    .filter(Boolean)
    .join(' · ');

  const renderRegistroCard = (r: RegistroSaludItem) => {
    const anulado = Boolean(r.anuladoAt);
    return (
      <div
        key={r.id}
        className={cn(
          'rounded-xl border p-3.5 space-y-2 transition-colors',
          anulado ? 'bg-surface border-border opacity-65' : 'bg-card border-border',
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'font-semibold text-sm sm:text-[15px] text-foreground',
                  anulado && 'line-through',
                )}
              >
                {r.nombre || (r.tipo === 'control' ? 'Control de peso y temperatura' : 'Sin nombre')}
              </span>
              {anulado && <Badge variant="destructive">Anulado</Badge>}
              {r.externo && (
                <Badge variant="neutral">Carnet de papel</Badge>
              )}
              {!anulado && r.avisoEnviadoAt && (
                <Badge variant="success">
                  Avisado el {formatFechaHoraCorta(r.avisoEnviadoAt)}
                </Badge>
              )}
            </div>

            <p className={cn('text-xs text-muted-foreground tabular', anulado && 'line-through')}>
              {r.tipo === 'control' ? 'Fecha' : 'Aplicada'}: {formatFechaCorta(r.fecha)}
              {r.proximaDosis && ` · Próxima dosis: ${formatFechaCorta(r.proximaDosis)}`}
            </p>
          </div>

          {puedeAnularRegistro(r) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRegistroParaAnular(r)}
              className="text-muted-foreground hover:text-destructive shrink-0"
              aria-label={`Anular ${r.nombre || 'registro'}`}
            >
              <Ban className="size-3.5" aria-hidden="true" />
              <span>Anular</span>
            </Button>
          )}
        </div>

        {(r.lote || r.fechaCaducidad || r.pesoLb !== null || r.temperaturaC !== null) && (
          <div
            className={cn(
              'flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular',
              anulado && 'line-through',
            )}
          >
            {r.lote && <span>Lote: {r.lote}</span>}
            {r.fechaCaducidad && <span>Caducidad: {formatFechaCorta(r.fechaCaducidad)}</span>}
            {r.pesoLb !== null && <span>Peso: {formatPesoLbYKg(r.pesoLb)}</span>}
            {r.temperaturaC !== null && (
              <span>Temp: {formatNumeroLimpio(r.temperaturaC, 1)} °C</span>
            )}
          </div>
        )}

        {r.notas && (
          <p className={cn('text-xs text-foreground whitespace-pre-wrap', anulado && 'line-through')}>
            {r.notas}
          </p>
        )}

        {r.empleadoNombre && !r.externo && (
          <p className="text-[11px] text-muted-foreground">
            Registrado por {r.empleadoNombre}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-background text-foreground">
      <AdminPageHeader
        eyebrow={
          <Link
            href={`/${tenantSlug}/admin/pacientes`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>Volver a pacientes</span>
          </Link>
        }
        title={paciente.nombre}
        description={resumenMascota || 'Sin especie o edad registrada'}
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            void cargarFicha();
            void cargarMisNotas();
          }}
        >
          <RefreshCw aria-hidden="true" />
          <span>Actualizar</span>
        </Button>
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-4xl w-full mx-auto p-4 sm:p-6 space-y-5">
        {/* Foto de la mascota */}
        <Card variant="surface">
          <CardContent className="p-4">
            <FotoMascotaEditor
              pacienteId={pacienteId}
              nombre={paciente.nombre}
              activo={paciente.activo}
              tieneFoto={Boolean(paciente.tieneFoto)}
              onCambio={(tieneFoto) =>
                setFicha((prev) =>
                  prev ? { ...prev, paciente: { ...prev.paciente, tieneFoto } } : prev,
                )
              }
            />
          </CardContent>
        </Card>

        {/* Cabecera clínica compacta: último peso + dueño */}
        <Card variant="surface">
          <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="size-10 rounded-lg bg-primary-soft border border-primary-border text-primary flex items-center justify-center shrink-0">
                <Scale className="size-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Último peso registrado</p>
                <p className="text-sm sm:text-base font-semibold text-foreground tabular truncate">
                  {ultimoPesoLb !== null ? formatPesoLbYKg(ultimoPesoLb) : 'Sin registro de peso'}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 min-w-0 sm:border-l sm:border-border sm:pl-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-10 rounded-lg bg-card border border-border text-muted-foreground flex items-center justify-center shrink-0">
                  <User className="size-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Dueño</p>
                  <Link
                    href={`/${tenantSlug}/admin/clientes/${cliente.id}`}
                    className="text-sm font-semibold text-foreground hover:text-primary transition-colors truncate block"
                  >
                    {cliente.nombre || 'Sin nombre'}
                  </Link>
                  <p className="text-xs text-muted-foreground tabular">{cliente.telefono}</p>
                </div>
              </div>
              {construirUrlWhatsApp(cliente.telefono) && (
                <a
                  href={construirUrlWhatsApp(cliente.telefono) as string}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Abrir WhatsApp del dueño"
                  className={buttonVariants({ variant: 'outline', size: 'icon' })}
                >
                  <MessageCircle className="size-4 text-success" aria-hidden="true" />
                </a>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Alergias como aviso destacado */}
        {paciente.alergias && (
          <Alert
            variant="destructive"
            icon={<ShieldAlert />}
            title="Alergias conocidas"
          >
            <p className="text-sm font-medium text-foreground">{paciente.alergias}</p>
          </Alert>
        )}

        {/* Aviso cuando la mascota está inactiva */}
        {!paciente.activo && (
          <Alert variant="warning" title="Mascota inactiva">
            Esta mascota está marcada como inactiva. No se pueden registrar vacunas,
            desparasitaciones, controles ni generar enlaces de carnet.
          </Alert>
        )}

        {/* Bloque Pendiente: dosis vencidas o en los próximos 30 días de esta mascota */}
        {dosisPendientes.length > 0 && (
          <Card className="border-primary-border">
            <CardHeader className="border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <BellRing className="size-4 text-primary shrink-0" aria-hidden="true" />
                <CardTitle>Pendiente</CardTitle>
              </div>
              <CardAction>
                <Badge
                  variant={dosisPendientes.some((d) => d.vencida) ? 'destructive' : 'warning'}
                  className="tabular"
                >
                  {dosisPendientes.length}
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="pt-4 space-y-2.5">
              {dosisPendientes.map((item) => {
                const tipoLabel =
                  item.tipo === 'vacuna'
                    ? 'Vacuna'
                    : item.tipo === 'desparasitacion'
                      ? 'Desparasitación'
                      : 'Control';
                return (
                  <div
                    key={item.registroId}
                    className={cn(
                      'rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                      item.vencida
                        ? 'border-destructive-border bg-destructive-soft/35'
                        : 'border-warning-border bg-warning-soft/35',
                    )}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">
                          {item.nombre ? `${tipoLabel}: ${item.nombre}` : tipoLabel}
                        </span>
                        <Badge variant={item.vencida ? 'destructive' : 'warning'} dot>
                          {item.vencida ? 'Vencida' : 'Próxima'}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground tabular">
                        {item.vencida ? 'Tocaba el ' : 'Toca el '}
                        <strong className="text-foreground">
                          {formatFechaCorta(item.proximaDosis)}
                        </strong>
                      </p>
                    </div>

                    {paciente.activo && !esRecepcion && item.tipo !== 'control' && (
                      <Button
                        type="button"
                        size="sm"
                        variant={item.vencida ? 'default' : 'outline'}
                        onClick={() => abrirRegistro(item.tipo, item.nombre ?? '')}
                        className="w-full sm:w-auto shrink-0"
                      >
                        Registrar
                      </Button>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}

        {/* Tres botones grandes de consulta (ocultos si mascota inactiva; Recepción solo ve Peso y temperatura) */}
        {paciente.activo && (
          <section aria-label="Acciones rápidas de consulta">
            <div
              className={cn(
                'grid gap-3',
                esRecepcion ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3',
              )}
            >
              {!esRecepcion && (
                <>
                  <Button
                    type="button"
                    size="lg"
                    onClick={() => abrirRegistro('vacuna')}
                    className="h-14 text-base justify-start sm:justify-center px-5"
                  >
                    <Syringe className="size-5 shrink-0" aria-hidden="true" />
                    <span>Vacuna</span>
                  </Button>

                  <Button
                    type="button"
                    size="lg"
                    onClick={() => abrirRegistro('desparasitacion')}
                    className="h-14 text-base justify-start sm:justify-center px-5"
                  >
                    <Bug className="size-5 shrink-0" aria-hidden="true" />
                    <span>Desparasitación</span>
                  </Button>
                </>
              )}

              <Button
                type="button"
                size="lg"
                variant={esRecepcion ? 'default' : 'outline'}
                onClick={() => abrirRegistro('control')}
                className="h-14 text-base justify-start sm:justify-center px-5"
              >
                <Thermometer className="size-5 shrink-0" aria-hidden="true" />
                <span>Peso y temperatura</span>
              </Button>
            </div>
          </section>
        )}

        {/* Vacunas */}
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Syringe className="size-4 text-primary shrink-0" aria-hidden="true" />
              <CardTitle>Vacunas</CardTitle>
            </div>
            <CardAction>
              <Badge variant="neutral" className="tabular">
                {vacunas.filter((v) => !v.anuladoAt).length}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-4">
            {vacunas.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Aún no hay vacunas registradas para {paciente.nombre}.
              </p>
            ) : (
              <div className="space-y-2.5">{vacunas.map(renderRegistroCard)}</div>
            )}
          </CardContent>
        </Card>

        {/* Desparasitaciones */}
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Bug className="size-4 text-primary shrink-0" aria-hidden="true" />
              <CardTitle>Desparasitaciones</CardTitle>
            </div>
            <CardAction>
              <Badge variant="neutral" className="tabular">
                {desparasitaciones.filter((d) => !d.anuladoAt).length}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-4">
            {desparasitaciones.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Aún no hay desparasitaciones registradas para {paciente.nombre}.
              </p>
            ) : (
              <div className="space-y-2.5">{desparasitaciones.map(renderRegistroCard)}</div>
            )}
          </CardContent>
        </Card>

        {/* Peso y controles (una sola lista unificada) */}
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Scale className="size-4 text-primary shrink-0" aria-hidden="true" />
              <CardTitle>Peso</CardTitle>
            </div>
            <CardAction>
              <Badge variant="neutral" className="tabular">
                {medicionesPesoDesc.length}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-4 space-y-4">
            {puntosGraficaPeso.length >= 2 && (
              <div className="rounded-xl border border-border bg-surface p-3">
                <PesoChart puntos={puntosGraficaPeso} />
              </div>
            )}

            {registrosPesoYControl.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Aún no hay mediciones de peso ni controles registrados.
              </p>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                {registrosPesoYControl.map((r) => {
                  const anulado = Boolean(r.anuladoAt);
                  const idxEnPesos =
                    !anulado && r.pesoLb !== null
                      ? medicionesPesoDesc.findIndex((m) => m.id === r.id)
                      : -1;
                  const anterior =
                    idxEnPesos >= 0 ? medicionesPesoDesc[idxEnPesos + 1] : undefined;
                  const deltaLb =
                    anterior && anterior.pesoLb !== null && r.pesoLb !== null
                      ? Number((r.pesoLb - anterior.pesoLb).toFixed(2))
                      : null;

                  return (
                    <div
                      key={r.id}
                      className={cn(
                        'px-3.5 py-3 flex flex-col gap-1.5',
                        anulado ? 'bg-surface opacity-65' : 'bg-card',
                      )}
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cn(
                                'text-sm font-semibold text-foreground tabular',
                                anulado && 'line-through',
                              )}
                            >
                              {r.pesoLb !== null
                                ? formatPesoLbYKg(r.pesoLb)
                                : 'Control de temperatura'}
                            </span>
                            {r.temperaturaC !== null && (
                              <span
                                className={cn(
                                  'text-xs font-medium text-muted-foreground tabular',
                                  anulado && 'line-through',
                                )}
                              >
                                · {formatNumeroLimpio(r.temperaturaC, 1)} °C
                              </span>
                            )}
                            {anulado && <Badge variant="destructive">Anulado</Badge>}
                            {r.externo && <Badge variant="neutral">Carnet de papel</Badge>}
                            {r.tipo !== 'control' && (
                              <Badge variant="neutral">
                                {r.tipo === 'vacuna' ? 'Vacuna' : 'Desparasitación'}
                                {r.nombre ? `: ${r.nombre}` : ''}
                              </Badge>
                            )}
                          </div>

                          <p
                            className={cn(
                              'text-xs text-muted-foreground tabular',
                              anulado && 'line-through',
                            )}
                          >
                            Fecha: {formatFechaCorta(r.fecha)}
                            {r.empleadoNombre && !r.externo && ` · ${r.empleadoNombre}`}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-2 shrink-0 sm:justify-end">
                          {deltaLb !== null && (
                            <Badge
                              variant={
                                deltaLb > 0 ? 'primary' : deltaLb < 0 ? 'warning' : 'neutral'
                              }
                              className="tabular"
                            >
                              {deltaLb > 0
                                ? `+${formatNumeroLimpio(deltaLb, 1)} lb`
                                : deltaLb < 0
                                  ? `${formatNumeroLimpio(deltaLb, 1)} lb`
                                  : 'Sin cambio'}
                            </Badge>
                          )}

                          {r.tipo === 'control' && puedeAnularRegistro(r) && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setRegistroParaAnular(r)}
                              className="text-muted-foreground hover:text-destructive"
                              aria-label={`Anular ${r.nombre || 'control de peso y temperatura'}`}
                            >
                              <Ban className="size-3.5" aria-hidden="true" />
                              <span>Anular</span>
                            </Button>
                          )}
                        </div>
                      </div>

                      {r.notas && (
                        <p
                          className={cn(
                            'text-xs text-foreground whitespace-pre-wrap',
                            anulado && 'line-through',
                          )}
                        >
                          {r.notas}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Datos de la mascota (editar) */}
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <PawPrint className="size-4 text-primary shrink-0" aria-hidden="true" />
              <CardTitle>Datos de la mascota</CardTitle>
            </div>
            {!editandoFicha && (
              <CardAction>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFichaForm(buildFichaForm(paciente));
                    setErrorFicha(null);
                    setEditandoFicha(true);
                  }}
                >
                  <Edit aria-hidden="true" />
                  <span>Editar</span>
                </Button>
              </CardAction>
            )}
          </CardHeader>

          <CardContent className="pt-4">
            {editandoFicha ? (
              <form onSubmit={handleGuardarFicha} className="space-y-4">
                {errorFicha && <Alert variant="destructive">{errorFicha}</Alert>}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Nombre" required>
                    <Input
                      type="text"
                      value={fichaForm.nombre}
                      onChange={(e) =>
                        setFichaForm((prev) => ({ ...prev, nombre: e.target.value }))
                      }
                      maxLength={255}
                      required
                    />
                  </Field>
                  <Field label="Especie">
                    <Input
                      type="text"
                      value={fichaForm.especie}
                      onChange={(e) =>
                        setFichaForm((prev) => ({ ...prev, especie: e.target.value }))
                      }
                      placeholder="Ej. Perro, Gato"
                      maxLength={100}
                    />
                  </Field>
                  <Field label="Raza">
                    <Input
                      type="text"
                      value={fichaForm.raza}
                      onChange={(e) =>
                        setFichaForm((prev) => ({ ...prev, raza: e.target.value }))
                      }
                      placeholder="Ej. Mestizo, Labrador"
                      maxLength={100}
                    />
                  </Field>
                  <Field label="Sexo">
                    <Select
                      value={fichaForm.sexo}
                      onChange={(e) =>
                        setFichaForm((prev) => ({ ...prev, sexo: e.target.value }))
                      }
                    >
                      <option value="">Sin especificar</option>
                      <option value="macho">Macho</option>
                      <option value="hembra">Hembra</option>
                    </Select>
                  </Field>
                  <Field label="Color">
                    <Input
                      type="text"
                      value={fichaForm.color}
                      onChange={(e) =>
                        setFichaForm((prev) => ({ ...prev, color: e.target.value }))
                      }
                      placeholder="Ej. Negro con blanco"
                      maxLength={100}
                    />
                  </Field>
                  <Field label="Fecha de nacimiento">
                    <Input
                      type="date"
                      value={fichaForm.fecha_nacimiento}
                      min="1900-01-01"
                      max={hoyPanamaYYYYMMDD()}
                      onChange={(e) =>
                        setFichaForm((prev) => ({ ...prev, fecha_nacimiento: e.target.value }))
                      }
                    />
                  </Field>
                  <Field label="Microchip">
                    <Input
                      type="text"
                      value={fichaForm.microchip}
                      onChange={(e) =>
                        setFichaForm((prev) => ({ ...prev, microchip: e.target.value }))
                      }
                      maxLength={100}
                    />
                  </Field>
                  <Field label="Hábitat">
                    <Select
                      value={fichaForm.habitat}
                      onChange={(e) =>
                        setFichaForm((prev) => ({ ...prev, habitat: e.target.value }))
                      }
                    >
                      <option value="">Sin especificar</option>
                      <option value="adentro">Adentro</option>
                      <option value="afuera">Afuera</option>
                      <option value="ambos">Adentro y afuera</option>
                    </Select>
                  </Field>
                </div>

                <Field label="Alergias conocidas">
                  <Input
                    type="text"
                    value={fichaForm.alergias}
                    onChange={(e) =>
                      setFichaForm((prev) => ({ ...prev, alergias: e.target.value }))
                    }
                    placeholder="Ej. Penicilina, pollo..."
                    maxLength={500}
                  />
                </Field>

                <Field label="Observaciones">
                  <Textarea
                    rows={3}
                    value={fichaForm.observaciones}
                    onChange={(e) =>
                      setFichaForm((prev) => ({ ...prev, observaciones: e.target.value }))
                    }
                    placeholder="Carácter, cuidados especiales, dieta..."
                    maxLength={1000}
                  />
                </Field>

                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={guardandoFicha}
                    onClick={() => {
                      setEditandoFicha(false);
                      setErrorFicha(null);
                    }}
                  >
                    <X aria-hidden="true" />
                    <span>Cancelar</span>
                  </Button>
                  <Button type="submit" loading={guardandoFicha}>
                    {!guardandoFicha && <Save aria-hidden="true" />}
                    <span>{guardandoFicha ? 'Guardando...' : 'Guardar datos'}</span>
                  </Button>
                </div>
              </form>
            ) : (
              <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 text-sm">
                {expedienteLabel && (
                  <div>
                    <dt className="text-xs text-muted-foreground">Expediente</dt>
                    <dd className="font-medium text-foreground font-mono tabular">
                      {expedienteLabel}
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs text-muted-foreground">Especie</dt>
                  <dd className="font-medium text-foreground">{paciente.especie || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Raza</dt>
                  <dd className="font-medium text-foreground">{paciente.raza || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Sexo</dt>
                  <dd className="font-medium text-foreground">{sexoLabel || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Color</dt>
                  <dd className="font-medium text-foreground">{paciente.color || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Nacimiento</dt>
                  <dd className="font-medium text-foreground tabular">
                    {paciente.fecha_nacimiento
                      ? `${formatFechaCorta(paciente.fecha_nacimiento)}${edad ? ` (${edad})` : ''}`
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Microchip</dt>
                  <dd className="font-medium text-foreground tabular">{paciente.microchip || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Hábitat</dt>
                  <dd className="font-medium text-foreground">{habitatLabel || '—'}</dd>
                </div>
                <div className="col-span-2 sm:col-span-3">
                  <dt className="text-xs text-muted-foreground">Observaciones</dt>
                  <dd className="font-medium text-foreground whitespace-pre-wrap">
                    {paciente.observaciones || 'Sin observaciones registradas.'}
                  </dd>
                </div>
              </dl>
            )}
          </CardContent>
        </Card>

        {/* Mis notas de consulta */}
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <div>
              <div className="flex items-center gap-2">
                <ClipboardList className="size-4 text-primary shrink-0" aria-hidden="true" />
                <CardTitle>Mis notas de consulta</CardTitle>
              </div>
              <CardDescription className="mt-1">
                Solo ves las notas clínicas que tú escribiste para {paciente.nombre}.
              </CardDescription>
            </div>
            <CardAction>
              <Badge variant="neutral" className="tabular">
                {misNotas.length}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-4">
            {errorNotas ? (
              <Alert variant="warning">{errorNotas}</Alert>
            ) : loadingNotas ? (
              <Skeleton className="h-20 w-full rounded-xl" />
            ) : misNotas.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No tienes notas clínicas registradas para esta mascota.
              </p>
            ) : (
              <div className="space-y-3">
                {misNotas.map((nota) => (
                  <div
                    key={nota.id}
                    className="rounded-xl border border-border bg-surface p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground tabular">
                        {formatFechaHoraCorta(nota.cita?.inicioEstimado || nota.createdAt)}
                      </span>
                      {nota.proximaRevisionEn && (
                        <Badge variant="primary" className="tabular">
                          Próx. revisión: {formatFechaCorta(nota.proximaRevisionEn)}
                        </Badge>
                      )}
                    </div>
                    {nota.cita?.notas && (
                      <p className="text-xs text-muted-foreground">
                        <strong>Motivo:</strong> {nota.cita.notas}
                      </p>
                    )}
                    {nota.diagnostico && (
                      <p className="text-sm text-foreground whitespace-pre-wrap">
                        <strong>Diagnóstico:</strong> {nota.diagnostico}
                      </p>
                    )}
                    {nota.tratamiento && (
                      <p className="text-sm text-foreground whitespace-pre-wrap">
                        <strong>Tratamiento:</strong> {nota.tratamiento}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Carnet del dueño */}
        <Card>
          <CardHeader className="border-b border-border pb-3">
            <div>
              <div className="flex items-center gap-2">
                <Link2 className="size-4 text-primary shrink-0" aria-hidden="true" />
                <CardTitle>Carnet del dueño</CardTitle>
              </div>
              <CardDescription className="mt-1">
                Enlace público de solo lectura para que el dueño consulte vacunas, desparasitaciones y pesos.
              </CardDescription>
            </div>
            <CardAction>
              <Badge variant={paciente.tieneEnlaceCarnet ? 'success' : 'neutral'} dot>
                {paciente.tieneEnlaceCarnet ? 'Activo' : 'Sin enlace'}
              </Badge>
            </CardAction>
          </CardHeader>

          <CardContent className="pt-4 space-y-3">
            {!paciente.activo ? (
              <p className="text-sm text-muted-foreground">
                Mascota inactiva: el enlace público del carnet está deshabilitado mientras no esté activa.
              </p>
            ) : !paciente.tieneEnlaceCarnet ? (
              <Button
                type="button"
                size="lg"
                loading={carnetLoading}
                onClick={() => void handleCrearEnlace()}
                className="w-full sm:w-auto"
              >
                <Link2 aria-hidden="true" />
                <span>Crear enlace del carnet</span>
              </Button>
            ) : carnetToken ? (
              (() => {
                const carnetUrl = buildCarnetUrl(carnetToken);
                const saludo = cliente.nombre?.trim()
                  ? `Hola ${cliente.nombre.trim()}`
                  : 'Hola';
                const msg = `${saludo}, aquí puedes ver el carnet de salud digital de ${paciente.nombre} en ${nombreComercial}: ${carnetUrl}`;
                const waCarnetUrl = construirUrlWhatsApp(cliente.telefono, msg);

                return (
                  <div className="space-y-3">
                    <Field label="Enlace del carnet" hint="Toca para seleccionar o copia manualmente">
                      <Input
                        ref={carnetInputRef}
                        type="text"
                        readOnly
                        value={carnetUrl}
                        aria-label="Enlace público del carnet"
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        className="font-mono text-xs"
                      />
                    </Field>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      <Button
                        type="button"
                        size="lg"
                        variant="default"
                        disabled={carnetLoading}
                        onClick={handleCopiarEnlace}
                      >
                        {copiadoEnlace ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                        <span>{copiadoEnlace ? '¡Enlace copiado!' : 'Copiar enlace'}</span>
                      </Button>

                      {waCarnetUrl ? (
                        <a
                          href={waCarnetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={buttonVariants({ size: 'lg', variant: 'outline' })}
                        >
                          <MessageCircle className="text-success" aria-hidden="true" />
                          <span>Enviar por WhatsApp</span>
                        </a>
                      ) : (
                        <Button type="button" size="lg" variant="outline" disabled>
                          <MessageCircle className="text-muted-foreground" aria-hidden="true" />
                          <span>Teléfono no válido</span>
                        </Button>
                      )}

                      <a
                        href={carnetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonVariants({ size: 'lg', variant: 'outline' })}
                      >
                        <ExternalLink aria-hidden="true" />
                        <span>Ver carnet</span>
                      </a>

                      <Button
                        type="button"
                        variant="outline"
                        disabled={carnetLoading}
                        onClick={() => setConfirmRegenerarOpen(true)}
                      >
                        <RefreshCw aria-hidden="true" />
                        <span>Generar uno nuevo</span>
                      </Button>

                      <Button
                        type="button"
                        variant="destructive-soft"
                        disabled={carnetLoading}
                        onClick={() => setConfirmRevocarOpen(true)}
                      >
                        <Trash2 aria-hidden="true" />
                        <span>Desactivar enlace</span>
                      </Button>
                    </div>
                  </div>
                );
              })()
            ) : carnetError ? (
              <Alert variant="warning" title="No se pudo cargar el enlace del carnet">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{carnetError}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void ensureCarnetToken(false)}
                  >
                    Reintentar
                  </Button>
                </div>
              </Alert>
            ) : (
              <Skeleton className="h-24 w-full rounded-xl" />
            )}
          </CardContent>
        </Card>
      </main>

      <RegistrarSaludDialog
        open={dialogAbierto}
        onOpenChange={setDialogAbierto}
        pacienteId={pacienteId}
        pacienteNombre={paciente.nombre}
        tipo={dialogTipo}
        initialNombre={dialogInitialNombre}
        registrosExistentes={ficha.registros}
        onCreated={handleRegistroCreado}
      />

      <ConfirmDialog
        open={Boolean(registroParaAnular)}
        onOpenChange={(open) => {
          if (!open) setRegistroParaAnular(null);
        }}
        title="¿Anular este registro?"
        description={
          registroParaAnular
            ? `Se marcará como anulado "${registroParaAnular.nombre || 'Control'}" del ${formatFechaCorta(registroParaAnular.fecha)} y no contará para próximas dosis ni el carnet público.`
            : undefined
        }
        variant="destructive"
        confirmLabel="Anular registro"
        loading={anulando}
        onConfirm={handleConfirmarAnular}
      />

      <ConfirmDialog
        open={confirmRegenerarOpen}
        onOpenChange={setConfirmRegenerarOpen}
        title="¿Generar un enlace nuevo?"
        description="El enlace anterior dejará de servir de inmediato. Tendrás que compartir el enlace nuevo con el dueño."
        confirmLabel="Generar nuevo"
        loading={carnetLoading}
        onConfirm={handleConfirmarRegenerar}
      />

      <ConfirmDialog
        open={confirmRevocarOpen}
        onOpenChange={setConfirmRevocarOpen}
        title="¿Desactivar enlace del carnet?"
        description="El dueño ya no podrá abrir el carnet con el enlace actual hasta que generes uno nuevo."
        variant="destructive"
        confirmLabel="Desactivar"
        loading={carnetLoading}
        onConfirm={handleConfirmarRevocar}
      />
    </div>
  );
}

export default function AdminPacienteFichaPage() {
  return (
    <ToastProvider>
      <FichaPacienteContent />
    </ToastProvider>
  );
}
