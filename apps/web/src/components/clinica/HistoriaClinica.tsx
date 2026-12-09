'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Ban, ClipboardList, FileText, Pill, Printer } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';
import { useAdminStore } from '@/lib/adminStore';
import { formatFechaCorta, formatFechaHoraCorta } from '@/lib/carnet-salud';
import type { Consulta, Receta } from '@/lib/clinica';
import { cn } from '@/lib/utils';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { ConsultaDialog } from './ConsultaDialog';
import { RecetaDialog } from './RecetaDialog';

interface HistoriaClinicaProps {
  tenantSlug: string;
  pacienteId: string;
  pacienteNombre: string;
  activo: boolean;
}

/** Consultas y recetas de la mascota (veterinarios y dirección). */
export function HistoriaClinica({
  tenantSlug,
  pacienteId,
  pacienteNombre,
  activo,
}: HistoriaClinicaProps) {
  const router = useRouter();
  const esSoporte = useAdminStore((s) => Boolean(s.impersonation?.active));
  const [datos, setDatos] = useState<{ consultas: Consulta[]; recetas: Receta[] } | null>(null);
  const [error, setError] = useState('');
  const [consultaAbierta, setConsultaAbierta] = useState(false);
  const [recetaNueva, setRecetaNueva] = useState<{ notaId?: string } | null>(null);
  const [porAnular, setPorAnular] = useState<Receta | null>(null);
  const [anulando, setAnulando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [consultas, recetas] = await Promise.all([
        fetchApi<Consulta[]>(`/notas-clinicas/paciente/${pacienteId}`),
        fetchApi<Receta[]>(`/recetas/paciente/${pacienteId}`),
      ]);
      setDatos({ consultas, recetas });
      setError('');
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo cargar la historia clínica.'));
    }
  }, [pacienteId]);

  useEffect(() => {
    if (!esSoporte) void Promise.resolve().then(cargar);
  }, [esSoporte, cargar]);

  const urlReceta = (id: string) => `/${tenantSlug}/admin/pacientes/${pacienteId}/recetas/${id}`;

  const anular = async () => {
    if (!porAnular) return;
    setAnulando(true);
    try {
      await fetchApi(`/recetas/${porAnular.id}/anular`, { method: 'PATCH' });
      await cargar();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo anular la receta.'));
    } finally {
      setPorAnular(null);
      setAnulando(false);
    }
  };

  return (
    <Card>
      <CardHeader className="border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <ClipboardList className="size-4 text-primary shrink-0" aria-hidden="true" />
          <CardTitle>Historia clínica</CardTitle>
        </div>
      </CardHeader>
      <CardContent className="pt-4 space-y-4">
        {esSoporte ? (
          <p className="text-sm text-muted-foreground">
            El acceso de soporte no muestra el contenido clínico.
          </p>
        ) : (
          <>
            {activo && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Button type="button" size="lg" onClick={() => setConsultaAbierta(true)}>
                  <ClipboardList aria-hidden="true" />
                  <span>Registrar consulta</span>
                </Button>
                <Button type="button" size="lg" variant="outline" onClick={() => setRecetaNueva({})}>
                  <Pill aria-hidden="true" />
                  <span>Nueva receta</span>
                </Button>
              </div>
            )}

            {error && <Alert variant="warning">{error}</Alert>}
            {!datos && !error && <Skeleton className="h-20 w-full rounded-xl" />}

            {datos && (
              <>
                <section aria-label="Recetas" className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-foreground">Recetas</h3>
                  {datos.recetas.length === 0 && (
                    <p className="text-sm text-muted-foreground">Sin recetas.</p>
                  )}
                  {datos.recetas.map((r) => (
                    <div
                      key={r.id}
                      className={cn(
                        'rounded-xl border border-border p-3.5 space-y-2',
                        r.anuladaAt && 'bg-surface opacity-65',
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-muted-foreground tabular">
                          {formatFechaCorta(r.fecha)}
                          {r.empleadoNombre ? ` · ${r.empleadoNombre}` : ''}
                        </span>
                        {r.anuladaAt && <Badge variant="destructive">Anulada</Badge>}
                      </div>
                      <p
                        className={cn(
                          'text-sm text-foreground break-words',
                          r.anuladaAt && 'line-through',
                        )}
                      >
                        {r.medicamentos.map((m) => m.nombre).join(', ')}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Link
                          href={urlReceta(r.id)}
                          className={buttonVariants({ variant: 'outline', size: 'sm' })}
                        >
                          <Printer aria-hidden="true" />
                          <span>{r.anuladaAt ? 'Ver' : 'Imprimir o enviar'}</span>
                        </Link>
                        {!r.anuladaAt && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setPorAnular(r)}
                          >
                            <Ban aria-hidden="true" />
                            <span>Anular</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </section>

                <section aria-label="Consultas" className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-foreground">Consultas</h3>
                  {datos.consultas.length === 0 && (
                    <p className="text-sm text-muted-foreground">Sin consultas registradas.</p>
                  )}
                  {datos.consultas.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-border bg-surface p-3.5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground tabular">
                          {formatFechaHoraCorta(c.createdAt)}
                          {c.empleadoNombre ? ` · ${c.empleadoNombre}` : ''}
                        </span>
                        {c.proximaRevisionEn && (
                          <Badge variant="primary" className="tabular">
                            Próx. revisión: {formatFechaCorta(c.proximaRevisionEn)}
                          </Badge>
                        )}
                      </div>
                      {(
                        [
                          ['Motivo', c.motivo],
                          ['Diagnóstico', c.diagnostico],
                          ['Tratamiento', c.tratamiento],
                        ] as const
                      ).map(
                        ([etiqueta, texto]) =>
                          texto && (
                            <p
                              key={etiqueta}
                              className="text-sm text-foreground whitespace-pre-wrap break-words"
                            >
                              <strong>{etiqueta}:</strong> {texto}
                            </p>
                          ),
                      )}
                      {activo && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setRecetaNueva({ notaId: c.id })}
                        >
                          <FileText aria-hidden="true" />
                          <span>Recetar</span>
                        </Button>
                      )}
                    </div>
                  ))}
                </section>
              </>
            )}
          </>
        )}
      </CardContent>

      {consultaAbierta && (
        <ConsultaDialog
          pacienteId={pacienteId}
          pacienteNombre={pacienteNombre}
          onClose={() => setConsultaAbierta(false)}
          onCreated={() => void cargar()}
        />
      )}
      {recetaNueva && (
        <RecetaDialog
          pacienteId={pacienteId}
          pacienteNombre={pacienteNombre}
          notaId={recetaNueva.notaId}
          onClose={() => setRecetaNueva(null)}
          onCreated={(id) => router.push(urlReceta(id))}
        />
      )}
      <ConfirmDialog
        open={Boolean(porAnular)}
        onOpenChange={(open) => {
          if (!open) setPorAnular(null);
        }}
        title="¿Anular esta receta?"
        description="Quedará marcada como anulada en la historia; no se borra."
        variant="destructive"
        confirmLabel="Anular receta"
        loading={anulando}
        onConfirm={anular}
      />
    </Card>
  );
}
