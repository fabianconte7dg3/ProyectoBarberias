'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { mensajeDeError } from '@/lib/errores';
import { useParams, useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { useTenant } from '@/lib/tenant-context';
import { requierePaciente, tieneCarnetSalud } from '@/lib/industrias';
import {
  esFechaCalendarioValida,
  formatFechaCorta,
  formatHabitatLabel,
  formatNumeroExpediente,
  formatSexoLabel,
} from '@/lib/carnet-salud';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import {
  ArrowLeft,
  Mail,
  MessageSquare,
  Ban,
  ShieldCheck,
  RefreshCw,
  Plus,
  FileClock,
  PawPrint,
  StickyNote,
  History,
  UserCheck,
  Save,
  X,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardAction, CardContent } from '@/components/ui/card';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { StatCard } from '@/components/ui/stat-card';
import { Avatar } from '@/components/ui/avatar';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ToastProvider, useToast } from '@/components/ui/toast';
import { reservaClienteSchema } from '@/lib/types';
import { construirUrlWhatsApp } from '@/lib/telefono';

interface Cliente {
  id: string;
  telefonoWhatsapp: string;
  nombreCompleto: string | null;
  emailFacturacion: string | null;
  notasPreferencia: string | null;
  totalAsistencias: number;
  ausenciasStrikes: number;
  totalGastado: string | number;
  bloqueado: boolean;
  aceptaMarketing: boolean;
  createdAt: string;
}

interface Paciente {
  id: string;
  clienteId: string;
  nombre: string;
  numeroExpediente?: number;
  camposPersonalizados: Record<string, unknown>;
  activo: boolean;
  createdAt: string;
}

interface NotaClinicaMetadata {
  id: string;
  citaId: string;
  empleadoId: string;
  empleadoNombre: string | null;
  proximaRevisionEn: string | null;
  createdAt: string;
}

interface CitaHistorial {
  id: string;
  inicioEstimado: string;
  estado: string;
  empleado: { nombreCompleto: string } | null;
  servicio: { nombre: string } | null;
  combo: { nombre: string } | null;
  transaccion: { totalFacturado: string; metodoPago: string } | null;
}

const ESTADO_LABELS: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  programada: { label: 'Pendiente', variant: 'warning' },
  en_curso: { label: 'En sillón', variant: 'primary' },
  completada: { label: 'Completada', variant: 'success' },
  cancelada: { label: 'Cancelada', variant: 'neutral' },
  ausente_strike: { label: 'Ausente (Strike)', variant: 'destructive' },
  revision_manual: { label: 'Revisión manual', variant: 'neutral' },
};

type Tab = 'resumen' | 'historial' | 'pacientes' | 'notas';

const ETIQUETAS_CAMPO_PACIENTE: Record<string, string> = {
  especie: 'Especie',
  raza: 'Raza',
  alergias: 'Alergias',
  sexo: 'Sexo',
  color: 'Color',
  fecha_nacimiento: 'Nacimiento',
  microchip: 'Microchip',
  habitat: 'Hábitat',
  observaciones: 'Observaciones',
  peso_kg: 'Peso (kg)',
};

function formatearEtiquetaCampo(
  clave: string,
  configCampos: Array<{ entidad: string; clave: string; etiqueta: string; tipo: string }>,
): string {
  const configurado = configCampos.find((c) => c.entidad === 'paciente' && c.clave === clave);
  if (configurado?.etiqueta) return configurado.etiqueta;
  if (ETIQUETAS_CAMPO_PACIENTE[clave]) return ETIQUETAS_CAMPO_PACIENTE[clave];
  const limpia = clave.replace(/_/g, ' ').trim();
  return limpia ? limpia.charAt(0).toUpperCase() + limpia.slice(1) : clave;
}

function formatearValorCampo(
  clave: string,
  valor: unknown,
  configCampos: Array<{ entidad: string; clave: string; etiqueta: string; tipo: string }>,
): string {
  const texto = String(valor).trim();
  const configurado = configCampos.find((c) => c.entidad === 'paciente' && c.clave === clave);
  if (clave === 'sexo') return formatSexoLabel(texto) ?? texto;
  if (clave === 'habitat') return formatHabitatLabel(texto) ?? texto;
  if (
    clave === 'fecha_nacimiento' ||
    configurado?.tipo === 'fecha' ||
    (/^\d{4}-\d{2}-\d{2}$/.test(texto) && esFechaCalendarioValida(texto))
  ) {
    return formatFechaCorta(texto);
  }
  return texto;
}

function PerfilClienteContent() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.tenantSlug as string;
  const clienteId = params.clienteId as string;
  const toast = useToast();

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({ tenantSlug });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));
  const puedeModificarCliente =
    currentUser?.rol === 'admin' || currentUser?.rol === 'recepcion';
  const { industria, configCamposPersonalizados, terminologiaCliente } = useTenant();
  const mostrarPacientes = requierePaciente(industria);
  const mostrarCarnetSalud = tieneCarnetSalud(industria);

  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('resumen');
  const [successMsg, setSuccessMsg] = useState('');

  // Edición inline de datos básicos (tab Resumen)
  const [editing, setEditing] = useState(false);
  const [formNombre, setFormNombre] = useState('');
  const [formTelefono, setFormTelefono] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formAceptaMkt, setFormAceptaMkt] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  // Fechas de inasistencia
  const [inasistencias, setInasistencias] = useState<{ fecha: string }[] | null>(null);

  // Historial de citas
  const [citasList, setCitasList] = useState<CitaHistorial[] | null>(null);
  const [loadingCitas, setLoadingCitas] = useState(false);

  // Ficha de Pacientes (multi-industria)
  const [pacientesList, setPacientesList] = useState<Paciente[] | null>(null);
  const [loadingPacientes, setLoadingPacientes] = useState(false);
  const [formPacienteNombre, setFormPacienteNombre] = useState('');
  const [formPacienteCampos, setFormPacienteCampos] = useState<Record<string, string>>({});
  const [savingPaciente, setSavingPaciente] = useState(false);
  const [pacienteErrorMsg, setPacienteErrorMsg] = useState('');
  const [notasMetadataPorPaciente, setNotasMetadataPorPaciente] = useState<Record<string, NotaClinicaMetadata[]>>({});
  const [pacienteHistorialAbierto, setPacienteHistorialAbierto] = useState<string | null>(null);

  // Notas Internas
  const [formNotas, setFormNotas] = useState('');
  const [savingNotas, setSavingNotas] = useState(false);

  async function loadCliente() {
    setLoading(true);
    setError('');
    try {
      const c = await fetchApi<Cliente>(`/clientes/${clienteId}`);
      setCliente(c);
      setFormNombre(c.nombreCompleto || '');
      setFormTelefono(c.telefonoWhatsapp || '');
      setFormEmail(c.emailFacturacion || '');
      setFormAceptaMkt(c.aceptaMarketing);
      setFormNotas(c.notasPreferencia || '');
      if (c.ausenciasStrikes > 0) {
        fetchApi<{ fecha: string }[]>(`/clientes/${clienteId}/inasistencias`)
          .then((res) => setInasistencias(res || []))
          .catch(() => {});
      }
    } catch (err) {
      setError(mensajeDeError(err) || 'Error cargando el cliente.');
    } finally {
      setLoading(false);
    }
  }

  async function loadPacientes() {
    setLoadingPacientes(true);
    try {
      const res = await fetchApi<Paciente[]>(`/pacientes?clienteId=${clienteId}`);
      setPacientesList(res || []);
    } catch (err) {
      console.error('Error cargando pacientes:', err);
    } finally {
      setLoadingPacientes(false);
    }
  }

  useEffect(() => {
    if (!canRender) return;
    void (async () => {
      await loadCliente();
    })();
    if (mostrarPacientes) {
      void (async () => {
        await loadPacientes();
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRender, mostrarPacientes]);

  const loadCitas = async () => {
    setLoadingCitas(true);
    try {
      const res = await fetchApi<CitaHistorial[]>(`/clientes/${clienteId}/citas`);
      setCitasList(res || []);
    } catch (err) {
      console.error('Error cargando historial de citas:', err);
      toast.error('Error al cargar historial', mensajeDeError(err) || 'No se pudieron obtener las citas.');
    } finally {
      setLoadingCitas(false);
    }
  };

  useEffect(() => {
    if (!canRender) return;
    if (tab === 'historial' && citasList === null) {
      void (async () => {
        await loadCitas();
      })();
    }
    if (tab === 'pacientes' && mostrarPacientes && pacientesList === null) {
      void (async () => {
        await loadPacientes();
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRender, tab]);

  const handleGuardarDatos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeModificarCliente || !cliente) return;

    const telefonoLimpio = formTelefono.trim();
    const telefonoCambio = telefonoLimpio !== cliente.telefonoWhatsapp.trim();
    let telefonoParaEnviar: string | undefined;
    if (telefonoCambio) {
      const telefonoResult = reservaClienteSchema.shape.telefono.safeParse(telefonoLimpio);
      if (!telefonoResult.success) {
        setSaveError(telefonoResult.error.issues[0]?.message || 'Verifica el número ingresado');
        return;
      }
      telefonoParaEnviar = telefonoResult.data;
    }

    setSaving(true);
    setSaveError('');
    setSuccessMsg('');
    try {
      const actualizado = await fetchApi<Cliente>(`/clientes/${clienteId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nombreCompleto: formNombre.trim() || undefined,
          ...(telefonoCambio && { telefonoWhatsapp: telefonoParaEnviar }),
          emailFacturacion: formEmail.trim() || undefined,
          aceptaMarketing: formAceptaMkt,
        }),
      });
      setCliente(actualizado);
      setFormTelefono(actualizado.telefonoWhatsapp || '');
      setEditing(false);
      setSuccessMsg('Datos actualizados con éxito.');
      toast.success('Datos actualizados');
    } catch (err) {
      setSaveError(mensajeDeError(err) || 'Error guardando los datos.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBloqueo = async () => {
    if (!puedeModificarCliente || !cliente) return;
    try {
      const actualizado = await fetchApi<Cliente>(`/clientes/${clienteId}`, {
        method: 'PATCH',
        body: JSON.stringify({ bloqueado: !cliente.bloqueado }),
      });
      setCliente(actualizado);
      toast.success(
        actualizado.bloqueado ? 'Cliente bloqueado' : 'Cliente desbloqueado',
        actualizado.nombreCompleto || actualizado.telefonoWhatsapp,
      );
    } catch (err) {
      toast.error('No se pudo cambiar el estado', mensajeDeError(err) || 'Error al cambiar estado de bloqueo.');
    }
  };

  const handleToggleMkt = async () => {
    if (!puedeModificarCliente || !cliente) return;
    try {
      const actualizado = await fetchApi<Cliente>(`/clientes/${clienteId}`, {
        method: 'PATCH',
        body: JSON.stringify({ aceptaMarketing: !cliente.aceptaMarketing }),
      });
      setCliente(actualizado);
      setFormAceptaMkt(actualizado.aceptaMarketing);
      toast.success(
        'Preferencia Ley 81 actualizada',
        actualizado.aceptaMarketing ? 'Opt-In autorizado.' : 'Opt-In revocado.',
      );
    } catch (err) {
      toast.error('Error al actualizar Ley 81', mensajeDeError(err) || 'Error al actualizar preferencia Ley 81.');
    }
  };

  const handleGuardarNotas = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeModificarCliente) return;
    setSavingNotas(true);
    setSaveError('');
    setSuccessMsg('');
    try {
      const actualizado = await fetchApi<Cliente>(`/clientes/${clienteId}`, {
        method: 'PATCH',
        body: JSON.stringify({ notasPreferencia: formNotas.trim() || undefined }),
      });
      setCliente(actualizado);
      setSuccessMsg('Notas internas guardadas.');
      toast.success('Notas internas guardadas');
    } catch (err) {
      setSaveError(mensajeDeError(err) || 'Error guardando las notas.');
    } finally {
      setSavingNotas(false);
    }
  };

  const resetFormPaciente = () => {
    setFormPacienteNombre('');
    setFormPacienteCampos({});
    setPacienteErrorMsg('');
  };

  const handleAddPaciente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formPacienteNombre.trim()) {
      setPacienteErrorMsg(
        `El nombre ${terminologiaCliente === 'Dueño de mascota' ? 'de la mascota' : 'del paciente'} es requerido.`,
      );
      return;
    }

    setSavingPaciente(true);
    setPacienteErrorMsg('');
    try {
      await fetchApi('/pacientes', {
        method: 'POST',
        body: JSON.stringify({
          clienteId,
          nombre: formPacienteNombre.trim(),
          camposPersonalizados: formPacienteCampos,
        }),
      });
      resetFormPaciente();
      toast.success('Registro guardado');
      loadPacientes();
    } catch (err) {
      setPacienteErrorMsg(mensajeDeError(err) || 'Error al registrar.');
    } finally {
      setSavingPaciente(false);
    }
  };

  const handleVerHistorialClinico = async (pacienteId: string) => {
    if (pacienteHistorialAbierto === pacienteId) {
      setPacienteHistorialAbierto(null);
      return;
    }
    setPacienteHistorialAbierto(pacienteId);
    if (!notasMetadataPorPaciente[pacienteId]) {
      try {
        const res = await fetchApi<NotaClinicaMetadata[]>(`/notas-clinicas/metadata/paciente/${pacienteId}`);
        setNotasMetadataPorPaciente((prev) => ({ ...prev, [pacienteId]: res || [] }));
      } catch (err) {
        console.error('Error cargando historial clínico (metadata):', err);
      }
    }
  };

  if (!canRender) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 text-sm font-medium text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen min-w-0 bg-background text-foreground flex flex-col font-sans">
        <div className="border-b border-border px-4 sm:px-6 py-4 space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-6 w-52" />
        </div>
        <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 space-y-4">
              <Skeleton className="h-80 w-full rounded-xl" />
              <Skeleton className="h-44 w-full rounded-xl" />
            </div>
            <div className="lg:col-span-8">
              <Skeleton className="h-72 w-full rounded-xl" />
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (error || !cliente) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-4">
        <div className="max-w-md w-full">
          <EmptyState
            icon={<UserCheck />}
            title="No se pudo cargar el cliente"
            description={error || 'Cliente no encontrado.'}
            action={
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push(`/${tenantSlug}/admin/clientes`)}
              >
                <ArrowLeft />
                <span>Volver a clientes</span>
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const esVip = Number(cliente.totalGastado || 0) >= 50;
  const displayName = cliente.nombreCompleto || 'Cliente Registrado';
  const waUrl = construirUrlWhatsApp(cliente.telefonoWhatsapp);

  const tabs: { key: Tab; label: string; icon: typeof UserCheck; badge?: number }[] = [
    { key: 'resumen', label: 'Resumen', icon: UserCheck },
    { key: 'historial', label: 'Historial de citas', icon: History },
    ...(mostrarPacientes
      ? [
          {
            key: 'pacientes' as Tab,
            label: `Ficha de ${terminologiaCliente === 'Dueño de mascota' ? 'mascotas' : 'pacientes'}`,
            icon: PawPrint,
            badge: pacientesList !== null ? pacientesList.length : undefined,
          },
        ]
      : []),
    { key: 'notas', label: 'Notas internas', icon: StickyNote },
  ];

  return (
    <div className="min-h-screen min-w-0 bg-background text-foreground flex flex-col font-sans">
      <AdminPageHeader
        eyebrow={
          <button
            type="button"
            onClick={() => router.push(`/${tenantSlug}/admin/clientes`)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <ArrowLeft className="size-3.5" />
            <span>Volver a clientes</span>
          </button>
        }
        title={displayName}
        description={esVip ? 'Cliente VIP · alto valor de consumo' : undefined}
      >
        {cliente.bloqueado && (
          <Badge variant="destructive" dot>
            Bloqueado
          </Badge>
        )}
        {puedeModificarCliente ? (
          <>
            <Button type="button" variant="outline" size="sm" onClick={handleToggleMkt} title="Haz clic para cambiar permiso Ley 81">
              <ShieldCheck className={cliente.aceptaMarketing ? 'text-primary' : 'text-muted-foreground'} />
              <span>{cliente.aceptaMarketing ? 'Ley 81: Autorizado' : 'Ley 81: No opt-in'}</span>
            </Button>
            <Button
              type="button"
              variant={cliente.bloqueado ? 'outline' : 'destructive-soft'}
              size="sm"
              onClick={handleToggleBloqueo}
            >
              <Ban />
              <span>{cliente.bloqueado ? 'Desbloquear' : 'Bloquear'}</span>
            </Button>
          </>
        ) : (
          <Badge variant={cliente.aceptaMarketing ? 'primary' : 'neutral'}>
            {cliente.aceptaMarketing ? 'Ley 81: Autorizado' : 'Ley 81: No opt-in'}
          </Badge>
        )}
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {successMsg && (
          <Alert variant="success" onDismiss={() => setSuccessMsg('')}>
            {successMsg}
          </Alert>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Columna izquierda: resumen + tabs */}
          <div className="lg:col-span-4 space-y-4">
            <Card className="overflow-hidden">
              <div className="p-6 flex flex-col items-center text-center border-b border-border bg-surface">
                <Avatar name={displayName} size="lg" className="size-16 text-lg mb-3" />
                <h2 className="font-semibold text-base text-foreground">{displayName}</h2>
                <p className="text-xs text-muted-foreground mt-1">
                  Cliente desde{' '}
                  {new Date(cliente.createdAt).toLocaleDateString('es-PA', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </p>
                {esVip && (
                  <Badge variant="success" dot className="mt-3">
                    VIP
                  </Badge>
                )}
              </div>

              <CardContent className="p-4 space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <StatCard
                    label="Total gastado"
                    value={`$${Number(cliente.totalGastado || 0).toFixed(2)}`}
                  />
                  <StatCard label="Asistencias" value={cliente.totalAsistencias} />
                </div>

                {cliente.ausenciasStrikes > 0 && (
                  <Alert
                    variant="warning"
                    title={`${cliente.ausenciasStrikes} ${cliente.ausenciasStrikes === 1 ? 'strike' : 'strikes'} de inasistencia`}
                  >
                    {inasistencias === null ? (
                      <p className="text-xs">Cargando fechas...</p>
                    ) : inasistencias.length === 0 ? (
                      <p className="text-xs">Sin detalle de fechas.</p>
                    ) : (
                      <ul className="space-y-0.5 pt-1">
                        {inasistencias.map((i, idx) => (
                          <li key={idx} className="text-xs tabular">
                            {new Date(i.fecha).toLocaleDateString('es-PA', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Alert>
                )}

                <div className="space-y-2 text-xs pt-1 border-t border-border">
                  {waUrl ? (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 pt-2 text-foreground hover:text-primary transition-colors font-medium"
                    >
                      <MessageSquare className="size-4 text-muted-foreground shrink-0" />
                      <span className="tabular">{cliente.telefonoWhatsapp}</span>
                    </a>
                  ) : (
                    <div className="flex items-center gap-2.5 pt-2 text-muted-foreground font-medium">
                      <MessageSquare className="size-4 text-muted-foreground shrink-0" />
                      <span className="tabular">{cliente.telefonoWhatsapp}</span>
                    </div>
                  )}
                  {cliente.emailFacturacion && (
                    <a
                      href={`mailto:${cliente.emailFacturacion}`}
                      className="flex items-center gap-2.5 text-foreground hover:text-primary transition-colors font-medium"
                    >
                      <Mail className="size-4 text-muted-foreground shrink-0" />
                      <span className="truncate">{cliente.emailFacturacion}</span>
                    </a>
                  )}
                </div>
              </CardContent>
            </Card>

            <nav aria-label="Secciones del perfil" className="flex flex-col gap-1.5">
              {tabs.map((t) => {
                const Icon = t.icon;
                const active = tab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTab(t.key)}
                    aria-current={active ? 'page' : undefined}
                    className={`min-h-11 flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-left text-sm transition-colors cursor-pointer ${
                      active
                        ? 'bg-primary-soft border-primary-border text-primary font-semibold'
                        : 'border-transparent text-muted-foreground hover:bg-surface-hover hover:text-foreground font-medium'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className="size-4 shrink-0" />
                      <span>{t.label}</span>
                    </div>
                    {t.badge !== undefined && (
                      <Badge variant={active ? 'primary' : 'neutral'} className="tabular">
                        {t.badge}
                      </Badge>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Columna derecha: contenido de la tab activa */}
          <div className="lg:col-span-8 space-y-4">
            {tab === 'resumen' && (
              <Card>
                <CardHeader className="border-b border-border pb-3">
                  <CardTitle>Datos del cliente</CardTitle>
                  {!editing && puedeModificarCliente && (
                    <CardAction>
                      <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
                        Editar
                      </Button>
                    </CardAction>
                  )}
                </CardHeader>

                <CardContent className="space-y-4 pt-5">
                  {editing && puedeModificarCliente ? (
                    <form onSubmit={handleGuardarDatos} className="space-y-4">
                      <Field label="Nombre completo">
                        <Input
                          type="text"
                          value={formNombre}
                          onChange={(e) => setFormNombre(e.target.value)}
                        />
                      </Field>
                      <Field label="WhatsApp / Teléfono" required>
                        <Input
                          type="tel"
                          required
                          value={formTelefono}
                          onChange={(e) => setFormTelefono(e.target.value)}
                          placeholder="61234567"
                          className="tabular"
                        />
                      </Field>
                      <Field label="Email de facturación">
                        <Input
                          type="email"
                          value={formEmail}
                          onChange={(e) => setFormEmail(e.target.value)}
                        />
                      </Field>
                      {saveError && <Alert variant="destructive">{saveError}</Alert>}
                      <div className="flex items-center justify-end gap-2 pt-2">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={saving}
                          onClick={() => {
                            setEditing(false);
                            setFormNombre(cliente.nombreCompleto || '');
                            setFormTelefono(cliente.telefonoWhatsapp || '');
                            setFormEmail(cliente.emailFacturacion || '');
                            setSaveError('');
                          }}
                        >
                          <X />
                          <span>Cancelar</span>
                        </Button>
                        <Button type="submit" loading={saving}>
                          {!saving && <Save />}
                          <span>{saving ? 'Guardando...' : 'Guardar'}</span>
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                      <div>
                        <p className="text-xs font-medium text-muted-foreground mb-0.5">WhatsApp</p>
                        <p className="font-semibold text-foreground tabular">{cliente.telefonoWhatsapp}</p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-muted-foreground mb-0.5">Email</p>
                        <p className="font-semibold text-foreground">
                          {cliente.emailFacturacion || 'Sin registrar'}
                        </p>
                      </div>
                    </div>
                  )}

                  {cliente.notasPreferencia && (
                    <div className="pt-4 border-t border-border">
                      <p className="text-xs font-medium text-muted-foreground mb-1 flex items-center gap-1.5">
                        <ShieldCheck className="size-3.5" />
                        <span>Preferencias registradas</span>
                      </p>
                      <p className="text-sm text-foreground">&ldquo;{cliente.notasPreferencia}&rdquo;</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {tab === 'historial' && (
              <Card>
                <CardHeader className="border-b border-border pb-3">
                  <div className="flex items-center gap-2">
                    <History className="size-4 text-primary" />
                    <CardTitle>Historial de citas</CardTitle>
                  </div>
                  <CardAction>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={loadCitas}
                      disabled={loadingCitas}
                      title="Actualizar historial"
                      aria-label="Actualizar historial de citas"
                    >
                      <RefreshCw className={loadingCitas ? 'animate-spin' : ''} />
                    </Button>
                  </CardAction>
                </CardHeader>

                <CardContent className="pt-4">
                  {loadingCitas && citasList === null ? (
                    <div className="space-y-2.5">
                      <Skeleton className="h-16 w-full rounded-xl" />
                      <Skeleton className="h-16 w-full rounded-xl" />
                      <Skeleton className="h-16 w-full rounded-xl" />
                    </div>
                  ) : citasList && citasList.length === 0 ? (
                    <EmptyState
                      icon={<History />}
                      title="Sin citas registradas"
                      description="Este cliente aún no tiene historial de atenciones."
                      className="border-0 bg-transparent py-6"
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {(citasList || []).map((c) => {
                        const estadoInfo = ESTADO_LABELS[c.estado] || ESTADO_LABELS.programada;
                        return (
                          <div
                            key={c.id}
                            className="flex items-center justify-between gap-3 p-3.5 bg-surface border border-border rounded-xl"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-sm text-foreground">
                                  {c.servicio?.nombre || c.combo?.nombre || 'Servicio'}
                                </span>
                                <Badge variant={estadoInfo.variant} dot>
                                  {estadoInfo.label}
                                </Badge>
                              </div>
                              <p className="text-xs text-muted-foreground mt-1">
                                {new Date(c.inicioEstimado).toLocaleDateString('es-PA', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                                {' · '}
                                {c.empleado?.nombreCompleto || 'Sin asignar'}
                              </p>
                            </div>
                            {c.transaccion && (
                              <span className="font-semibold text-success text-sm tabular shrink-0">
                                ${Number(c.transaccion.totalFacturado).toFixed(2)}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {tab === 'pacientes' && mostrarPacientes && (
              <Card>
                <CardHeader className="border-b border-border pb-3">
                  <div className="flex items-center gap-2">
                    <PawPrint className="size-4 text-primary" />
                    <CardTitle>
                      {terminologiaCliente === 'Dueño de mascota'
                        ? 'Mascotas registradas'
                        : 'Pacientes registrados'}
                    </CardTitle>
                  </div>
                </CardHeader>

                <CardContent className="space-y-5 pt-4">
                  {loadingPacientes || pacientesList === null ? (
                    <div className="space-y-2.5">
                      <Skeleton className="h-16 w-full rounded-xl" />
                      <Skeleton className="h-16 w-full rounded-xl" />
                    </div>
                  ) : pacientesList.length === 0 ? (
                    <EmptyState
                      icon={<PawPrint />}
                      title={`Aún no hay ${terminologiaCliente === 'Dueño de mascota' ? 'mascotas' : 'pacientes'} registrados`}
                      description="Agrega el primero con el formulario de abajo."
                      className="border-0 bg-transparent py-4"
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {pacientesList.map((p) => {
                        const expedienteLabel = formatNumeroExpediente(p.numeroExpediente);
                        const resumenCampos = Object.entries(p.camposPersonalizados || {})
                          .filter(([k, v]) => {
                            if (mostrarCarnetSalud && k === 'peso_kg') return false;
                            if (v === null || v === undefined || typeof v === 'object') return false;
                            return String(v).trim().length > 0;
                          })
                          .map(([k, v]) => {
                            const etiqueta = formatearEtiquetaCampo(k, configCamposPersonalizados);
                            const valor = formatearValorCampo(k, v, configCamposPersonalizados);
                            return `${etiqueta}: ${valor}`;
                          });

                        return (
                          <div key={p.id} className="bg-surface border border-border rounded-xl p-3.5 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-sm text-foreground">{p.nombre}</span>
                                  {expedienteLabel && (
                                    <Badge variant="neutral" className="tabular font-mono">
                                      {expedienteLabel}
                                    </Badge>
                                  )}
                                </div>
                                {resumenCampos.length > 0 && (
                                  <span className="text-xs text-muted-foreground">
                                    {resumenCampos.join(' · ')}
                                  </span>
                                )}
                              </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {mostrarCarnetSalud && (
                                <Link
                                  href={`/${tenantSlug}/admin/pacientes/${p.id}`}
                                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                                >
                                  <PawPrint className="size-3.5" aria-hidden="true" />
                                  <span>Abrir ficha</span>
                                </Link>
                              )}
                              {currentUser?.rol === 'admin' && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="icon-sm"
                                  onClick={() => handleVerHistorialClinico(p.id)}
                                  title="Ver historial clínico (metadata, sin contenido)"
                                  aria-label={`Ver historial clínico de ${p.nombre}`}
                                >
                                  <FileClock />
                                </Button>
                              )}
                            </div>
                          </div>

                          {pacienteHistorialAbierto === p.id && (
                            <div className="bg-card border border-border rounded-lg p-3 space-y-1.5">
                              {(notasMetadataPorPaciente[p.id] || []).length === 0 ? (
                                <p className="text-xs text-muted-foreground">Sin notas clínicas registradas.</p>
                              ) : (
                                notasMetadataPorPaciente[p.id].map((n) => (
                                  <div
                                    key={n.id}
                                    className="text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2"
                                  >
                                    <span>
                                      {new Date(n.createdAt).toLocaleDateString()} — {n.empleadoNombre || 'Empleado'}
                                    </span>
                                    {n.proximaRevisionEn && (
                                      <Badge variant="neutral">Próx. revisión: {n.proximaRevisionEn}</Badge>
                                    )}
                                  </div>
                                ))
                              )}
                              <p className="text-[11px] text-muted-foreground pt-1.5 border-t border-border">
                                Solo el profesional autor puede ver el contenido clínico completo.
                              </p>
                            </div>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="bg-surface border border-dashed border-border rounded-xl p-4 space-y-3">
                    <Field label="Nombre">
                      <Input
                        type="text"
                        value={formPacienteNombre}
                        onChange={(e) => setFormPacienteNombre(e.target.value)}
                        placeholder="Ej. Firulais"
                      />
                    </Field>

                    {configCamposPersonalizados
                      .filter(
                        (campo) =>
                          campo.entidad === 'paciente' &&
                          !(mostrarCarnetSalud && campo.clave === 'peso_kg'),
                      )
                      .map((campo) => (
                        <Field key={campo.clave} label={campo.etiqueta} required={campo.requerido}>
                          <Input
                            type={campo.tipo === 'numero' ? 'number' : campo.tipo === 'fecha' ? 'date' : 'text'}
                            value={formPacienteCampos[campo.clave] || ''}
                            onChange={(e) =>
                              setFormPacienteCampos((prev) => ({ ...prev, [campo.clave]: e.target.value }))
                            }
                          />
                        </Field>
                      ))}

                    {pacienteErrorMsg && <Alert variant="destructive">{pacienteErrorMsg}</Alert>}

                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleAddPaciente}
                      loading={savingPaciente}
                      className="w-full"
                    >
                      {!savingPaciente && <Plus />}
                      <span>{savingPaciente ? 'Guardando...' : 'Registrar paciente'}</span>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {tab === 'notas' && (
              <Card>
                {puedeModificarCliente ? (
                  <form onSubmit={handleGuardarNotas}>
                    <CardHeader className="border-b border-border pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <StickyNote className="size-4 text-primary" />
                          <CardTitle>Notas internas</CardTitle>
                        </div>
                        <CardDescription className="mt-1">
                          Preferencias, alergias u observaciones que el equipo debe tener en cuenta al atender a este
                          cliente.
                        </CardDescription>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-4 pt-5">
                      <Field label="Observaciones">
                        <Textarea
                          rows={6}
                          value={formNotas}
                          onChange={(e) => setFormNotas(e.target.value)}
                          placeholder="Ej. Preferencias de atención, indicaciones especiales..."
                        />
                      </Field>
                      {saveError && <Alert variant="destructive">{saveError}</Alert>}
                      <div className="flex justify-end">
                        <Button type="submit" loading={savingNotas}>
                          {!savingNotas && <Save />}
                          <span>{savingNotas ? 'Guardando...' : 'Guardar notas'}</span>
                        </Button>
                      </div>
                    </CardContent>
                  </form>
                ) : (
                  <>
                    <CardHeader className="border-b border-border pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <StickyNote className="size-4 text-primary" />
                          <CardTitle>Notas internas</CardTitle>
                        </div>
                        <CardDescription className="mt-1">
                          Preferencias, alergias u observaciones registradas para este cliente.
                        </CardDescription>
                      </div>
                    </CardHeader>
                    <CardContent className="pt-5">
                      {cliente.notasPreferencia ? (
                        <p className="text-sm text-foreground whitespace-pre-wrap">
                          {cliente.notasPreferencia}
                        </p>
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          Sin notas internas registradas.
                        </p>
                      )}
                    </CardContent>
                  </>
                )}
              </Card>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default function PerfilClientePage() {
  return (
    <ToastProvider>
      <PerfilClienteContent />
    </ToastProvider>
  );
}
