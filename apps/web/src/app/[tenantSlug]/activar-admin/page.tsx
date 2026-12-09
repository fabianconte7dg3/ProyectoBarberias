'use client';

import React, { useState, Suspense } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { fetchApi } from '@/lib/api';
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
import { ShieldCheck, Lock, CheckCircle2, ArrowRight } from 'lucide-react';

function ActivarAdminContent() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const router = useRouter();
  const searchParams = useSearchParams();
  const { nombreComercial } = useTenant();
  const token = searchParams.get('token') || '';
  const esRecuperacion = token.startsWith('rec_');
  const estadoToken = useVerificarTokenActivacion(token);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [exito, setExito] = useState(false);

  const handleActivar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await fetchApi('/super-admin/activar-admin', {
        method: 'POST',
        body: JSON.stringify({
          token,
          passwordNueva: password,
        }),
      });

      setExito(true);
    } catch (err) {
      console.error('Error al activar cuenta de admin:', err);
      setError(mensajeDeError(err) || 'El token de activación es inválido o ha expirado.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-4">
      <Card className="w-full max-w-md shadow-xs">
        <CardContent className="p-6 sm:p-7 space-y-6">
          <div className="text-center space-y-2">
            <div className="size-12 bg-primary-soft border border-primary-border text-primary rounded-xl flex items-center justify-center mx-auto">
              <ShieldCheck size={24} aria-hidden="true" />
            </div>
            <p className="text-xs font-medium text-muted-foreground">{nombreComercial}</p>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
              {esRecuperacion ? 'Crea tu Nueva Contraseña' : 'Activa tu Cuenta de Administrador'}
            </h1>
            {!exito && estadoToken === 'valido' && (
              <p className="text-sm text-muted-foreground">
                Establece tu contraseña privada para acceder al panel de {nombreComercial}.
              </p>
            )}
          </div>

          {exito ? (
            <div className="text-center space-y-5 py-2">
              <div className="size-12 bg-success-soft border border-success-border text-success rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 size={24} aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-semibold text-foreground">
                  {esRecuperacion ? '¡Contraseña Actualizada!' : '¡Cuenta Activada con Éxito!'}
                </h2>
                <p className="text-sm text-muted-foreground">
                  Tu contraseña ha sido guardada de forma segura. Ya puedes ingresar a tu administración.
                </p>
              </div>

              <Button
                type="button"
                size="lg"
                className="w-full"
                onClick={() => router.push(`/${tenantSlug}/admin/login`)}
              >
                <span>Ir al Login de Administración</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
            </div>
          ) : estadoToken === 'verificando' ? (
            <EstadoVerificandoEnlace />
          ) : estadoToken === 'invalido' ? (
            <EnlaceActivacionInvalido
              descripcion="Pide un nuevo enlace de activación para poder configurar tu cuenta."
              loginHref={`/${tenantSlug}/admin/login`}
              loginLabel="Ir al Login de Administración"
            />
          ) : (
            <>
              {error && <Alert variant="destructive">{error}</Alert>}

              <form onSubmit={handleActivar} className="space-y-4">
                <Field label="Nueva Contraseña Privada" hint="Mínimo 8 caracteres" required>
                  <Input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    leadingIcon={<Lock />}
                    placeholder="Mínimo 8 caracteres"
                  />
                </Field>

                <Field label="Confirmar Contraseña" required>
                  <Input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    leadingIcon={<Lock />}
                    placeholder="Repite tu contraseña"
                  />
                </Field>

                <Button
                  type="submit"
                  size="lg"
                  loading={loading}
                  disabled={!password || password !== confirmPassword}
                  className="w-full"
                >
                  <span>
                    {loading
                      ? 'Guardando...'
                      : esRecuperacion
                        ? 'Guardar Nueva Contraseña'
                        : 'Establecer Contraseña y Activar'}
                  </span>
                  <ShieldCheck size={16} aria-hidden="true" />
                </Button>
              </form>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function ActivarAdminPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-background text-sm font-medium text-muted-foreground">
          Cargando enlace...
        </div>
      }
    >
      <ActivarAdminContent />
    </Suspense>
  );
}
