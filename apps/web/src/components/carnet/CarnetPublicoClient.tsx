'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BellRing,
  Bug,
  CalendarPlus,
  PawPrint,
  Phone,
  Printer,
  RefreshCw,
  Scale,
  Syringe,
} from 'lucide-react';
import { API_URL, ApiError, fetchPublic } from '@/lib/api';
import { PacienteAvatar } from '@/components/pacientes/PacienteAvatar';
import { tieneCarnetSalud } from '@/lib/industrias';
import { useTenant } from '@/lib/tenant-context';
import {
  calcularEdadMascota,
  extraerProximasDosisPublico,
  formatFechaCorta,
  formatNumeroExpediente,
  formatNumeroLimpio,
  formatPesoLbYKg,
  formatSexoLabel,
  type CarnetPublicoResponse,
} from '@/lib/carnet-salud';
import { PesoChart } from '@/components/carnet/PesoChart';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface CarnetPublicoClientProps {
  tenantSlug: string;
  token: string;
}

function getBrandInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'V';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function CarnetPublicoClient({ tenantSlug, token }: CarnetPublicoClientProps) {
  const tenant = useTenant();
  const esVeterinaria = tieneCarnetSalud(tenant.industria);
  const [retryCount, setRetryCount] = useState(0);
  const [logoErrorUrl, setLogoErrorUrl] = useState<string | null>(null);
  const requestKey = `${tenantSlug}:${token}:${retryCount}`;
  const [result, setResult] = useState<{
    key: string;
    data: CarnetPublicoResponse | null;
    errorTipo: 'none' | 'not_found' | 'rate_limit' | 'network';
  } | null>(null);

  useEffect(() => {
    let activo = true;

    fetchPublic<CarnetPublicoResponse>(
      `/carnet/publico/${encodeURIComponent(tenantSlug)}/${encodeURIComponent(token)}`,
    )
      .then((res) => {
        if (!activo) return;
        setResult({ key: requestKey, data: res, errorTipo: 'none' });
      })
      .catch((err: unknown) => {
        if (!activo) return;
        if (err instanceof ApiError && err.status === 404) {
          setResult({ key: requestKey, data: null, errorTipo: 'not_found' });
        } else if (err instanceof ApiError && err.status === 429) {
          setResult({ key: requestKey, data: null, errorTipo: 'rate_limit' });
        } else {
          setResult({ key: requestKey, data: null, errorTipo: 'network' });
        }
      });

    return () => {
      activo = false;
    };
  }, [tenantSlug, token, requestKey]);

  const loading = result?.key !== requestKey;
  const data = loading ? null : (result?.data ?? null);
  const errorTipo = loading ? 'none' : (result?.errorTipo ?? 'none');

  const proximas = useMemo(
    () => (data ? extraerProximasDosisPublico(data.registros) : []),
    [data],
  );

  const vacunas = useMemo(
    () => (data ? data.registros.filter((r) => r.tipo === 'vacuna') : []),
    [data],
  );
  const desparasitaciones = useMemo(
    () => (data ? data.registros.filter((r) => r.tipo === 'desparasitacion') : []),
    [data],
  );
  const medicionesPeso = useMemo(
    () =>
      data
        ? data.registros.filter((r) => r.pesoLb !== null && Number.isFinite(r.pesoLb))
        : [],
    [data],
  );
  const puntosGrafica = useMemo(
    () =>
      [...medicionesPeso]
        .reverse()
        .map((r) => ({ fecha: r.fecha, pesoLb: r.pesoLb as number })),
    [medicionesPeso],
  );

  const ultimoPesoLb = medicionesPeso[0]?.pesoLb ?? null;
  const reservarHref = `/${tenantSlug}/reservar`;

  if (loading) {
    return (
      <div className="min-h-screen bg-surface py-6 px-4">
        <div className="max-w-2xl mx-auto space-y-4">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-36 w-full rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  if (errorTipo === 'rate_limit' || errorTipo === 'network') {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center px-4 py-10">
        <Card className="max-w-md w-full p-6 sm:p-8 text-center space-y-5">
          <div className="mx-auto size-14 rounded-full bg-surface border border-border flex items-center justify-center text-muted-foreground">
            <RefreshCw className="size-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              No se pudo cargar el carnet
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {errorTipo === 'rate_limit'
                ? 'Se realizaron demasiadas consultas en poco tiempo. Espera unos segundos e inténtalo de nuevo.'
                : 'Ocurrió un problema de conexión al consultar el carnet. Inténtalo de nuevo.'}
            </p>
          </div>
          <Button
            type="button"
            size="lg"
            className="w-full"
            onClick={() => setRetryCount((c) => c + 1)}
          >
            <RefreshCw aria-hidden="true" />
            <span>Reintentar</span>
          </Button>
        </Card>
      </div>
    );
  }

  if (errorTipo === 'not_found' || !data) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center px-4 py-10">
        <Card className="max-w-md w-full min-w-0 p-6 sm:p-8 text-center space-y-5">
          <div className="mx-auto size-14 rounded-full bg-surface border border-border flex items-center justify-center text-muted-foreground">
            <PawPrint className="size-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Este enlace del carnet no está disponible
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {esVeterinaria
                ? 'Es posible que la veterinaria haya generado un enlace nuevo o lo haya desactivado. Pídeles el enlace actualizado en tu próxima visita.'
                : 'Este enlace ya no está disponible o fue desactivado.'}
            </p>
          </div>
          {esVeterinaria && (
            <div className="space-y-2 pt-1 min-w-0">
              <Link
                href={reservarHref}
                className={cn(
                  buttonVariants({ variant: 'default', size: 'lg' }),
                  'w-full max-w-full h-auto min-h-12 py-2.5 px-4 whitespace-normal text-center leading-snug',
                )}
              >
                <CalendarPlus aria-hidden="true" />
                <span className="min-w-0 break-words">
                  Reservar cita en {tenant.nombreComercial}
                </span>
              </Link>
              {tenant.telefonoNegocio && (
                <p className="text-xs text-muted-foreground pt-1 tabular">
                  Teléfono de la clínica: {tenant.telefonoNegocio}
                </p>
              )}
            </div>
          )}
        </Card>
      </div>
    );
  }

  const { negocio, mascota } = data;
  const expedienteLabel = formatNumeroExpediente(mascota.numeroExpediente);
  const edad = calcularEdadMascota(mascota.fechaNacimiento);
  const sexoLabel = formatSexoLabel(mascota.sexo);

  return (
    <div className="min-h-screen bg-surface print:bg-white py-4 sm:py-8 px-3 sm:px-4 print:p-0">
      <div className="max-w-2xl mx-auto space-y-4 print:space-y-3">
        {/* Cabecera del carnet */}
        <Card className="p-4 sm:p-6 print:shadow-none break-inside-avoid">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              {tenant.logoUrl && logoErrorUrl !== tenant.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={tenant.logoUrl}
                  alt={negocio.nombre}
                  onError={() => setLogoErrorUrl(tenant.logoUrl)}
                  className="size-11 rounded-xl object-cover border border-border shrink-0"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="size-11 rounded-xl bg-primary text-primary-foreground flex items-center justify-center text-sm font-semibold shrink-0"
                >
                  {getBrandInitials(negocio.nombre)}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-primary">Carnet de salud digital</p>
                <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-foreground truncate">
                  {negocio.nombre}
                </h1>
                {negocio.telefono && (
                  <p className="text-xs text-muted-foreground flex items-center gap-1 tabular">
                    <Phone className="size-3 shrink-0" aria-hidden="true" />
                    <span>{negocio.telefono}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 print:hidden shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
              >
                <Printer aria-hidden="true" />
                <span>Imprimir</span>
              </Button>
              <Link
                href={reservarHref}
                className={buttonVariants({ variant: 'default', size: 'sm' })}
              >
                <CalendarPlus aria-hidden="true" />
                <span>Reservar cita</span>
              </Link>
            </div>
          </div>
        </Card>

        {/* Datos de la mascota */}
        <Card className="break-inside-avoid print:shadow-none">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2.5">
              <PacienteAvatar
                src={
                  mascota.tieneFoto
                    ? `${API_URL}/carnet/publico/${encodeURIComponent(tenantSlug)}/${encodeURIComponent(token)}/foto`
                    : null
                }
                nombre={mascota.nombre}
                size="md"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg sm:text-xl">{mascota.nombre}</CardTitle>
                  {expedienteLabel && (
                    <Badge variant="neutral" className="tabular font-mono">
                      {expedienteLabel}
                    </Badge>
                  )}
                </div>
                {(mascota.especie || mascota.raza) && (
                  <p className="text-xs sm:text-[13px] text-muted-foreground">
                    {[mascota.especie, mascota.raza].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            </div>
            {ultimoPesoLb !== null && (
              <CardAction>
                <Badge variant="primary" className="tabular">
                  {formatPesoLbYKg(ultimoPesoLb)}
                </Badge>
              </CardAction>
            )}
          </CardHeader>

          <CardContent className="pt-4">
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Sexo</dt>
                <dd className="font-medium text-foreground">{sexoLabel || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Edad</dt>
                <dd className="font-medium text-foreground">{edad || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Color</dt>
                <dd className="font-medium text-foreground">{mascota.color || '—'}</dd>
              </div>
              {mascota.fechaNacimiento && (
                <div>
                  <dt className="text-xs text-muted-foreground">Nacimiento</dt>
                  <dd className="font-medium text-foreground tabular">
                    {formatFechaCorta(mascota.fechaNacimiento)}
                  </dd>
                </div>
              )}
              {mascota.microchip && (
                <div className="col-span-2">
                  <dt className="text-xs text-muted-foreground">Microchip</dt>
                  <dd className="font-medium text-foreground tabular">{mascota.microchip}</dd>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>

        {/* Próximas dosis destacadas */}
        {proximas.length > 0 && (
          <Card className="border-primary-border break-inside-avoid print:shadow-none">
            <CardHeader className="border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <BellRing className="size-4 text-primary shrink-0" aria-hidden="true" />
                <CardTitle>Próximas dosis</CardTitle>
              </div>
              <CardAction>
                <Badge variant="primary" className="tabular">
                  {proximas.length}
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="pt-4 space-y-2.5">
              {proximas.map((p, idx) => (
                <div
                  key={`${p.tipo}-${p.nombre}-${idx}`}
                  className={cn(
                    'rounded-xl border p-3 flex items-center justify-between gap-3',
                    p.vencida
                      ? 'border-destructive-border bg-destructive-soft/40'
                      : 'border-warning-border bg-warning-soft/40',
                  )}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {p.nombre || (p.tipo === 'vacuna' ? 'Vacuna' : 'Desparasitación')}
                    </p>
                    <p className="text-xs text-muted-foreground tabular">
                      {p.vencida ? 'Tocaba el ' : 'Toca el '}
                      <strong className="text-foreground">
                        {formatFechaCorta(p.proximaDosis)}
                      </strong>
                    </p>
                  </div>
                  <Badge variant={p.vencida ? 'destructive' : 'warning'} dot className="shrink-0">
                    {p.vencida ? 'Vencida' : 'Próxima'}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Vacunas */}
        <Card className="break-inside-avoid print:shadow-none">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Syringe className="size-4 text-primary shrink-0" aria-hidden="true" />
              <CardTitle>Vacunas</CardTitle>
            </div>
            <CardAction>
              <Badge variant="neutral" className="tabular">
                {vacunas.length}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-4">
            {vacunas.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin vacunas registradas.</p>
            ) : (
              <div className="divide-y divide-border">
                {vacunas.map((v, idx) => (
                  <div key={`${v.fecha}-${v.nombre}-${idx}`} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-foreground">
                        {v.nombre || 'Vacuna'}
                      </span>
                      <span className="text-xs text-muted-foreground tabular">
                        {formatFechaCorta(v.fecha)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular">
                      {v.lote && <span>Lote: {v.lote}</span>}
                      {v.proximaDosis && <span>Próxima: {formatFechaCorta(v.proximaDosis)}</span>}
                      {v.externo ? (
                        <span>Carnet previo / externo</span>
                      ) : (
                        v.profesional && <span>Atendió: {v.profesional}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Desparasitaciones */}
        <Card className="break-inside-avoid print:shadow-none">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Bug className="size-4 text-primary shrink-0" aria-hidden="true" />
              <CardTitle>Desparasitaciones</CardTitle>
            </div>
            <CardAction>
              <Badge variant="neutral" className="tabular">
                {desparasitaciones.length}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-4">
            {desparasitaciones.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin desparasitaciones registradas.</p>
            ) : (
              <div className="divide-y divide-border">
                {desparasitaciones.map((d, idx) => (
                  <div key={`${d.fecha}-${d.nombre}-${idx}`} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-foreground">
                        {d.nombre || 'Desparasitación'}
                      </span>
                      <span className="text-xs text-muted-foreground tabular">
                        {formatFechaCorta(d.fecha)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular">
                      {d.lote && <span>Lote: {d.lote}</span>}
                      {d.proximaDosis && <span>Próxima: {formatFechaCorta(d.proximaDosis)}</span>}
                      {d.externo ? (
                        <span>Carnet previo / externo</span>
                      ) : (
                        d.profesional && <span>Atendió: {d.profesional}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Pesos */}
        <Card className="break-inside-avoid print:shadow-none">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Scale className="size-4 text-primary shrink-0" aria-hidden="true" />
              <CardTitle>Historial de peso</CardTitle>
            </div>
            <CardAction>
              <Badge variant="neutral" className="tabular">
                {medicionesPeso.length}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-4 space-y-4">
            {puntosGrafica.length >= 2 && (
              <div className="rounded-xl border border-border bg-surface p-3">
                <PesoChart puntos={puntosGrafica} />
              </div>
            )}

            {medicionesPeso.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin mediciones de peso registradas.</p>
            ) : (
              <div className="divide-y divide-border">
                {medicionesPeso.map((m, idx) => (
                  <div
                    key={`${m.fecha}-${m.pesoLb}-${idx}`}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <span className="text-sm font-semibold text-foreground tabular">
                      {formatPesoLbYKg(m.pesoLb as number)}
                    </span>
                    <div className="text-xs text-muted-foreground tabular text-right">
                      <span>{formatFechaCorta(m.fecha)}</span>
                      {m.temperaturaC !== null && (
                        <span> · {formatNumeroLimpio(m.temperaturaC, 1)} °C</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Botón inferior móvil para reservar */}
        <div className="pt-1 pb-4 print:hidden">
          <Link
            href={reservarHref}
            className={cn(
              buttonVariants({ variant: 'default', size: 'lg' }),
              'w-full max-w-full h-auto min-h-12 py-2.5 px-4 whitespace-normal text-center leading-snug',
            )}
          >
            <CalendarPlus aria-hidden="true" />
            <span className="min-w-0 break-words">Reservar cita en {negocio.nombre}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
