'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { fetchApi } from '@/lib/api';
import { ShieldCheck, AlertTriangle, ShieldAlert, CheckCircle2, RefreshCw } from 'lucide-react';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';

export interface AlertaSeguridad {
  id: string;
  tenantId?: string;
  tipo: string;
  nivel: 'info' | 'warning' | 'critical';
  mensaje: string;
  // jsonb del backend: forma libre. Solo se renderiza con JSON.stringify.
  metadatos?: unknown;
  atendida: boolean;
  createdAt: string;
}

export default function AlertasSeguridadPanel() {
  const toast = useToast();
  const [alertas, setAlertas] = useState<AlertaSeguridad[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtro, setFiltro] = useState<'todas' | 'pendientes'>('pendientes');
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const loadAlertas = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const param = filtro === 'pendientes' ? '?atendida=false' : '';
      const data = await fetchApi<AlertaSeguridad[]>(`/super-admin/security-alerts${param}`);
      setAlertas(data || []);
    } catch (err) {
      console.error('Error cargando alertas de seguridad:', err);
    } finally {
      setLoading(false);
    }
  }, [filtro]);

  useEffect(() => {
    void (async () => {
      await loadAlertas();
    })();
  }, [loadAlertas]);

  const handleMarcarAtendida = async (id: string) => {
    setActionLoading(id);
    try {
      await fetchApi(`/super-admin/security-alerts/${id}/atendida`, {
        method: 'PATCH',
      });
      toast.success('Alerta marcada como atendida');
      await loadAlertas();
    } catch (err) {
      toast.error('Error al actualizar alerta', mensajeDeError(err));
    } finally {
      setActionLoading(null);
    }
  };

  const rlsCanaryBreaches = alertas.filter((a) => a.tipo === 'canario_rls' && !a.atendida);

  return (
    <Card>
      <CardHeader className="flex-col sm:flex-row sm:items-center border-b border-border pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-warning" aria-hidden="true" />
              <span>Observabilidad y alertas de seguridad</span>
            </CardTitle>
            {rlsCanaryBreaches.length === 0 ? (
              <Badge variant="success" dot>
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                Canario RLS: Íntegro
              </Badge>
            ) : (
              <Badge variant="destructive" dot className="animate-pulse-slow">
                <AlertTriangle className="size-3.5" aria-hidden="true" />
                Fuga RLS detectada ({rlsCanaryBreaches.length})
              </Badge>
            )}
          </div>
          <CardDescription>
            Monitoreo en tiempo real de logins fallidos a SuperAdmin, rate limiting y aislamiento RLS.
          </CardDescription>
        </div>

        <CardAction className="w-full sm:w-auto justify-between sm:justify-end">
          <Tabs
            value={filtro}
            onValueChange={(value) => setFiltro(value as 'todas' | 'pendientes')}
            className="gap-0"
          >
            <TabsList variant="segmented">
              <TabsTrigger value="pendientes">Pendientes</TabsTrigger>
              <TabsTrigger value="todas">Todas</TabsTrigger>
            </TabsList>
          </Tabs>

          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={loadAlertas}
            disabled={loading}
            aria-label="Recargar alertas"
            title="Recargar alertas"
          >
            <RefreshCw className={cn('size-4', loading && 'animate-spin')} aria-hidden="true" />
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : alertas.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="text-success" />}
            title="No hay alertas de seguridad pendientes"
            description="El sistema opera con total estabilidad y aislamiento de tenants."
          />
        ) : (
          <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
            {alertas.map((alerta) => (
              <div
                key={alerta.id}
                className={cn(
                  'p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors',
                  alerta.nivel === 'critical'
                    ? 'bg-destructive-soft border-destructive-border'
                    : alerta.nivel === 'warning'
                      ? 'bg-warning-soft border-warning-border'
                      : 'bg-surface border-border',
                  alerta.atendida && 'opacity-70',
                )}
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        alerta.nivel === 'critical'
                          ? 'destructive'
                          : alerta.nivel === 'warning'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {alerta.tipo.replace(/_/g, ' ')}
                    </Badge>
                    <span className="text-xs text-muted-foreground tabular">
                      {new Date(alerta.createdAt).toLocaleString('es-PA')}
                    </span>
                    {alerta.atendida && <Badge variant="neutral">Atendida</Badge>}
                  </div>

                  <p className="text-sm font-medium text-foreground">{alerta.mensaje}</p>

                  {alerta.metadatos != null && (
                    <pre className="text-xs text-muted-foreground font-mono bg-card p-2.5 rounded-lg border border-border overflow-x-auto max-w-full">
                      {JSON.stringify(alerta.metadatos, null, 2)}
                    </pre>
                  )}
                </div>

                {!alerta.atendida && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={actionLoading === alerta.id}
                    onClick={() => handleMarcarAtendida(alerta.id)}
                    className="self-start sm:self-center shrink-0"
                  >
                    Marcar atendida
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
