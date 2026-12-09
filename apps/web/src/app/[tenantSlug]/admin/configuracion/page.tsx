'use client';

import React, { useEffect, useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams, useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import {
  Users,
  ShieldAlert,
  RefreshCw,
  Save,
  ShoppingBag,
  History,
  Calendar,
  Building2,
  Settings2,
  Image as ImageIcon,
  ArrowRight,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useTenant } from '@/lib/tenant-context';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { HorarioLocalCard } from '@/components/admin/HorarioLocalCard';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface AuditLog {
  id: string;
  accion: string;
  tablaAfectada: string;
  usuario?: {
    nombreCompleto: string;
    rol: string;
  };
  // jsonb del backend: forma libre. Solo se renderiza con JSON.stringify.
  payloadAntes?: unknown;
  payloadDespues?: unknown;
  ipOrigen?: string;
  createdAt: string;
}

interface BloqueoHistorial {
  id: string;
  tipo: string;
  inicio: string;
  fin: string;
  notas?: string;
  empleado?: {
    nombreCompleto: string;
    rol: string;
  };
}

interface IdentidadNegocio {
  nombreComercial: string;
  ruc: string | null;
  telefonoNegocio: string | null;
  direccion: string | null;
  colorPrimario: string | null;
  logoUrl: string | null;
}

const LABEL_TIPO_BLOQUEO: Record<string, string> = {
  vacaciones: 'Vacaciones',
  permiso_personal: 'Permiso Personal',
  emergencia: 'Emergencia / Médico',
  mantenimiento: 'Capacitación / Evento',
};

type ConfigTab = 'operacion' | 'identidad' | 'ausencias' | 'auditoria';

export default function AdminConfiguracionPage() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.tenantSlug as string;
  const {
    terminologiaEmpleado,
    terminologiaServicio,
    killSwitchActivo: initialKillSwitch,
  } = useTenant();

  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [historialBloqueos, setHistorialBloqueos] = useState<BloqueoHistorial[]>([]);
  const [killSwitchActivo, setKillSwitchActivo] = useState(Boolean(initialKillSwitch));

  const [activeTab, setActiveTab] = useState<ConfigTab>('operacion');
  const [identidadForm, setIdentidadForm] = useState({
    nombreComercial: '',
    ruc: '',
    telefonoNegocio: '',
    direccion: '',
    colorPrimario: '#0f766e',
    logoUrl: '',
  });
  const [savingIdentidad, setSavingIdentidad] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [confirmKillSwitchOpen, setConfirmKillSwitchOpen] = useState(false);
  const [bloqueoAEliminar, setBloqueoAEliminar] = useState<BloqueoHistorial | null>(null);
  const [eliminandoBloqueo, setEliminandoBloqueo] = useState(false);

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({
    tenantSlug,
    requiredRole: 'admin',
  });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  useEffect(() => {
    if (!canRender) return;
    loadData();
  }, [canRender]);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [resAudit, resBloqueos, resIdentidad] = await Promise.all([
        fetchApi<AuditLog[]>('/audit?limit=25'),
        fetchApi<BloqueoHistorial[]>('/horarios/bloqueos-historial'),
        fetchApi<IdentidadNegocio>('/usuarios/configuracion/identidad'),
      ]);
      setAuditLogs(resAudit || []);
      setHistorialBloqueos(resBloqueos || []);
      setIdentidadForm({
        nombreComercial: resIdentidad.nombreComercial || '',
        ruc: resIdentidad.ruc || '',
        telefonoNegocio: resIdentidad.telefonoNegocio || '',
        direccion: resIdentidad.direccion || '',
        colorPrimario: resIdentidad.colorPrimario || '#0f766e',
        logoUrl: resIdentidad.logoUrl || '',
      });
    } catch (err) {
      console.error('Error cargando configuración:', err);
      setError(mensajeDeError(err) || 'Error al conectar con la configuración.');
    } finally {
      setLoading(false);
    }
  }

  const handleSaveIdentidad = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingIdentidad(true);
    setError('');
    setSuccessMsg('');

    try {
      await fetchApi<IdentidadNegocio>('/usuarios/configuracion/identidad', {
        method: 'PATCH',
        body: JSON.stringify({
          nombreComercial: identidadForm.nombreComercial.trim(),
          ruc: identidadForm.ruc.trim() || undefined,
          telefonoNegocio: identidadForm.telefonoNegocio.trim() || undefined,
          // Cadena vacía = quitar la dirección.
          direccion: identidadForm.direccion.trim(),
          colorPrimario: identidadForm.colorPrimario,
          logoUrl: identidadForm.logoUrl.trim() || undefined,
        }),
      });
      setSuccessMsg(
        'Identidad del negocio actualizada. Los cambios se reflejarán en el portal público al recargar.',
      );
    } catch (err) {
      setError(mensajeDeError(err) || 'Error al actualizar la identidad del negocio.');
    } finally {
      setSavingIdentidad(false);
    }
  };

  const handleConfirmToggleKillSwitch = async () => {
    const nuevoEstado = !killSwitchActivo;
    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      const res = await fetchApi<{ killSwitchActivo: boolean; message: string }>(
        '/usuarios/configuracion/kill-switch',
        {
          method: 'POST',
          body: JSON.stringify({ activo: nuevoEstado }),
        },
      );

      setKillSwitchActivo(res.killSwitchActivo);
      setSuccessMsg(res.message);
      setConfirmKillSwitchOpen(false);
      loadData();
    } catch (err) {
      setError(mensajeDeError(err) || 'Error al cambiar Kill Switch.');
      setConfirmKillSwitchOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmEliminarBloqueo = async () => {
    if (!bloqueoAEliminar) return;
    setEliminandoBloqueo(true);
    setError('');
    setSuccessMsg('');

    try {
      await fetchApi(`/horarios/bloqueos/${bloqueoAEliminar.id}`, {
        method: 'DELETE',
      });
      setHistorialBloqueos((prev) => prev.filter((item) => item.id !== bloqueoAEliminar.id));
      setBloqueoAEliminar(null);
      setSuccessMsg('Bloqueo eliminado correctamente.');
      fetchApi<AuditLog[]>('/audit?limit=25')
        .then((resAudit) => setAuditLogs(resAudit || []))
        .catch(() => {});
    } catch (err) {
      setBloqueoAEliminar(null);
      setError(mensajeDeError(err) || 'Error al quitar el bloqueo.');
    } finally {
      setEliminandoBloqueo(false);
    }
  };

  if (!canRender) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 text-sm font-semibold text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  const now = new Date();

  return (
    <div className="min-h-screen min-w-0 bg-background text-foreground flex flex-col font-sans">
      <AdminPageHeader
        title="Configuración"
        description="Identidad de marca y operación del negocio"
      >
        <Button variant="outline" size="sm" onClick={loadData} disabled={loading}>
          <RefreshCw className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          <span>Actualizar</span>
        </Button>
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-5xl w-full mx-auto p-4 pb-24 sm:p-6 space-y-6">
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

        <Tabs
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as ConfigTab)}
          className="space-y-4"
        >
          <TabsList variant="underline">
            <TabsTrigger value="operacion">
              <Settings2 className="size-3.5" aria-hidden="true" />
              <span>Operación</span>
            </TabsTrigger>
            <TabsTrigger value="identidad">
              <Building2 className="size-3.5" aria-hidden="true" />
              <span>Identidad del Negocio</span>
            </TabsTrigger>
            <TabsTrigger value="ausencias">
              <Calendar className="size-3.5" aria-hidden="true" />
              <span>Ausencias y Licencias</span>
            </TabsTrigger>
            <TabsTrigger value="auditoria">
              <History className="size-3.5" aria-hidden="true" />
              <span>Auditoría</span>
            </TabsTrigger>
          </TabsList>

          {loading && auditLogs.length === 0 && !identidadForm.nombreComercial ? (
            <div className="space-y-3 pt-2">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-44 w-full" />
            </div>
          ) : (
            <>
              {/* TAB: OPERACIÓN */}
              <TabsContent value="operacion" className="space-y-5">
                <Card
                  className={
                    killSwitchActivo ? 'border-destructive-border bg-destructive-soft/40' : ''
                  }
                >
                  <CardHeader>
                    <div className="space-y-1 min-w-0">
                      <CardTitle className="flex items-center gap-2">
                        <ShieldAlert
                          className={`size-4 shrink-0 ${
                            killSwitchActivo ? 'text-destructive' : 'text-muted-foreground'
                          }`}
                          aria-hidden="true"
                        />
                        <span>Pausa Operativa / Kill-Switch de Emergencia</span>
                      </CardTitle>
                      <CardDescription>
                        Detiene inmediatamente la agenda pública y mutaciones. El administrador
                        mantiene 100% el acceso para reactivar.
                      </CardDescription>
                    </div>
                    <Badge variant={killSwitchActivo ? 'destructive' : 'success'} dot>
                      {killSwitchActivo ? 'Pausa activa' : 'Operando'}
                    </Badge>
                  </CardHeader>
                  <CardContent className="pt-0 flex justify-end">
                    <Button
                      variant={killSwitchActivo ? 'default' : 'destructive'}
                      size="sm"
                      disabled={saving}
                      onClick={() => setConfirmKillSwitchOpen(true)}
                    >
                      {killSwitchActivo
                        ? 'Reanudar operación'
                        : 'Activar pausa de emergencia'}
                    </Button>
                  </CardContent>
                </Card>

                {(!currentUser || currentUser.rol === 'admin') && <HorarioLocalCard />}

                <Card>
                  <CardHeader className="border-b border-border pb-4">
                    <div className="space-y-1">
                      <CardTitle>Módulos y Catálogos</CardTitle>
                      <CardDescription>
                        Accesos directos a la gestión de catálogos, equipo, comisiones y horarios.
                      </CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent className="divide-y divide-border p-0">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-5">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground">
                          <Users className="size-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground">
                            Equipo, Comisiones y Horarios
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Configura comisiones por {terminologiaServicio.toLowerCase()} y
                            productos, horarios laborales e invitaciones de{' '}
                            {terminologiaEmpleado.toLowerCase()}s.
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() => router.push(`/${tenantSlug}/admin/empleados`)}
                      >
                        <span>Ir a {terminologiaEmpleado}s</span>
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-5">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground">
                          <Sparkles className="size-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground">
                            Catálogo de {terminologiaServicio}s y Combos
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Gestiona tu oferta de {terminologiaServicio.toLowerCase()}s y
                            los combos disponibles.
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() => router.push(`/${tenantSlug}/admin/servicios`)}
                      >
                        <span>Gestionar {terminologiaServicio}s</span>
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-5">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground">
                          <ShoppingBag className="size-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground">
                            Catálogo de Productos e Inventario Retail
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Gestiona los productos adicionales que vendes en mostrador y su
                            inventario.
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() => router.push(`/${tenantSlug}/admin/productos`)}
                      >
                        <span>Gestionar Productos</span>
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              {/* TAB: IDENTIDAD DEL NEGOCIO */}
              <TabsContent value="identidad">
                <Card>
                  <CardHeader className="border-b border-border pb-4">
                    <div className="space-y-1">
                      <CardTitle className="flex items-center gap-2">
                        <Building2 className="size-4 text-primary" aria-hidden="true" />
                        <span>Identidad del Negocio</span>
                      </CardTitle>
                      <CardDescription>
                        Nombre comercial, datos fiscales y marca visual que ven tus clientes en el
                        portal de reserva.
                      </CardDescription>
                    </div>
                  </CardHeader>

                  <CardContent>
                    <form onSubmit={handleSaveIdentidad} className="space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Nombre comercial" required>
                          <Input
                            type="text"
                            required
                            value={identidadForm.nombreComercial}
                            onChange={(e) =>
                              setIdentidadForm({
                                ...identidadForm,
                                nombreComercial: e.target.value,
                              })
                            }
                          />
                        </Field>

                        <Field label="RUC">
                          <Input
                            type="text"
                            value={identidadForm.ruc}
                            onChange={(e) =>
                              setIdentidadForm({ ...identidadForm, ruc: e.target.value })
                            }
                            placeholder="Sin especificar"
                            className="font-mono"
                          />
                        </Field>

                        <Field label="Teléfono del negocio">
                          <Input
                            type="text"
                            value={identidadForm.telefonoNegocio}
                            onChange={(e) =>
                              setIdentidadForm({
                                ...identidadForm,
                                telefonoNegocio: e.target.value,
                              })
                            }
                            placeholder="Sin especificar"
                            className="font-mono"
                          />
                        </Field>

                        <Field
                          label="Dirección"
                          hint="Opcional. Se imprime en la receta, bajo el nombre del negocio."
                        >
                          <Input
                            type="text"
                            maxLength={200}
                            value={identidadForm.direccion}
                            onChange={(e) =>
                              setIdentidadForm({
                                ...identidadForm,
                                direccion: e.target.value,
                              })
                            }
                            placeholder="Sin especificar"
                          />
                        </Field>

                        <Field
                          label="Color primario de marca"
                          hint="Controla el acento principal del portal de reserva y del panel."
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              aria-label="Selector de color primario"
                              value={identidadForm.colorPrimario}
                              onChange={(e) =>
                                setIdentidadForm({
                                  ...identidadForm,
                                  colorPrimario: e.target.value,
                                })
                              }
                              className="size-11 shrink-0 rounded-lg border border-input cursor-pointer bg-card p-1"
                            />
                            <Input
                              type="text"
                              value={identidadForm.colorPrimario}
                              onChange={(e) =>
                                setIdentidadForm({
                                  ...identidadForm,
                                  colorPrimario: e.target.value,
                                })
                              }
                              pattern="^#[0-9A-Fa-f]{6}$"
                              className="font-mono uppercase"
                            />
                          </div>
                        </Field>

                        <Field
                          label="URL del logo"
                          hint="Se muestra en el encabezado del portal público en lugar de la inicial."
                          className="sm:col-span-2"
                        >
                          <div className="flex items-center gap-3">
                            {identidadForm.logoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={identidadForm.logoUrl}
                                alt="Logo del negocio"
                                className="size-11 rounded-lg object-cover border border-border shrink-0"
                                onError={(e) => {
                                  (e.target as HTMLImageElement).style.visibility = 'hidden';
                                }}
                              />
                            ) : (
                              <div className="size-11 rounded-lg border border-dashed border-border bg-surface flex items-center justify-center text-muted-foreground shrink-0">
                                <ImageIcon className="size-4" aria-hidden="true" />
                              </div>
                            )}
                            <Input
                              type="url"
                              value={identidadForm.logoUrl}
                              onChange={(e) =>
                                setIdentidadForm({ ...identidadForm, logoUrl: e.target.value })
                              }
                              placeholder="https://..."
                            />
                          </div>
                        </Field>
                      </div>

                      <div className="flex justify-end pt-2 border-t border-border">
                        <Button type="submit" loading={savingIdentidad}>
                          <Save className="size-4" aria-hidden="true" />
                          <span>
                            {savingIdentidad ? 'Guardando...' : 'Guardar Identidad del Negocio'}
                          </span>
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              </TabsContent>

              {/* TAB: AUSENCIAS Y LICENCIAS */}
              <TabsContent value="ausencias">
                <Card>
                  <CardHeader className="border-b border-border pb-4">
                    <div className="space-y-1">
                      <CardTitle className="flex items-center gap-2">
                        <Calendar className="size-4 text-primary" aria-hidden="true" />
                        <span>Historial de Ausencias, Vacaciones y Licencias</span>
                      </CardTitle>
                      <CardDescription>
                        Registro histórico de todos los permisos, días libres y vacaciones otorgados
                        al personal.
                      </CardDescription>
                    </div>
                  </CardHeader>

                  <CardContent className="pt-4">
                    {historialBloqueos.length === 0 ? (
                      <EmptyState
                        icon={<Calendar />}
                        title="Sin registros de ausencias"
                        description="No hay registros históricos de vacaciones o permisos en el sistema."
                      />
                    ) : (
                      <Table mobileCards>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{terminologiaEmpleado}</TableHead>
                            <TableHead>Tipo permiso</TableHead>
                            <TableHead>Período otorgado</TableHead>
                            <TableHead>Estado</TableHead>
                            <TableHead>Motivo / Notas</TableHead>
                            <TableHead className="text-right">Acciones</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {historialBloqueos.map((b) => {
                            const ini = new Date(b.inicio);
                            const fin = new Date(b.fin);
                            const enCurso = now >= ini && now <= fin;
                            const programado = ini > now;

                            return (
                              <TableRow key={b.id}>
                                <TableCell label={terminologiaEmpleado} className="font-semibold">
                                  {b.empleado?.nombreCompleto || `${terminologiaEmpleado} Staff`}
                                </TableCell>
                                <TableCell label="Tipo permiso">
                                  <Badge variant="primary" className="uppercase text-[11px]">
                                    {LABEL_TIPO_BLOQUEO[b.tipo] ?? b.tipo}
                                  </Badge>
                                </TableCell>
                                <TableCell
                                  label="Período"
                                  className="font-mono text-xs text-muted-foreground tabular"
                                >
                                  {ini.toLocaleDateString()}{' '}
                                  {ini.toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}{' '}
                                  — {fin.toLocaleDateString()}{' '}
                                  {fin.toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </TableCell>
                                <TableCell label="Estado">
                                  <Badge
                                    variant={
                                      enCurso ? 'success' : programado ? 'primary' : 'neutral'
                                    }
                                    dot
                                  >
                                    {enCurso
                                      ? 'En curso'
                                      : programado
                                        ? 'Programado'
                                        : 'Pasado'}
                                  </Badge>
                                </TableCell>
                                <TableCell
                                  label="Motivo / Notas"
                                  className="text-muted-foreground"
                                >
                                  {b.notas || 'Sin especificación'}
                                </TableCell>
                                <TableCell label="Acciones" className="md:text-right">
                                  {b.tipo !== 'lock_reserva' ? (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-sm"
                                      disabled={eliminandoBloqueo}
                                      onClick={() => setBloqueoAEliminar(b)}
                                      title="Quitar bloqueo"
                                      aria-label={`Quitar bloqueo de ${b.empleado?.nombreCompleto || terminologiaEmpleado}`}
                                      className="text-muted-foreground hover:text-destructive"
                                    >
                                      <Trash2 className="size-4" aria-hidden="true" />
                                    </Button>
                                  ) : (
                                    <span className="text-xs text-muted-foreground">—</span>
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* TAB: AUDITORÍA */}
              <TabsContent value="auditoria">
                <Card>
                  <CardHeader className="border-b border-border pb-4">
                    <div className="space-y-1">
                      <CardTitle className="flex items-center gap-2">
                        <History className="size-4 text-primary" aria-hidden="true" />
                        <span>Historial de Auditoría y Trazabilidad Inmutable</span>
                      </CardTitle>
                      <CardDescription>
                        Registro cronológico auditable de cambios en comisiones, cierres de caja,
                        pausas de emergencia e IP de origen.
                      </CardDescription>
                    </div>
                  </CardHeader>

                  <CardContent className="pt-4">
                    {auditLogs.length === 0 ? (
                      <EmptyState
                        icon={<History />}
                        title="Sin registros de auditoría"
                        description="No hay registros de auditoría almacenados para este local."
                      />
                    ) : (
                      <Table mobileCards>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Fecha / Hora</TableHead>
                            <TableHead>Acción</TableHead>
                            <TableHead>Usuario / Admin</TableHead>
                            <TableHead>Tabla afectada</TableHead>
                            <TableHead>IP origen</TableHead>
                            <TableHead className="text-right">Detalle cambio</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {auditLogs.map((log) => (
                            <TableRow key={log.id}>
                              <TableCell
                                label="Fecha / Hora"
                                className="font-mono text-xs text-muted-foreground whitespace-nowrap tabular"
                              >
                                {new Date(log.createdAt).toLocaleString()}
                              </TableCell>
                              <TableCell label="Acción">
                                <Badge variant="neutral" className="uppercase font-mono text-[11px]">
                                  {log.accion}
                                </Badge>
                              </TableCell>
                              <TableCell label="Usuario" className="font-medium">
                                {log.usuario?.nombreCompleto || 'Sistema / Admin'}
                              </TableCell>
                              <TableCell
                                label="Tabla"
                                className="font-mono text-xs text-muted-foreground"
                              >
                                {log.tablaAfectada}
                              </TableCell>
                              <TableCell
                                label="IP origen"
                                className="font-mono text-xs text-muted-foreground"
                              >
                                {log.ipOrigen || '—'}
                              </TableCell>
                              <TableCell label="Detalle" className="md:text-right">
                                {log.payloadDespues ? (
                                  <span className="block max-w-xs md:ml-auto break-all font-mono text-[11px] text-muted-foreground">
                                    {JSON.stringify(log.payloadDespues)}
                                  </span>
                                ) : (
                                  <span className="text-xs text-muted-foreground italic">
                                    Sin payload
                                  </span>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
            </>
          )}
        </Tabs>
      </main>

      {/* Confirmación de Kill-Switch */}
      <ConfirmDialog
        open={confirmKillSwitchOpen}
        onOpenChange={(open) => {
          if (!open) setConfirmKillSwitchOpen(false);
        }}
        title={
          killSwitchActivo
            ? '¿Reanudar operación del local?'
            : '¿Activar pausa de emergencia?'
        }
        description={
          killSwitchActivo
            ? 'Se rehabilitará la agenda pública y las operaciones del portal.'
            : 'Se detendrá inmediatamente la agenda pública y nuevas mutaciones. El administrador conserva acceso total para reactivar.'
        }
        variant={killSwitchActivo ? 'default' : 'destructive'}
        confirmLabel={killSwitchActivo ? 'Reanudar operación' : 'Activar pausa'}
        loading={saving}
        onConfirm={handleConfirmToggleKillSwitch}
      />

      <ConfirmDialog
        open={Boolean(bloqueoAEliminar)}
        onOpenChange={(open) => {
          if (!open && !eliminandoBloqueo) setBloqueoAEliminar(null);
        }}
        title="¿Quitar ausencia o bloqueo?"
        description={
          bloqueoAEliminar
            ? `Se eliminará el bloqueo (${LABEL_TIPO_BLOQUEO[bloqueoAEliminar.tipo] ?? bloqueoAEliminar.tipo}) de ${bloqueoAEliminar.empleado?.nombreCompleto || terminologiaEmpleado} y su agenda volverá a estar disponible en ese período.`
            : ''
        }
        variant="destructive"
        confirmLabel="Quitar bloqueo"
        cancelLabel="Cancelar"
        loading={eliminandoBloqueo}
        onConfirm={handleConfirmEliminarBloqueo}
      />
    </div>
  );
}
