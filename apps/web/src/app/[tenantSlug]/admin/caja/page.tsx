'use client';

import React, { useEffect, useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams, useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import {
  Lock,
  Receipt,
  RefreshCw,
  DollarSign,
  Hash,
  Scale,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { StatCard } from '@/components/ui/stat-card';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

interface BalanceState {
  fecha: string;
  efectivoEsperado: number;
  ventasEfectivo?: number;
  propinasEfectivo?: number;
  cantidadTransaccionesEfectivo: number;
}

type PasoCaja = 'conteo' | 'revision';

export default function AdminCajaPage() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.tenantSlug as string;

  const [balance, setBalance] = useState<BalanceState | null>(null);
  const [paso, setPaso] = useState<PasoCaja>('conteo');
  const [efectivoDeclarado, setEfectivoDeclarado] = useState<string>('');
  const [notasAdmin, setNotasAdmin] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({ tenantSlug, requiredRole: 'admin' });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  useEffect(() => {
    if (!canRender) return;
    fetchBalance();
  }, [canRender]);

  async function fetchBalance() {
    setLoading(true);
    setError('');
    try {
      const data = await fetchApi<BalanceState>('/caja/balance');
      setBalance(data);
    } catch (err) {
      console.error('Error al cargar balance de caja:', err);
      setError(mensajeDeError(err) || 'Error al conectar con la caja');
    } finally {
      setLoading(false);
    }
  }

  // Cálculo de diferencia en centavos
  const esperadoCentavos = Math.round((balance?.efectivoEsperado || 0) * 100);
  const declaradoCentavos = Math.round((parseFloat(efectivoDeclarado) || 0) * 100);
  const diferenciaCentavos = declaradoCentavos - esperadoCentavos;
  const diferencia = (diferenciaCentavos / 100).toFixed(2);

  let estadoCaja: 'cuadrado' | 'sobrante' | 'faltante' = 'cuadrado';
  if (diferenciaCentavos > 0) estadoCaja = 'sobrante';
  if (diferenciaCentavos < 0) estadoCaja = 'faltante';

  const handleContinuarRevision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!balance) return;

    if (efectivoDeclarado === '') {
      setError('Por favor ingrese el monto de efectivo contado en caja.');
      return;
    }

    if (parseFloat(efectivoDeclarado) < 0) {
      setError('El monto de efectivo contado no puede ser negativo.');
      return;
    }

    setError('');
    setPaso('revision');
  };

  const handleCerrarCaja = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !balance) return;

    if (efectivoDeclarado === '') {
      setError('Por favor ingrese el monto de efectivo contado en caja.');
      setPaso('conteo');
      return;
    }

    if (parseFloat(efectivoDeclarado) < 0) {
      setError('El monto de efectivo contado no puede ser negativo.');
      setPaso('conteo');
      return;
    }

    setSubmitting(true);
    setError('');
    setSuccessMsg('');

    try {
      await fetchApi('/caja/cerrar', {
        method: 'POST',
        body: JSON.stringify({
          efectivoDeclarado: parseFloat(efectivoDeclarado),
          notasAdmin: notasAdmin.trim() || undefined,
        }),
      });

      setSuccessMsg('¡Arqueo de caja guardado con éxito! Registro auditado generado.');
      setTimeout(() => {
        router.push(`/${tenantSlug}/admin/agenda`);
      }, 2000);
    } catch (err) {
      console.error('Error al cerrar caja:', err);
      setError(mensajeDeError(err) || 'Error al ejecutar cierre de caja');
      setSubmitting(false);
    }
  };

  if (!canRender) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 text-sm font-medium text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  const initialSkeleton = loading && !balance;

  return (
    <div className="min-h-screen min-w-0 bg-background text-foreground flex flex-col font-sans">
      <AdminPageHeader title="Caja" description="Auditoría financiera diaria · Exclusivo Administración">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={fetchBalance}
          disabled={loading || submitting}
        >
          <RefreshCw className={loading ? 'animate-spin' : ''} />
          <span>Actualizar</span>
        </Button>
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-4xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {error && (
          <Alert variant="destructive" title="Atención">
            {error}
          </Alert>
        )}

        {successMsg && (
          <Alert variant="success" title="Cierre completado">
            {successMsg}
          </Alert>
        )}

        {initialSkeleton ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Skeleton className="h-28 w-full rounded-xl" />
              <Skeleton className="h-28 w-full rounded-xl" />
            </div>
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        ) : !balance ? (
          <EmptyState
            icon={<Receipt />}
            title="No se pudo cargar el balance de caja"
            description="Verifica tu conexión e intenta nuevamente antes de realizar el arqueo."
            action={
              <Button type="button" variant="outline" size="sm" onClick={fetchBalance}>
                Reintentar
              </Button>
            }
          />
        ) : (
          <>
            {/* Indicador de pasos */}
            <nav
              aria-label="Pasos del arqueo de caja"
              className="flex flex-wrap gap-2.5 sm:grid sm:grid-cols-2 sm:gap-3"
            >
              <div
                className={`flex-1 min-w-[160px] flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm ${
                  paso === 'conteo'
                    ? 'border-primary-border bg-primary-soft text-foreground font-semibold'
                    : 'border-border bg-surface text-muted-foreground'
                }`}
              >
                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular ${
                    paso === 'conteo'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-success-soft text-success border border-success-border'
                  }`}
                >
                  {paso === 'revision' ? <CheckCircle2 className="size-3.5" /> : '1'}
                </span>
                <span className="leading-snug">1. Contar efectivo</span>
              </div>

              <div
                className={`flex-1 min-w-[160px] flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm ${
                  paso === 'revision'
                    ? 'border-primary-border bg-primary-soft text-foreground font-semibold'
                    : 'border-border bg-surface text-muted-foreground'
                }`}
              >
                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular ${
                    paso === 'revision'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-card text-muted-foreground border border-border'
                  }`}
                >
                  2
                </span>
                <span className="leading-snug">2. Diferencia y cierre</span>
              </div>
            </nav>

            {/* Tarjetas de resumen */}
            <div className={`grid grid-cols-1 gap-4 ${paso === 'revision' ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
              <StatCard
                variant="card"
                label="Efectivo esperado (sistema)"
                value={`$${(balance.efectivoEsperado || 0).toFixed(2)}`}
                hint={
                  <span className="tabular">
                    Ventas: ${(balance.ventasEfectivo ?? 0).toFixed(2)} · Propinas: $
                    {(balance.propinasEfectivo ?? 0).toFixed(2)}
                  </span>
                }
                icon={<DollarSign />}
              />

              <StatCard
                variant="card"
                label="Transacciones en efectivo"
                value={balance.cantidadTransaccionesEfectivo || 0}
                hint="Operaciones registradas hoy"
                icon={<Hash />}
              />

              {paso === 'revision' && (
                <StatCard
                  variant="card"
                  label="Estado de cuadre"
                  value={
                    <div className="pt-0.5">
                      {estadoCaja === 'cuadrado' && (
                        <Badge variant="success" dot>
                          CUADRADO
                        </Badge>
                      )}
                      {estadoCaja === 'faltante' && (
                        <Badge variant="destructive" dot className="tabular">
                          FALTANTE (-${Math.abs(Number(diferencia)).toFixed(2)})
                        </Badge>
                      )}
                      {estadoCaja === 'sobrante' && (
                        <Badge variant="warning" dot className="tabular">
                          SOBRANTE (+${Math.abs(Number(diferencia)).toFixed(2)})
                        </Badge>
                      )}
                    </div>
                  }
                  hint={<span className="tabular">Diferencia: ${diferencia}</span>}
                  icon={<Scale />}
                />
              )}
            </div>

            {paso === 'conteo' ? (
              <Card>
                <form onSubmit={handleContinuarRevision}>
                  <CardHeader className="border-b border-border pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Receipt className="size-4 text-primary" />
                        <CardTitle>Conteo de efectivo físico en gaveta</CardTitle>
                      </div>
                      <CardDescription className="mt-1">
                        Paso 1 de 2 · Ingrese el monto total en billetes y monedas contado al momento del cierre.
                      </CardDescription>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4 py-5">
                    <Field
                      label="Efectivo contado declarado ($)"
                      hint="Podrás revisar la diferencia contra el sistema y añadir notas en el siguiente paso."
                      required
                    >
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={efectivoDeclarado}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '' || Number(val) >= 0) setEfectivoDeclarado(val);
                          if (error) setError('');
                        }}
                        className="h-12 text-lg font-semibold tabular"
                      />
                    </Field>
                  </CardContent>

                  <CardFooter className="flex-col-reverse sm:flex-row">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => router.push(`/${tenantSlug}/admin/agenda`)}
                      className="w-full sm:w-auto"
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="submit"
                      disabled={efectivoDeclarado === ''}
                      className="w-full sm:w-auto"
                    >
                      <span>Ver diferencia</span>
                      <ArrowRight />
                    </Button>
                  </CardFooter>
                </form>
              </Card>
            ) : (
              <Card>
                <form onSubmit={handleCerrarCaja}>
                  <CardHeader className="border-b border-border pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Scale className="size-4 text-primary" />
                        <CardTitle>Revisión de diferencia y cierre de caja</CardTitle>
                      </div>
                      <CardDescription className="mt-1">
                        Paso 2 de 2 · Verifica el arqueo antes de generar el registro inmutable.
                      </CardDescription>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-5 py-5">
                    <div className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-muted-foreground">Esperado según sistema</span>
                        <span className="font-semibold text-foreground tabular">
                          ${(balance.efectivoEsperado || 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-xs text-muted-foreground pl-3">
                        <span>Ventas en efectivo</span>
                        <span className="tabular">${(balance.ventasEfectivo ?? 0).toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between items-center text-xs text-muted-foreground pl-3">
                        <span>Propinas en efectivo</span>
                        <span className="tabular">${(balance.propinasEfectivo ?? 0).toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-muted-foreground">Declarado físicamente</span>
                        <span className="font-semibold text-foreground tabular">
                          ${(parseFloat(efectivoDeclarado) || 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="border-t border-border pt-2.5 flex justify-between items-center text-base font-bold">
                        <span>Diferencia de arqueo</span>
                        <span
                          className={`tabular ${
                            diferenciaCentavos === 0
                              ? 'text-success'
                              : diferenciaCentavos < 0
                                ? 'text-destructive'
                                : 'text-warning'
                          }`}
                        >
                          {diferenciaCentavos > 0 ? `+$${diferencia}` : `$${diferencia}`}
                        </span>
                      </div>
                    </div>

                    {diferenciaCentavos !== 0 && (
                      <Alert variant="warning" title="Alerta de descuadre financiero">
                        Se registrará una entrada inmutable de auditoría (con IP y navegador) notificando la discrepancia
                        de <strong className="tabular">${diferencia}</strong> al sistema.
                      </Alert>
                    )}

                    <Field label="Notas o justificación de la administración (opcional)">
                      <Textarea
                        rows={3}
                        placeholder="Ej. Faltante de $0.50 en monedas por falta de cambio durante el turno..."
                        value={notasAdmin}
                        onChange={(e) => setNotasAdmin(e.target.value)}
                      />
                    </Field>
                  </CardContent>

                  <CardFooter className="flex-col-reverse sm:flex-row">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={submitting}
                      onClick={() => {
                        setError('');
                        setPaso('conteo');
                      }}
                      className="w-full sm:w-auto"
                    >
                      <ArrowLeft />
                      <span>Volver a contar</span>
                    </Button>
                    <Button
                      type="submit"
                      loading={submitting}
                      disabled={Boolean(successMsg)}
                      className="w-full sm:w-auto"
                    >
                      {!submitting && <Lock />}
                      <span>{submitting ? 'Guardando arqueo...' : 'Realizar arqueo y cerrar caja'}</span>
                    </Button>
                  </CardFooter>
                </form>
              </Card>
            )}
          </>
        )}
      </main>
    </div>
  );
}
