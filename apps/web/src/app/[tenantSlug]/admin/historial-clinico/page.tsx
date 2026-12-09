'use client';

import React, { useEffect, useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { useTenant } from '@/lib/tenant-context';
import { tieneCarnetSalud } from '@/lib/industrias';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { RefreshCw, Stethoscope, ClipboardList } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardAction, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';

interface NotaClinicaPropia {
  id: string;
  diagnostico: string | null;
  tratamiento: string | null;
  proximaRevisionEn: string | null;
  createdAt: string;
  motivo?: string | null;
  paciente: { nombre: string; cliente: { nombreCompleto: string | null } | null } | null;
  cita: { inicioEstimado: string; notas: string | null } | null;
}

export default function HistorialClinicoPage() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const { terminologiaCliente, industria } = useTenant();

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({ tenantSlug });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  const [notas, setNotas] = useState<NotaClinicaPropia[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!canRender) return;
    loadNotas();
  }, [canRender]);

  async function loadNotas() {
    setLoading(true);
    setError('');
    try {
      const res = await fetchApi<NotaClinicaPropia[]>('/notas-clinicas/mias');
      setNotas(res || []);
      setSelectedId((prev) => prev ?? (res && res.length > 0 ? res[0].id : null));
    } catch (err) {
      setError(mensajeDeError(err) || 'Error al cargar tu historial clínico.');
    } finally {
      setLoading(false);
    }
  }

  const selected = notas.find((n) => n.id === selectedId) || null;

  if (!canRender) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 text-sm font-medium text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  const initialSkeleton = loading && notas.length === 0 && !error;

  return (
    <div className="min-h-screen min-w-0 bg-background text-foreground flex flex-col font-sans">
      <AdminPageHeader
        title="Historial Clínico"
        description={
          tieneCarnetSalud(industria)
            ? 'Las notas clínicas que tú escribiste. En la ficha de cada mascota las ven los veterinarios y la dirección.'
            : 'Tus propias notas clínicas — el diagnóstico y tratamiento son visibles solo para ti.'
        }
      >
        <Button type="button" variant="outline" size="sm" onClick={loadNotas} disabled={loading}>
          <RefreshCw className={loading ? 'animate-spin' : ''} />
          <span>Actualizar</span>
        </Button>
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {error && (
          <Alert variant="destructive" title="No se pudo cargar tu historial">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{error}</span>
              <Button type="button" variant="outline" size="sm" onClick={loadNotas}>
                Reintentar
              </Button>
            </div>
          </Alert>
        )}

        {initialSkeleton ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Skeleton className="h-80 w-full rounded-xl" />
            <Skeleton className="lg:col-span-2 h-80 w-full rounded-xl" />
          </div>
        ) : !loading && notas.length === 0 && !error ? (
          <EmptyState
            icon={<Stethoscope />}
            title="Aún no has registrado notas clínicas"
            description="Se crean desde la cita, la ficha o al cobrar. Las que escribas quedarán aquí."
          />
        ) : (
          notas.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Timeline de mis notas */}
              <Card className="lg:col-span-1 flex flex-col max-h-[70vh] overflow-hidden">
                <CardHeader className="border-b border-border pb-3 shrink-0">
                  <CardTitle className="text-sm">Tus notas ({notas.length})</CardTitle>
                </CardHeader>
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {notas.map((n) => {
                    const active = n.id === selectedId;
                    const fecha = n.cita?.inicioEstimado || n.createdAt;
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => setSelectedId(n.id)}
                        className={`w-full min-h-11 text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'bg-primary-soft border-primary-border'
                            : 'bg-surface border-border hover:bg-surface-hover'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-foreground truncate">
                            {n.paciente?.nombre || 'Paciente'}
                          </span>
                          <span className="text-[11px] text-muted-foreground whitespace-nowrap shrink-0 tabular">
                            {new Date(fecha).toLocaleDateString('es-PA', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        </div>
                        {n.paciente?.cliente?.nombreCompleto && (
                          <span className="text-xs text-muted-foreground block truncate mt-0.5">
                            {terminologiaCliente}: {n.paciente.cliente.nombreCompleto}
                          </span>
                        )}
                        {n.diagnostico && (
                          <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{n.diagnostico}</p>
                        )}
                      </button>
                    );
                  })}
                </div>
              </Card>

              {/* Detalle de la nota seleccionada */}
              <Card className="lg:col-span-2">
                {selected ? (
                  <>
                    <CardHeader className="border-b border-border pb-3">
                      <div className="min-w-0">
                        <CardTitle className="flex items-center gap-2">
                          <ClipboardList className="size-4 text-primary shrink-0" />
                          <span className="truncate">{selected.paciente?.nombre || 'Paciente'}</span>
                        </CardTitle>
                        <CardDescription className="mt-1">
                          {selected.paciente?.cliente?.nombreCompleto &&
                            `${terminologiaCliente}: ${selected.paciente.cliente.nombreCompleto} · `}
                          {new Date(selected.cita?.inicioEstimado || selected.createdAt).toLocaleDateString('es-PA', {
                            day: '2-digit',
                            month: 'long',
                            year: 'numeric',
                          })}
                        </CardDescription>
                      </div>
                      {selected.proximaRevisionEn && (
                        <CardAction>
                          <Badge variant="primary" className="tabular">
                            Próx. revisión:{' '}
                            {new Date(selected.proximaRevisionEn).toLocaleDateString('es-PA', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </Badge>
                        </CardAction>
                      )}
                    </CardHeader>

                    <CardContent className="space-y-5 pt-5">
                      {(selected.motivo || selected.cita?.notas) && (
                        <div>
                          <h4 className="text-xs font-medium text-muted-foreground mb-1">Motivo de la visita</h4>
                          <p className="text-sm text-foreground">
                            {selected.motivo || selected.cita?.notas}
                          </p>
                        </div>
                      )}

                      {selected.diagnostico && (
                        <div>
                          <h4 className="text-xs font-medium text-muted-foreground mb-1">Diagnóstico</h4>
                          <p className="text-sm text-foreground whitespace-pre-wrap">{selected.diagnostico}</p>
                        </div>
                      )}

                      {selected.tratamiento && (
                        <div>
                          <h4 className="text-xs font-medium text-muted-foreground mb-1">Tratamiento</h4>
                          <p className="text-sm text-foreground whitespace-pre-wrap">{selected.tratamiento}</p>
                        </div>
                      )}

                      {!selected.diagnostico && !selected.tratamiento && (
                        <p className="text-xs text-muted-foreground">
                          Esta nota no tiene diagnóstico ni tratamiento registrado — solo la fecha de próxima revisión.
                        </p>
                      )}
                    </CardContent>
                  </>
                ) : (
                  <CardContent className="py-10">
                    <EmptyState
                      icon={<ClipboardList />}
                      title="Selecciona una nota del historial"
                      description="Elige un registro de la lista para ver su diagnóstico y tratamiento."
                      className="border-0 bg-transparent"
                    />
                  </CardContent>
                )}
              </Card>
            </div>
          )
        )}
      </main>
    </div>
  );
}
