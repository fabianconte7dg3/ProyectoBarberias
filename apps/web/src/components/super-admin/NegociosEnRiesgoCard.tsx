'use client';

import React, { useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { AlertTriangle, WifiOff, CalendarOff, ArrowUpRight, ArrowDownRight, PieChart, CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';

export interface BusinessMetrics {
  nuevasMes: number;
  nuevasSemana: number;
  canceladasMes: number;
  barberiasBasico: number;
  barberiasPremium: number;
  barberiasEnRiesgo: Array<{
    id: string;
    nombreComercial: string;
    slug: string;
    estadoBarberia: string;
    whatsappConectado: boolean;
    ultimaCitaFecha: string | null;
    motivos: string[];
  }>;
}

export default function NegociosEnRiesgoCard() {
  const [metrics, setMetrics] = useState<BusinessMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadMetrics() {
      try {
        const data = await fetchApi<BusinessMetrics>('/super-admin/business-metrics');
        setMetrics(data);
      } catch (err) {
        console.error('Error cargando métricas de negocio:', err);
      } finally {
        setLoading(false);
      }
    }
    loadMetrics();
  }, []);

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Skeleton className="h-64 w-full lg:col-span-1" />
        <Skeleton className="h-64 w-full lg:col-span-2" />
      </div>
    );
  }

  if (!metrics) return null;

  const totalPlanes = metrics.barberiasBasico + metrics.barberiasPremium;
  const pctBasico = totalPlanes > 0 ? (metrics.barberiasBasico / totalPlanes) * 100 : 50;
  const pctPremium = totalPlanes > 0 ? (metrics.barberiasPremium / totalPlanes) * 100 : 50;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* 1. Card de Tendencia y Distribución de Planes */}
      <Card className="lg:col-span-1">
        <CardHeader className="border-b border-border pb-4">
          <CardTitle className="flex items-center gap-2">
            <PieChart className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Tendencia y planes</span>
          </CardTitle>
        </CardHeader>

        <CardContent className="space-y-3">
          <div className="flex items-center justify-between gap-3 p-3.5 bg-surface rounded-lg border border-border">
            <span className="text-xs font-medium text-muted-foreground">Nuevas este mes / sem.</span>
            <span className="text-sm font-semibold text-success flex items-center gap-1 tabular">
              <ArrowUpRight className="size-4" aria-hidden="true" />
              +{metrics.nuevasMes} ({metrics.nuevasSemana} sem.)
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 p-3.5 bg-surface rounded-lg border border-border">
            <span className="text-xs font-medium text-muted-foreground">Cancelaciones (Churn mes)</span>
            <span className="text-sm font-semibold text-destructive flex items-center gap-1 tabular">
              <ArrowDownRight className="size-4" aria-hidden="true" />
              {metrics.canceladasMes}
            </span>
          </div>

          <div className="p-3.5 bg-surface rounded-lg border border-border space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-muted-foreground">Distribución de planes</span>
              <span className="text-foreground font-semibold tabular">
                {metrics.barberiasBasico} Básico · {metrics.barberiasPremium} Premium
              </span>
            </div>
            <div className="w-full bg-border h-2 rounded-full overflow-hidden flex">
              <div
                className="bg-zinc-400 dark:bg-zinc-500 h-full transition-all"
                style={{ width: `${pctBasico}%` }}
                title="Plan Básico"
              />
              <div
                className="bg-primary h-full transition-all"
                style={{ width: `${pctPremium}%` }}
                title="Plan Premium"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Card de Negocios en Riesgo */}
      <Card className="lg:col-span-2">
        <CardHeader className="flex-col sm:flex-row sm:items-center border-b border-border pb-4">
          <div className="space-y-0.5">
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-warning" aria-hidden="true" />
              <span>Negocios en riesgo de churn ({metrics.barberiasEnRiesgo.length})</span>
            </CardTitle>
            <CardDescription>
              Inactividad mayor a 7 días o WhatsApp desconectado.
            </CardDescription>
          </div>
          <CardAction>
            <Badge variant={metrics.barberiasEnRiesgo.length > 0 ? 'warning' : 'success'} dot>
              {metrics.barberiasEnRiesgo.length > 0
                ? `${metrics.barberiasEnRiesgo.length} en seguimiento`
                : 'Sin riesgo'}
            </Badge>
          </CardAction>
        </CardHeader>

        <CardContent>
          {metrics.barberiasEnRiesgo.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="text-success" />}
              title="No hay negocios en riesgo inmediato"
              description="Todas las cuentas están activas y operando con normalidad."
            />
          ) : (
            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {metrics.barberiasEnRiesgo.map((b) => (
                <div
                  key={b.id}
                  className="p-3.5 bg-warning-soft border border-warning-border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground text-sm">{b.nombreComercial}</span>
                      <span className="text-xs font-mono text-muted-foreground">({b.slug})</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {b.motivos.map((m, idx) => (
                        <Badge
                          key={idx}
                          variant={m.includes('WhatsApp') ? 'destructive' : 'warning'}
                        >
                          {m.includes('WhatsApp') ? (
                            <WifiOff className="size-3" aria-hidden="true" />
                          ) : (
                            <CalendarOff className="size-3" aria-hidden="true" />
                          )}
                          <span>{m}</span>
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <Link
                    href={`/super-admin/tenants/${b.id}`}
                    className={buttonVariants({ variant: 'outline', size: 'sm', className: 'shrink-0 self-start sm:self-center' })}
                  >
                    Ver detalle
                  </Link>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
