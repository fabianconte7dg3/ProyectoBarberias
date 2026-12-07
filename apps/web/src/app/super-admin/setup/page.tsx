'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { mensajeDeError } from '@/lib/errores';
import { useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { ShieldCheck, Lock, Mail, KeyRound, ArrowRight, CheckCircle2, Copy, Check } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';

export default function SuperAdminSetupPage() {
  const router = useRouter();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [totpSecret, setTotpSecret] = useState('');
  const [otpauthUrl, setOtpauthUrl] = useState('');
  const [codigoTotp, setCodigoTotp] = useState('');
  const [copied, setCopied] = useState(false);

  const [loading, setLoading] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [error, setError] = useState('');

  // 1. Verificar si realmente la plataforma requiere setup inicial
  useEffect(() => {
    async function checkStatus() {
      try {
        const res = await fetchApi<{ necesitaSetup: boolean }>('/super-admin/setup/status');
        if (!res.necesitaSetup) {
          router.push('/super-admin/login');
          return;
        }

        // Cargar secreto TOTP para el setup
        const setupData = await fetchApi<{ totpSecret: string; otpauthUrl: string }>('/super-admin/setup/iniciar');
        setTotpSecret(setupData.totpSecret);
        setOtpauthUrl(setupData.otpauthUrl);
      } catch (err) {
        console.error('Error verificando estado de setup:', err);
      } finally {
        setCheckingStatus(false);
      }
    }
    checkStatus();
  }, [router]);

  const handlePaso1 = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError('Por favor completa todos los campos.');
      return;
    }
    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setError('');
    setStep(2);
  };

  const handleCopySecret = () => {
    navigator.clipboard.writeText(totpSecret);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCompletarSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (codigoTotp.length !== 6) {
      setError('El código 2FA debe tener exactamente 6 dígitos.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const res = await fetchApi<{ accessToken: string }>('/super-admin/setup/completar', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          password,
          totpSecret,
          codigoTotp,
        }),
      });

      if (res?.accessToken) {
        localStorage.setItem('super_jwt', res.accessToken);
      }

      router.push('/super-admin');
    } catch (err) {
      console.error('Error al completar setup de SuperAdmin:', err);
      setError(mensajeDeError(err) || 'Error al completar la instalación del SuperAdmin.');
    } finally {
      setLoading(false);
    }
  };

  if (checkingStatus) {
    return (
      <div className="min-h-screen bg-surface text-foreground flex items-center justify-center p-4">
        <div className="w-full max-w-lg space-y-6">
          <div className="flex flex-col items-center gap-3">
            <Skeleton className="size-12 rounded-xl" />
            <Skeleton className="h-6 w-64" />
            <Skeleton className="h-4 w-48" />
          </div>
          <Skeleton className="h-80 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface text-foreground flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-lg space-y-6">
        {/* Branding SuperAdmin */}
        <div className="text-center space-y-2">
          <div className="size-12 bg-zinc-950 text-white border border-zinc-800 rounded-xl flex items-center justify-center mx-auto shadow-sm">
            <ShieldCheck className="size-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
            Instalación inicial · Volumetrix SaaS
          </h1>
          <p className="text-xs font-medium text-muted-foreground">
            Configura tu cuenta de propietario de plataforma (Paso {step} de 3)
          </p>
        </div>

        <Card className="rounded-2xl shadow-sm overflow-hidden">
          <CardContent className="p-6 sm:p-7 space-y-5">
            {error && (
              <Alert variant="destructive" title="Revisa los datos">
                {error}
              </Alert>
            )}

            {/* PASO 1: Email + Contraseña Privada */}
            {step === 1 && (
              <form onSubmit={handlePaso1} className="space-y-4">
                <Field label="Tu correo de propietario (SuperAdmin)" required>
                  <Input
                    type="email"
                    required
                    leadingIcon={<Mail />}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@tudominio.com"
                    autoComplete="email"
                  />
                </Field>

                <Field
                  label="Crea tu contraseña privada de propietario"
                  hint="Mínimo 8 caracteres."
                  required
                >
                  <Input
                    type="password"
                    required
                    minLength={8}
                    leadingIcon={<Lock />}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    autoComplete="new-password"
                  />
                </Field>

                <Field label="Confirma tu contraseña" required>
                  <Input
                    type="password"
                    required
                    minLength={8}
                    leadingIcon={<Lock />}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••••••"
                    autoComplete="new-password"
                  />
                </Field>

                <Button type="submit" size="lg" className="w-full">
                  <span>Continuar a configuración 2FA</span>
                  <ArrowRight aria-hidden="true" />
                </Button>
              </form>
            )}

            {/* PASO 2: Vinculación 2FA (Clave Secreta TOTP) */}
            {step === 2 && (
              <div className="space-y-4">
                <Alert
                  variant="info"
                  icon={<KeyRound />}
                  title="Vinculación de seguridad TOTP (2FA)"
                >
                  Copia la clave secreta o escanéala en tu aplicación autenticadora (Google Authenticator, Authy, 1Password, etc.).
                </Alert>

                {otpauthUrl && (
                  <div className="bg-surface border border-border rounded-xl p-4 text-center space-y-2.5">
                    <p className="text-xs font-medium text-muted-foreground">
                      Escanea el código QR con tu app autenticadora
                    </p>
                    <div className="bg-white p-3 rounded-xl inline-block border border-border shadow-2xs">
                      <Image
                        src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(otpauthUrl)}`}
                        alt="Código QR 2FA"
                        width={160}
                        height={160}
                        unoptimized
                        className="size-40"
                      />
                    </div>
                  </div>
                )}

                <div className="bg-surface border border-border rounded-xl p-4 text-center space-y-2.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    Clave secreta TOTP de plataforma
                  </p>
                  <div className="flex items-center justify-center gap-2 bg-card border border-border py-2.5 px-3.5 rounded-lg font-mono text-base sm:text-lg font-bold text-primary tracking-wider">
                    <span className="break-all">{totpSecret}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={handleCopySecret}
                      aria-label="Copiar clave secreta"
                      title="Copiar clave secreta"
                      className="shrink-0"
                    >
                      {copied ? (
                        <Check className="text-success" aria-hidden="true" />
                      ) : (
                        <Copy aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                  {copied && (
                    <p className="text-xs text-success font-medium">
                      Clave copiada al portapapeles.
                    </p>
                  )}
                </div>

                <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep(1)}
                    className="sm:w-1/3"
                  >
                    Volver
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setStep(3)}
                    className="sm:w-2/3"
                  >
                    <span>Ya la vinculé, continuar</span>
                    <ArrowRight aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}

            {/* PASO 3: Código de Verificación 2FA */}
            {step === 3 && (
              <form onSubmit={handleCompletarSetup} className="space-y-4">
                <Alert variant="success" icon={<CheckCircle2 />}>
                  Ingresa el código dinámico de 6 dígitos que muestra tu aplicación 2FA.
                </Alert>

                <Field label="Código de verificación 2FA" required>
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
                    onClick={() => setStep(2)}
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
                    <span>{loading ? 'Finalizando...' : 'Completar instalación'}</span>
                    <CheckCircle2 aria-hidden="true" />
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
