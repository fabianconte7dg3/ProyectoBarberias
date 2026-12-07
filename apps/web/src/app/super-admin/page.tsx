'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { TrendingUp, Store, AlertOctagon, RefreshCw, DollarSign } from 'lucide-react';
import AlertasSeguridadPanel from '@/components/super-admin/AlertasSeguridadPanel';
import NegociosEnRiesgoCard from '@/components/super-admin/NegociosEnRiesgoCard';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

interface PlatformStats {
  totalBarberias: number;
  barberiasActivas: number;
  barberiasSuspendidas: number;
  mrrEstimado: number;
  mrrEtiqueta: string;
  totalCitasMes: number;
  totalFacturadoMes: number;
}

export default function SuperAdminDashboard() {
  const router = useRouter();

  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadStats = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchApi<PlatformStats>('/super-admin/stats');
      setStats(data);
    } catch (err) {
      console.error('Error cargando métricas de la plataforma:', err);
      const msg = mensajeDeError(err);
      if (msg?.includes('401') || msg?.includes('403') || msg?.includes('Token')) {
        router.push('/super-admin/login');
        return;
      }
      setError(msg || 'No se pudieron cargar las métricas de la plataforma.');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void (async () => {
      await loadStats();
    })();
  }, [loadStats]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 sm:space-y-8">
      <PageHeader
        eyebrow="Consola de plataforma"
        title="Resumen General"
        description="Métricas de la plataforma y actividad de los negocios."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadStats}
            disabled={loading}
            aria-label="Recargar datos"
          >
            <RefreshCw className={cn('size-4', loading && 'animate-spin')} aria-hidden="true" />
            <span>Actualizar</span>
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive" title="Error al cargar métricas">
          {error}
        </Alert>
      )}

      {/* KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          variant="card"
          label="MRR Estimado"
          icon={<DollarSign />}
          value={
            loading ? (
              <Skeleton className="h-8 w-28" />
            ) : stats ? (
              `$${(stats.mrrEstimado ?? 0).toFixed(2)}`
            ) : (
              '—'
            )
          }
          trend={
            loading || !stats
              ? undefined
              : {
                  text: stats.mrrEtiqueta || 'Basado en planes activos',
                  tone: 'success',
                }
          }
          hint={loading ? <Skeleton className="h-3.5 w-40 mt-1" /> : undefined}
        />

        <StatCard
          variant="card"
          label="Negocios Activos"
          icon={<Store />}
          value={
            loading ? (
              <Skeleton className="h-8 w-16" />
            ) : stats ? (
              stats.barberiasActivas ?? 0
            ) : (
              '—'
            )
          }
          hint={
            loading ? (
              <Skeleton className="h-3.5 w-28 mt-1" />
            ) : stats ? (
              `de ${stats.totalBarberias ?? 0} registrados`
            ) : undefined
          }
        />

        <StatCard
          variant="card"
          label="Suspendidas / Pausa"
          icon={<AlertOctagon />}
          value={
            loading ? (
              <Skeleton className="h-8 w-16" />
            ) : stats ? (
              stats.barberiasSuspendidas ?? 0
            ) : (
              '—'
            )
          }
          trend={
            loading || !stats
              ? undefined
              : {
                  text: 'Por falta de pago o Kill-Switch',
                  tone: (stats.barberiasSuspendidas ?? 0) > 0 ? 'warning' : 'neutral',
                }
          }
          hint={loading ? <Skeleton className="h-3.5 w-40 mt-1" /> : undefined}
        />

        <StatCard
          variant="card"
          label="Volumen Mes"
          icon={<TrendingUp />}
          value={
            loading ? (
              <Skeleton className="h-8 w-28" />
            ) : stats ? (
              `$${(stats.totalFacturadoMes ?? 0).toFixed(2)}`
            ) : (
              '—'
            )
          }
          hint={
            loading ? (
              <Skeleton className="h-3.5 w-36 mt-1" />
            ) : stats ? (
              `${stats.totalCitasMes ?? 0} citas procesadas este mes`
            ) : undefined
          }
        />
      </div>

      {/* OBSERVABILIDAD Y RIESGO DE NEGOCIO */}
      <AlertasSeguridadPanel />
      <NegociosEnRiesgoCard />
    </div>
  );
}
