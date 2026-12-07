'use client';

import React, { useState, useEffect } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { ShieldCheck, Lock, Mail, ArrowRight } from 'lucide-react';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';

export default function SuperAdminLoginPage() {
  const router = useRouter();

  // Estado del flujo 2-Pasos
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tempToken, setTempToken] = useState('');
  const [codigoTotp, setCodigoTotp] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    async function checkSetup() {
      try {
        const res = await fetchApi<{ necesitaSetup: boolean }>('/super-admin/setup/status');
        if (res.necesitaSetup) {
          router.push('/super-admin/setup');
        }
      } catch (err) {
        console.error('Error verificando status de setup:', err);
      }
    }
    checkSetup();
  }, [router]);

  // Paso 1: Email + Contraseña
  const handlePaso1 = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetchApi<{ tempToken: string; mfaRequired: boolean }>('/super-admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });

      setTempToken(res.tempToken);
      setStep(2);
    } catch (err) {
      console.error('Error en Paso 1 SuperAdmin:', err);
      setError(mensajeDeError(err) || 'Credenciales de superadmin inválidas.');
    } finally {
      setLoading(false);
    }
  };

  // Paso 2: Código TOTP / PIN 2FA de 6 dígitos
  const handlePaso2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (codigoTotp.length !== 6) {
      setError('El código 2FA debe tener exactamente 6 dígitos.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const res = await fetchApi<{ accessToken: string }>('/super-admin/login/verificar-totp', {
        method: 'POST',
        body: JSON.stringify({ tempToken, codigoTotp }),
      });

      if (res?.accessToken) {
        localStorage.setItem('super_jwt', res.accessToken);
      }

      // Éxito: Redirigir a la Consola Super Admin
      router.push('/super-admin');
    } catch (err) {
      console.error('Error en Paso 2 TOTP:', err);
      setError(mensajeDeError(err) || 'Código 2FA incorrecto o expirado.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-foreground flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        {/* Branding SuperAdmin */}
        <div className="text-center space-y-2">
          <div className="size-12 bg-zinc-950 text-white border border-zinc-800 rounded-xl flex items-center justify-center mx-auto shadow-sm">
            <ShieldCheck className="size-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Volumetrix</h1>
          <p className="text-xs font-medium text-muted-foreground">
            {step === 1 ? 'Consola Super Admin · Paso 1 de 2' : 'Verificación 2FA · Paso 2 de 2'}
          </p>
        </div>

        {/* Tarjeta de formulario */}
        <Card className="rounded-2xl shadow-sm overflow-hidden">
          <CardContent className="p-6 sm:p-7 space-y-5">
            {error && (
              <Alert variant="destructive" title="Error de autenticación">
                {error}
              </Alert>
            )}

            {/* PASO 1: Email + Contraseña */}
            {step === 1 && (
              <form onSubmit={handlePaso1} className="space-y-4">
                <Field label="Correo de propietario" required>
                  <Input
                    type="email"
                    required
                    leadingIcon={<Mail />}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@volumetrix.com"
                    autoComplete="email"
                  />
                </Field>

                <Field label="Contraseña maestra" required>
                  <Input
                    type="password"
                    required
                    leadingIcon={<Lock />}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    autoComplete="current-password"
                  />
                </Field>

                <Button
                  type="submit"
                  loading={loading}
                  disabled={loading || !password}
                  className="w-full"
                  size="lg"
                >
                  <span>{loading ? 'Verificando...' : 'Continuar a 2FA'}</span>
                  <ArrowRight aria-hidden="true" />
                </Button>
              </form>
            )}

            {/* PASO 2: Código TOTP de 6 dígitos */}
            {step === 2 && (
              <form onSubmit={handlePaso2} className="space-y-4">
                <Alert variant="info">
                  Credenciales correctas. Ingresa tu código TOTP de 6 dígitos.
                </Alert>

                <Field label="Código de autenticación 2FA" required>
                  <Input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    autoFocus
                    required
                    value={codigoTotp}
                    onChange={(e) => setCodigoTotp(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="text-center tracking-[0.5em] text-xl font-mono font-bold text-primary h-12"
                  />
                </Field>

                <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep(1)}
                    disabled={loading}
                    className="sm:w-1/3"
                  >
                    Volver
                  </Button>
                  <Button
                    type="submit"
                    loading={loading}
                    disabled={loading || codigoTotp.length !== 6}
                    className="sm:w-2/3"
                  >
                    <span>{loading ? 'Validando 2FA...' : 'Ingresar a consola'}</span>
                    <ShieldCheck aria-hidden="true" />
                  </Button>
                </div>
              </form>
            )}
          </CardContent>

          <CardFooter className="bg-surface flex-col items-center justify-center text-center gap-1 py-4">
            <div className="flex items-center gap-1.5 text-muted-foreground text-xs font-medium">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              <span>Seguridad de nivel empresarial</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Protegido por la arquitectura Zero-Trust de Volumetrix.
            </p>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
