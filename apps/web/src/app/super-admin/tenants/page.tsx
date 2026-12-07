'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { fetchApi } from '@/lib/api';
import { usePlanes, etiquetaPlanCorta } from '@/hooks/usePlanes';
import { Store, Search, ExternalLink, Power, Plus } from 'lucide-react';
import CrearNegocioModal from '@/components/super-admin/CrearNegocioModal';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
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
import { cn } from '@/lib/utils';

type PlanId = 'independiente' | 'basico' | 'pro' | 'premium';
type EstadoTenant = 'activo' | 'suspendido_pago' | 'cancelado';

interface TenantSummary {
  id: string;
  nombreComercial: string;
  slug: string;
  planSuscripcion: PlanId;
  estadoBarberia: EstadoTenant;
  bloqueadoPorPlataforma: boolean;
  adminEmail: string;
  adminNombre: string;
  createdAt: string;
  totalEmpleados: number;
  totalCitasMes: number;
  totalFacturadoMes: number;
}

type PendingAction =
  | { type: 'plan'; tenant: TenantSummary; nuevoPlan: PlanId }
  | { type: 'estado'; tenant: TenantSummary; nuevoEstado: EstadoTenant }
  | { type: 'killSwitch'; tenant: TenantSummary; bloqueadoActual: boolean };

const ESTADO_LABELS: Record<EstadoTenant, string> = {
  activo: 'Activo',
  suspendido_pago: 'Suspendido por Pago',
  cancelado: 'Cancelado',
};

export default function SuperAdminTenantsPage() {
  const router = useRouter();
  const toast = useToast();

  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterState, setFilterState] = useState<'todos' | EstadoTenant | 'bloqueado_plataforma'>('todos');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [modalCrearOpen, setModalCrearOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const { planes, loading: planesLoading } = usePlanes();

  const loadTenants = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const data = await fetchApi<TenantSummary[]>('/super-admin/tenants');
      setTenants(data || []);
    } catch (err) {
      console.error('Error cargando negocios:', err);
      if (
        mensajeDeError(err)?.includes('401') ||
        mensajeDeError(err)?.includes('403') ||
        mensajeDeError(err)?.includes('Token')
      ) {
        router.push('/super-admin/login');
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void (async () => {
      await loadTenants();
    })();
  }, [loadTenants]);

  const nombrePlanLegible = (planId: string) => {
    const found = planes.find((p) => p.id === planId);
    return found ? etiquetaPlanCorta(found) : planId;
  };

  const solicitarCambioEstado = (tenant: TenantSummary, nuevoEstado: EstadoTenant) => {
    if (nuevoEstado === tenant.estadoBarberia) return;
    setPendingAction({ type: 'estado', tenant, nuevoEstado });
  };

  const solicitarCambioPlan = (tenant: TenantSummary, nuevoPlan: PlanId) => {
    if (nuevoPlan === tenant.planSuscripcion) return;
    setPendingAction({ type: 'plan', tenant, nuevoPlan });
  };

  const solicitarToggleKillSwitch = (tenant: TenantSummary) => {
    setPendingAction({
      type: 'killSwitch',
      tenant,
      bloqueadoActual: tenant.bloqueadoPorPlataforma,
    });
  };

  const ejecutarAccionConfirmada = async () => {
    if (!pendingAction) return;
    const { tenant } = pendingAction;
    setActionLoading(tenant.id);

    try {
      if (pendingAction.type === 'estado') {
        await fetchApi(`/super-admin/tenants/${tenant.id}/estado`, {
          method: 'PATCH',
          body: JSON.stringify({ estado: pendingAction.nuevoEstado }),
        });
        toast.success(
          'Estado actualizado',
          `${tenant.nombreComercial} pasó a ${ESTADO_LABELS[pendingAction.nuevoEstado]}.`,
        );
      } else if (pendingAction.type === 'plan') {
        await fetchApi(`/super-admin/tenants/${tenant.id}/plan`, {
          method: 'PATCH',
          body: JSON.stringify({ plan: pendingAction.nuevoPlan }),
        });
        toast.success(
          'Plan actualizado',
          `${tenant.nombreComercial} ahora tiene ${nombrePlanLegible(pendingAction.nuevoPlan)}.`,
        );
      } else {
        await fetchApi(`/super-admin/tenants/${tenant.id}/kill-switch`, {
          method: 'POST',
          body: JSON.stringify({ bloqueado: !pendingAction.bloqueadoActual }),
        });
        toast.success(
          pendingAction.bloqueadoActual ? 'Negocio descongelado' : 'Kill-Switch activado',
          tenant.nombreComercial,
        );
      }

      setPendingAction(null);
      await loadTenants();
    } catch (err) {
      const prefix =
        pendingAction.type === 'estado'
          ? 'Error cambiando estado'
          : pendingAction.type === 'plan'
            ? 'Error cambiando plan'
            : 'Error ejecutando Kill-Switch';
      toast.error(prefix, mensajeDeError(err));
    } finally {
      setActionLoading(null);
    }
  };

  const confirmDialogConfig = (() => {
    if (!pendingAction) return null;
    const { tenant } = pendingAction;

    if (pendingAction.type === 'plan') {
      return {
        title: '¿Cambiar plan de suscripción?',
        description: `Se cambiará el plan de "${tenant.nombreComercial}" de ${nombrePlanLegible(tenant.planSuscripcion)} a ${nombrePlanLegible(pendingAction.nuevoPlan)}.`,
        confirmLabel: 'Cambiar plan',
        variant: 'default' as const,
      };
    }

    if (pendingAction.type === 'estado') {
      if (pendingAction.nuevoEstado === 'suspendido_pago') {
        return {
          title: '¿Suspender negocio por falta de pago?',
          description: `Se suspenderá la cuenta de "${tenant.nombreComercial}" y su operación quedará pausada hasta reactivarla.`,
          confirmLabel: 'Suspender negocio',
          variant: 'destructive' as const,
        };
      }
      if (pendingAction.nuevoEstado === 'cancelado') {
        return {
          title: '¿Cancelar suscripción del negocio?',
          description: `Se marcará la cuenta de "${tenant.nombreComercial}" como cancelada.`,
          confirmLabel: 'Cancelar suscripción',
          variant: 'destructive' as const,
        };
      }
      return {
        title: '¿Reactivar negocio?',
        description: `"${tenant.nombreComercial}" volverá a estado Activo.`,
        confirmLabel: 'Reactivar negocio',
        variant: 'default' as const,
      };
    }

    if (pendingAction.bloqueadoActual) {
      return {
        title: '¿Descongelar negocio?',
        description: `Se restablecerá el acceso normal a "${tenant.nombreComercial}" en la plataforma.`,
        confirmLabel: 'Descongelar',
        variant: 'default' as const,
      };
    }

    return {
      title: '¿Activar Kill-Switch preventivo?',
      description: `Esta acción congelará inmediatamente la cuenta de "${tenant.nombreComercial}" por motivos de seguridad.`,
      confirmLabel: 'Activar Kill-Switch',
      variant: 'destructive' as const,
    };
  })();

  const tenantsFiltrados = tenants.filter((t) => {
    const matchSearch =
      t.nombreComercial.toLowerCase().includes(search.toLowerCase()) ||
      t.slug.toLowerCase().includes(search.toLowerCase()) ||
      t.adminEmail.toLowerCase().includes(search.toLowerCase());

    if (!matchSearch) return false;

    if (filterState === 'activo') return t.estadoBarberia === 'activo' && !t.bloqueadoPorPlataforma;
    if (filterState === 'suspendido_pago') return t.estadoBarberia === 'suspendido_pago';
    if (filterState === 'bloqueado_plataforma') return t.bloqueadoPorPlataforma;

    return true;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <PageHeader
        eyebrow="Consola de plataforma"
        title="Negocios"
        description="Directorio de tenants y gestión de suscripciones SaaS."
        actions={
          <Button type="button" onClick={() => setModalCrearOpen(true)}>
            <Plus aria-hidden="true" />
            <span>Crear negocio</span>
          </Button>
        }
      />

      {/* FILTROS Y BÚSQUEDA */}
      <Card>
        <CardContent className="flex flex-col lg:flex-row gap-4 items-stretch lg:items-center justify-between">
          <div className="w-full lg:w-80">
            <Input
              type="text"
              leadingIcon={<Search />}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por negocio, slug o email..."
              aria-label="Buscar negocios"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={filterState === 'todos' ? 'default' : 'outline'}
              onClick={() => setFilterState('todos')}
            >
              Todos ({tenants.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filterState === 'activo' ? 'default' : 'outline'}
              onClick={() => setFilterState('activo')}
            >
              Activos
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filterState === 'suspendido_pago' ? 'default' : 'outline'}
              onClick={() => setFilterState('suspendido_pago')}
            >
              Falta de pago
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filterState === 'bloqueado_plataforma' ? 'default' : 'outline'}
              onClick={() => setFilterState('bloqueado_plataforma')}
            >
              Kill-Switch
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* DIRECTORIO DE NEGOCIOS */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Store className="size-4 text-primary" aria-hidden="true" />
            <span>Directorio de negocios y suscripciones</span>
          </h2>
          <span className="text-xs font-medium text-muted-foreground tabular">
            {tenantsFiltrados.length} resultados
          </span>
        </div>

        {loading ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-muted-foreground">Cargando negocios...</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </CardContent>
          </Card>
        ) : tenantsFiltrados.length === 0 ? (
          <EmptyState
            icon={<Store />}
            title="No se encontraron negocios"
            description="No hay negocios que coincidan con los criterios de búsqueda o filtro seleccionados."
          />
        ) : (
          <Table mobileCards>
            <TableHeader>
              <TableRow>
                <TableHead>Negocio / Slug</TableHead>
                <TableHead>Administrador</TableHead>
                <TableHead>Plan SaaS</TableHead>
                <TableHead>Estado suscripción</TableHead>
                <TableHead>Métricas mes</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tenantsFiltrados.map((t) => (
                <TableRow key={t.id}>
                  <TableCell label="Negocio">
                    <div className="space-y-0.5">
                      <Link
                        href={`/super-admin/tenants/${t.id}`}
                        className="font-semibold text-foreground hover:text-primary transition-colors inline-flex items-center gap-1.5"
                      >
                        <span>{t.nombreComercial}</span>
                        <ExternalLink className="size-3.5 text-outline" aria-hidden="true" />
                      </Link>
                      <div className="text-xs font-mono text-muted-foreground">{t.slug}</div>
                    </div>
                  </TableCell>

                  <TableCell label="Administrador">
                    <div className="space-y-0.5">
                      <div className="font-medium text-foreground">{t.adminNombre}</div>
                      <div className="text-xs text-muted-foreground break-all">{t.adminEmail}</div>
                    </div>
                  </TableCell>

                  <TableCell label="Plan SaaS">
                    <Select
                      aria-label={`Plan de ${t.nombreComercial}`}
                      value={t.planSuscripcion}
                      disabled={actionLoading === t.id || planesLoading}
                      onChange={(e) => solicitarCambioPlan(t, e.target.value as PlanId)}
                      containerClassName="min-w-[165px] max-w-full"
                      className="text-sm font-medium"
                    >
                      {/* Catálogo desde GET /super-admin/planes. Si la carga falla, se deja
                          al menos el plan actual del tenant para no mostrar un select vacío
                          ni cambiarle el plan sin querer al primer submit. */}
                      {planes.length > 0 ? (
                        planes.map((plan) => (
                          <option key={plan.id} value={plan.id}>
                            {etiquetaPlanCorta(plan)}
                          </option>
                        ))
                      ) : (
                        <option value={t.planSuscripcion}>{t.planSuscripcion}</option>
                      )}
                    </Select>
                  </TableCell>

                  <TableCell label="Estado">
                    <div className="flex flex-wrap items-center justify-end md:justify-start gap-2">
                      <Select
                        aria-label={`Estado de ${t.nombreComercial}`}
                        value={t.estadoBarberia}
                        disabled={actionLoading === t.id}
                        onChange={(e) => solicitarCambioEstado(t, e.target.value as EstadoTenant)}
                        containerClassName="w-auto min-w-[175px]"
                        className={cn(
                          'text-sm font-semibold',
                          t.estadoBarberia === 'activo'
                            ? 'border-success-border bg-success-soft text-success'
                            : t.estadoBarberia === 'suspendido_pago'
                              ? 'border-warning-border bg-warning-soft text-warning'
                              : 'border-destructive-border bg-destructive-soft text-destructive',
                        )}
                      >
                        <option value="activo">Activo</option>
                        <option value="suspendido_pago">Suspendido por Pago</option>
                        <option value="cancelado">Cancelado</option>
                      </Select>

                      {t.bloqueadoPorPlataforma && (
                        <Badge variant="destructive" dot>
                          Kill-Switch
                        </Badge>
                      )}
                    </div>
                  </TableCell>

                  <TableCell label="Métricas mes">
                    <div className="space-y-0.5 tabular">
                      <div className="font-semibold text-foreground">
                        ${t.totalFacturadoMes.toFixed(2)}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {t.totalCitasMes} citas · {t.totalEmpleados} empleados
                      </div>
                    </div>
                  </TableCell>

                  <TableCell label="Acciones" className="md:text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        size="icon-sm"
                        variant={t.bloqueadoPorPlataforma ? 'outline' : 'destructive-soft'}
                        onClick={() => solicitarToggleKillSwitch(t)}
                        disabled={actionLoading === t.id}
                        aria-label={
                          t.bloqueadoPorPlataforma
                            ? `Descongelar ${t.nombreComercial}`
                            : `Activar Kill-Switch para ${t.nombreComercial}`
                        }
                        title={
                          t.bloqueadoPorPlataforma
                            ? 'Descongelar negocio'
                            : 'Kill-Switch de emergencia'
                        }
                      >
                        <Power aria-hidden="true" />
                      </Button>

                      <a
                        href={`/${t.slug}/admin`}
                        target="_blank"
                        rel="noreferrer"
                        className={buttonVariants({ variant: 'outline', size: 'icon-sm' })}
                        aria-label={`Inspeccionar ${t.nombreComercial}`}
                        title="Inspeccionar negocio (solo lectura)"
                      >
                        <ExternalLink aria-hidden="true" />
                      </a>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <CrearNegocioModal
        isOpen={modalCrearOpen}
        onClose={() => setModalCrearOpen(false)}
        onSuccess={loadTenants}
      />

      <ConfirmDialog
        open={Boolean(confirmDialogConfig && pendingAction)}
        onOpenChange={(open) => {
          if (!open && !actionLoading) setPendingAction(null);
        }}
        title={confirmDialogConfig?.title ?? ''}
        description={confirmDialogConfig?.description}
        confirmLabel={confirmDialogConfig?.confirmLabel}
        variant={confirmDialogConfig?.variant}
        loading={Boolean(pendingAction && actionLoading === pendingAction.tenant.id)}
        onConfirm={ejecutarAccionConfirmada}
      />
    </div>
  );
}
