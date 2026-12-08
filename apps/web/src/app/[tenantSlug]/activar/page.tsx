'use client';

import React, { useState, Suspense } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { CheckCircle2, ArrowRight, KeyRound } from 'lucide-react';
import { fetchPublic } from '@/lib/api';
import { useTenant } from '@/lib/tenant-context';
import { useVerificarTokenActivacion } from '@/hooks/useVerificarTokenActivacion';
import {
  EnlaceActivacionInvalido,
  EstadoVerificandoEnlace,
} from '@/components/shared/ActivacionTokenEstados';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';

function ActivarContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const tenantSlug = params.tenantSlug as string;
  const { nombreComercial } = useTenant();
  const token = searchParams.get('token') || '';
  const estadoToken = useVerificarTokenActivacion(token);

  const [pinAcceso, setPinAcceso] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [activated, setActivated] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setError('Enlace de activación inválido o faltante.');
      return;
    }
    if (pinAcceso.length !== 4 || !/^\d{4}$/.test(pinAcceso)) {
      setError('El PIN de acceso debe tener exactamente 4 dígitos numéricos.');
      return;
    }
    if (pinAcceso !== pinConfirm) {
      setError('Los PINs ingresados no coinciden.');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      await fetchPublic('/usuarios/activar', {
        method: 'POST',
        body: JSON.stringify({ token, pin: pinAcceso }),
      });

      setActivated(true);
    } catch (err) {
      console.error('Error al activar cuenta:', err);
      setError(mensajeDeError(err) || 'El enlace de activación ha expirado o es inválido.');
    } finally {
      setSubmitting(false);
    }
  };

  if (activated) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <Card className="w-full max-w-md shadow-xs">
          <CardContent className="p-6 text-center space-y-5">
            <div className="size-14 bg-success-soft border border-success-border text-success rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 size={28} aria-hidden="true" />
            </div>

            <div className="space-y-1">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                ¡Cuenta Activada!
              </h1>
              <p className="text-sm text-muted-foreground">
                Tu PIN de acceso de 4 dígitos para {nombreComercial} ha sido configurado correctamente.
              </p>
            </div>

            <Button
              type="button"
              size="lg"
              className="w-full"
              onClick={() => router.push(`/${tenantSlug}/admin/login`)}
            >
              <span>Ir a Iniciar Sesión</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
      <Card className="w-full max-w-md shadow-xs">
        <CardContent className="p-6 space-y-6">
          <div className="text-center space-y-2">
            <div className="size-12 bg-primary-soft border border-primary-border text-primary rounded-xl flex items-center justify-center mx-auto">
              <KeyRound size={22} aria-hidden="true" />
            </div>
            <p className="text-xs font-medium text-muted-foreground">{nombreComercial}</p>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Activación de Cuenta de Staff
            </h1>
            {estadoToken === 'valido' && (
              <p className="text-sm text-muted-foreground">
                Crea tu PIN de acceso de 4 dígitos para ingresar a la agenda operativa
              </p>
            )}
          </div>

          {estadoToken === 'verificando' ? (
            <EstadoVerificandoEnlace />
          ) : estadoToken === 'invalido' ? (
            <EnlaceActivacionInvalido
              descripcion="Pide un nuevo enlace de invitación al administrador para poder activar tu cuenta."
              loginHref={`/${tenantSlug}/admin/login`}
              loginLabel="Ir a Iniciar Sesión"
            />
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <Field label="Crea tu PIN de 4 Dígitos" required>
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={pinAcceso}
                  onChange={(e) => setPinAcceso(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="h-12 text-center tracking-[0.75em] text-xl font-mono font-semibold"
                />
              </Field>

              <Field label="Confirma tu PIN de 4 Dígitos" required>
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={pinConfirm}
                  onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="h-12 text-center tracking-[0.75em] text-xl font-mono font-semibold"
                />
              </Field>

              {error && <Alert variant="destructive">{error}</Alert>}

              <Button
                type="submit"
                size="lg"
                loading={submitting}
                disabled={pinAcceso.length !== 4 || pinConfirm.length !== 4}
                className="w-full"
              >
                {submitting ? 'Activando Cuenta...' : 'Activar mi Cuenta'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function ActivarPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-background text-sm font-medium text-muted-foreground">
          Cargando enlace...
        </div>
      }
    >
      <ActivarContent />
    </Suspense>
  );
}
