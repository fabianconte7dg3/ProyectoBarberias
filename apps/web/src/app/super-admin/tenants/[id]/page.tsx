'use client';

import React, { useEffect, useState, use, useCallback } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminStore } from '@/lib/adminStore';
import { RecuperarAccesoDueno } from '@/components/super-admin/RecuperarAccesoDueno';
import {
  Users,
  AlertTriangle,
  ArrowLeft,
  History,
  ExternalLink,
  ShieldCheck,
  DollarSign,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button, buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StatCard } from '@/components/ui/stat-card';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useToast } from '@/components/ui/toast';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface TenantDetail {
  barberia: {
    id: string;
    nombreComercial: string;
    slug: string;
    estado: 'activo' | 'suspendido_pago' | 'cancelado';
    planId: 'independiente' | 'basico' | 'pro' | 'premium';
    planSuscripcion: 'independiente' | 'basico' | 'pro' | 'premium';
    bloqueadoPorPlataforma: boolean;
    telefonoNegocio?: string | null;
    createdAt: string;
  };
  staff: Array<{
    id: string;
    nombreCompleto: string;
    email: string;
    rol: string;
    activo: boolean;
  }>;
  whatsappConfig: {
    estado: string;
    qrCode?: string;
    updatedAt?: string;
  };
  metricas: {
    totalCitas: number;
    citasCompletadas: number;
    citasCanceladas: number;
    totalFacturado: number;
  };
  auditLogs: Array<{
    id: string;
    accion: string;
    tablaAfectada: string;
    // jsonb del backend: forma libre. Solo se renderiza con JSON.stringify.
    payloadAntes: unknown;
    payloadDespues: unknown;
    createdAt: string;
  }>;
}

const ESTADO_LABELS: Record<TenantDetail['barberia']['estado'], string> = {
  activo: 'Activo',
  suspendido_pago: 'Suspendido por pago',
  cancelado: 'Cancelado',
};

const WHATSAPP_LABELS: Record<string, string> = {
  conectado: 'Conectado',
  desconectado: 'Desconectado',
  pendiente: 'Pendiente',
  conectando: 'Conectando',
};

export default function TenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const toast = useToast();

  const [detail, setDetail] = useState<TenantDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmImpersonarOpen, setConfirmImpersonarOpen] = useState(false);
  const [impersonando, setImpersonando] = useState(false);

  const loadDetail = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchApi<TenantDetail>(`/super-admin/tenants/${id}`);
      setDetail(res);
    } catch (err) {
      console.error('Error cargando detalle de tenant:', err);
      setError(mensajeDeError(err) || 'Error cargando detalle del negocio.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void (async () => {
      await loadDetail();
    })();
  }, [loadDetail]);

  const handleConfirmarImpersonar = async () => {
    if (!detail) return;
    setImpersonando(true);
    try {
      const res = await fetchApi<{
        tenantSlug: string;
        usuario: { id: string; nombreCompleto: string; rol: 'admin' | 'empleado' | 'recepcion' };
        superAdminEmail: string;
      }>(`/super-admin/tenants/${id}/impersonar`, { method: 'POST' });

      useAdminStore
        .getState()
        .login(res.usuario, res.tenantSlug, { active: true, superAdminEmail: res.superAdminEmail });
      setConfirmImpersonarOpen(false);
      router.push(`/${res.tenantSlug}/admin/agenda`);
    } catch (err) {
      toast.error('Error al iniciar la impersonación', mensajeDeError(err));
      setImpersonando(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <Skeleton className="size-10 rounded-lg" />
            <div className="space-y-2">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-3.5 w-32" />
            </div>
          </div>
          <Skeleton className="h-10 w-40" />
        </div>
        <Skeleton className="h-24 w-full" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-4">
        <Card className="max-w-md w-full">
          <CardContent className="pt-6 space-y-4 text-center">
            <Alert variant="destructive" title="Error de inspección" icon={<AlertTriangle />}>
              {error || 'No se encontró información para este negocio.'}
            </Alert>
            <Button
              type="button"
              variant="outline"
              onClick={() => router.push('/super-admin/tenants')}
              className="w-full"
            >
              <ArrowLeft aria-hidden="true" />
              <span>Volver al directorio de negocios</span>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { barberia, staff, whatsappConfig, metricas, auditLogs } = detail;

  return (
    <div className="pb-16">
      {/* Header */}
      <header className="border-b border-border bg-card/95 backdrop-blur-md sticky top-14 md:top-0 z-30 px-4 sm:px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => router.push('/super-admin/tenants')}
              aria-label="Volver al directorio de negocios"
              title="Volver"
            >
              <ArrowLeft aria-hidden="true" />
            </Button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-foreground tracking-tight flex flex-wrap items-center gap-2">
                <span className="truncate">{barberia.nombreComercial}</span>
                <span className="text-xs font-mono text-muted-foreground font-normal">
                  ({barberia.slug})
                </span>
              </h1>
              <p className="text-xs text-muted-foreground truncate font-mono">ID: {barberia.id}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              onClick={() => setConfirmImpersonarOpen(true)}
              disabled={impersonando}
              loading={impersonando}
              title="Abrir una sesión de administrador real de este negocio"
            >
              <ShieldCheck aria-hidden="true" />
              <span>{impersonando ? 'Iniciando sesión...' : 'Entrar como negocio'}</span>
            </Button>

            <RecuperarAccesoDueno
              tenantId={barberia.id}
              nombreComercial={barberia.nombreComercial}
            />

            <a
              href={`/${barberia.slug}/admin`}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <span>Inspección rápida</span>
              <ExternalLink aria-hidden="true" />
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 sm:space-y-8">
        {/* RESUMEN Y BADGES DE ESTADO */}
        <Card>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 py-5">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground block">
                Estado suscripción
              </span>
              <Badge
                variant={
                  barberia.estado === 'activo'
                    ? 'success'
                    : barberia.estado === 'suspendido_pago'
                      ? 'warning'
                      : 'destructive'
                }
                dot
              >
                {ESTADO_LABELS[barberia.estado] ?? barberia.estado}
              </Badge>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground block">Plan actual</span>
              <Badge variant="primary" className="uppercase">
                {barberia.planId || barberia.planSuscripcion}
              </Badge>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground block">
                Kill-Switch plataforma
              </span>
              <Badge variant={barberia.bloqueadoPorPlataforma ? 'destructive' : 'neutral'} dot>
                {barberia.bloqueadoPorPlataforma ? 'Activado (bloqueado)' : 'Desactivado (normal)'}
              </Badge>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground block">
                Conexión WhatsApp
              </span>
              <Badge
                variant={whatsappConfig.estado === 'conectado' ? 'success' : 'warning'}
                dot
              >
                {WHATSAPP_LABELS[whatsappConfig.estado] ?? whatsappConfig.estado}
              </Badge>
            </div>
          </CardContent>
        </Card>

        {/* METRICAS DEL TENANT */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            variant="card"
            label="Facturación histórica"
            icon={<DollarSign />}
            value={`$${metricas.totalFacturado.toFixed(2)}`}
          />
          <StatCard
            variant="card"
            label="Citas completadas"
            icon={<CheckCircle2 />}
            value={<span className="text-success">{metricas.citasCompletadas}</span>}
          />
          <StatCard
            variant="card"
            label="Citas canceladas"
            icon={<XCircle />}
            value={<span className="text-destructive">{metricas.citasCanceladas}</span>}
          />
          <StatCard
            variant="card"
            label="Integrantes del staff"
            icon={<Users />}
            value={staff.length}
          />
        </div>

        {/* TABLA DE STAFF Y EQUIPO */}
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Users className="size-4 text-primary" aria-hidden="true" />
              <span>Integrantes del equipo</span>
            </h2>
            <span className="text-xs font-medium text-muted-foreground tabular">
              {staff.length} registrados
            </span>
          </div>

          {staff.length === 0 ? (
            <EmptyState
              icon={<Users />}
              title="Sin integrantes registrados"
              description="Este negocio aún no tiene personal dado de alta."
            />
          ) : (
            <Table mobileCards>
              <TableHeader>
                <TableRow>
                  <TableHead>Nombre completo</TableHead>
                  <TableHead>Correo</TableHead>
                  <TableHead>Rol</TableHead>
                  <TableHead className="text-right">Estado cuenta</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell label="Nombre" className="font-semibold">
                      {u.nombreCompleto}
                    </TableCell>
                    <TableCell label="Correo" className="text-muted-foreground">
                      {u.email || 'Sin correo'}
                    </TableCell>
                    <TableCell label="Rol">
                      <Badge variant="neutral" className="uppercase">
                        {u.rol}
                      </Badge>
                    </TableCell>
                    <TableCell label="Estado" className="md:text-right">
                      <Badge variant={u.activo ? 'success' : 'warning'} dot>
                        {u.activo ? 'Activo' : 'Pendiente activación'}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>

        {/* AUDIT LOGS DE PLATAFORMA SOBRE ESTE TENANT */}
        <Card>
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="flex items-center gap-2">
              <History className="size-4 text-muted-foreground" aria-hidden="true" />
              <span>Historial de auditoría de plataforma</span>
            </CardTitle>
            <span className="text-xs font-medium text-muted-foreground tabular">
              {auditLogs.length} registros
            </span>
          </CardHeader>

          <CardContent className="space-y-3">
            {auditLogs.length === 0 ? (
              <EmptyState
                icon={<History />}
                title="Sin eventos de auditoría"
                description="No hay eventos registrados en la auditoría de plataforma para este negocio."
              />
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="bg-surface border border-border rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="neutral" className="font-mono uppercase">
                        {log.accion}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        Tabla: <span className="font-mono text-foreground">{log.tablaAfectada}</span>
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground break-all">
                      {log.payloadDespues
                        ? `Valores aplicados: ${JSON.stringify(log.payloadDespues)}`
                        : 'Sin detalles adicionales'}
                    </p>
                  </div>
                  <div className="text-xs text-muted-foreground font-mono shrink-0 tabular">
                    {new Date(log.createdAt).toLocaleString('es-PA')}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </main>

      <ConfirmDialog
        open={confirmImpersonarOpen}
        onOpenChange={setConfirmImpersonarOpen}
        title={`¿Entrar como administrador de ${barberia.nombreComercial}?`}
        description="Se abrirá una sesión real de administrador de este negocio, con un aviso permanente visible mientras esté activa. Esta acción queda registrada en la auditoría."
        confirmLabel="Entrar como negocio"
        loading={impersonando}
        onConfirm={handleConfirmarImpersonar}
      />
    </div>
  );
}
