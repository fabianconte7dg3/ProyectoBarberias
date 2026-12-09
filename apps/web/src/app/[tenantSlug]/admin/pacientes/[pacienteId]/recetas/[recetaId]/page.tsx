'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, MessageCircle, Printer } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { formatFechaCorta, formatNumeroExpediente } from '@/lib/carnet-salud';
import { construirTextoReceta, type RecetaDetalle } from '@/lib/clinica';
import { construirUrlWhatsApp } from '@/lib/telefono';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

/** Receta para imprimir, guardar en PDF o compartir. */
export default function RecetaPage() {
  const { tenantSlug, pacienteId, recetaId } = useParams<{
    tenantSlug: string;
    pacienteId: string;
    recetaId: string;
  }>();
  const { isAuthorized } = useAdminAuth({ tenantSlug });
  const [receta, setReceta] = useState<RecetaDetalle | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isAuthorized) return;
    fetchApi<RecetaDetalle>(`/recetas/${recetaId}`)
      .then(setReceta)
      .catch((err) => setError(mensajeDeError(err, 'No se pudo cargar la receta.')));
  }, [isAuthorized, recetaId]);

  const expediente = receta && formatNumeroExpediente(receta.mascota.numeroExpediente);
  const waUrl = receta
    ? construirUrlWhatsApp(receta.dueno.telefono, construirTextoReceta(receta))
    : null;

  return (
    <main className="flex-1 min-w-0 w-full max-w-2xl mx-auto p-4 sm:p-6 print:p-0 space-y-4">
      <div className="print:hidden space-y-3">
        <Link
          href={`/${tenantSlug}/admin/pacientes/${pacienteId}`}
          className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Volver a la ficha</span>
        </Link>
        {receta && !receta.anuladaAt && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Button type="button" size="lg" onClick={() => window.print()}>
              <Printer aria-hidden="true" />
              <span>Imprimir o guardar PDF</span>
            </Button>
            {waUrl ? (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ size: 'lg', variant: 'outline' })}
              >
                <MessageCircle className="text-success" aria-hidden="true" />
                <span>Compartir por WhatsApp</span>
              </a>
            ) : (
              <Button type="button" size="lg" variant="outline" disabled>
                Teléfono no válido
              </Button>
            )}
          </div>
        )}
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {!receta && !error && <Skeleton className="h-96 w-full rounded-xl" />}

      {receta && (
        <article className="rounded-xl border border-border bg-white text-neutral-900 p-5 sm:p-8 print:border-0 print:p-0 space-y-5 break-words">
          {receta.anuladaAt && (
            <p className="border-2 border-red-700 text-red-700 text-center font-bold py-2">
              RECETA ANULADA
            </p>
          )}

          <header className="border-b border-neutral-300 pb-3">
            <h1 className="text-xl font-bold">{receta.negocio.nombre}</h1>
            {receta.negocio.direccion && (
              <p className="text-xs text-neutral-600">{receta.negocio.direccion}</p>
            )}
            <p className="text-xs text-neutral-600">
              {[
                receta.negocio.telefono && `Tel. ${receta.negocio.telefono}`,
                receta.negocio.ruc && `RUC ${receta.negocio.ruc}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </header>

          <dl className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {(
              [
                ['Fecha', formatFechaCorta(receta.fecha)],
                ['Mascota', receta.mascota.nombre],
                ['Especie', receta.mascota.especie],
                ['Expediente', expediente],
                ['Dueño', receta.dueno.nombre],
                ['Teléfono', receta.dueno.telefono],
              ] as const
            ).map(([etiqueta, valor]) => (
              <div key={etiqueta}>
                <dt className="text-xs text-neutral-600">{etiqueta}</dt>
                <dd className="font-medium">{valor || '—'}</dd>
              </div>
            ))}
          </dl>

          <section aria-label="Medicamentos" className="space-y-3">
            <h2 className="text-sm font-bold uppercase">Receta</h2>
            <ol className="list-decimal pl-5 space-y-3 text-sm">
              {receta.medicamentos.map((m, i) => (
                <li key={i} className="break-inside-avoid">
                  <p className="font-semibold">{m.nombre}</p>
                  <p>
                    Dosis: {m.dosis} · Frecuencia: {m.frecuencia} · Duración: {m.duracion}
                  </p>
                  {m.indicaciones && <p className="text-neutral-600">{m.indicaciones}</p>}
                </li>
              ))}
            </ol>
          </section>

          {receta.indicaciones && (
            <section className="text-sm">
              <h2 className="font-bold">Indicaciones</h2>
              <p className="whitespace-pre-wrap">{receta.indicaciones}</p>
            </section>
          )}

          <footer className="break-inside-avoid pt-16">
            <div className="mx-auto w-64 max-w-full border-t border-neutral-900 pt-1 text-center text-sm">
              <p className="font-semibold">{receta.profesional.nombre}</p>
              {receta.profesional.registroProfesional && (
                <p>Idoneidad: {receta.profesional.registroProfesional}</p>
              )}
              <p className="text-xs text-neutral-600">Firma</p>
            </div>
          </footer>
        </article>
      )}
    </main>
  );
}
