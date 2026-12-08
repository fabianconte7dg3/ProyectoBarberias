'use client';

import { useEffect, useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams, useRouter } from 'next/navigation';
import { ProfileSelector } from '@/components/admin/ProfileSelector';
import { NumpadLogin } from '@/components/admin/NumpadLogin';
import { consumirAvisoSesionVencida, fetchApi } from '@/lib/api';
import { useAdminStore, AdminUser } from '@/lib/adminStore';
import { useTenant } from '@/lib/tenant-context';
import { getTerminologiaAtencion } from '@/lib/industrias';
import { isForbiddenError, isUnauthorizedError, type AuthMeResponse } from '@/hooks/useAdminAuth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';
import { Lock, Mail, Key, Shield, ArrowLeft } from 'lucide-react';

function getBusinessInitials(name?: string): string {
  if (!name) return 'N';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'N';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function AdminLoginPage() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.tenantSlug as string;
  const { nombreComercial, logoUrl, industria } = useTenant();
  const terminologiaAtencion = getTerminologiaAtencion(industria);

  const login = useAdminStore((state) => state.login);
  const logout = useAdminStore((state) => state.logout);

  const [activeSessionUser, setActiveSessionUser] = useState<AdminUser | null>(null);

  const [staffList, setStaffList] = useState<AdminUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);

  const [pin, setPin] = useState('');
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  const [isError, setIsError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const [logoError, setLogoError] = useState(false);

  // 1. Validar sesión existente contra el servidor (fuente de verdad) y cargar perfiles.
  //    Si la sesión pertenece a OTRO negocio, NO se muestra ni se cierra: simplemente
  //    se oculta el banner para ese otro negocio y se muestra el login de este.
  useEffect(() => {
    let cancelado = false;

    async function loadData() {
      const aviso = consumirAvisoSesionVencida();
      if (aviso) {
        await Promise.resolve();
        if (!cancelado) setSessionExpiredNotice(aviso);
      }
      try {
        const store = useAdminStore.getState();
        if (store.user) {
          try {
            const me = await fetchApi<AuthMeResponse>('/auth/me');
            if (!cancelado && me.tenantSlug === tenantSlug) {
              const resolvedUser: AdminUser = {
                id: me.userId,
                nombreCompleto: me.nombreCompleto || store.user.nombreCompleto,
                rol: me.rol,
              };
              setActiveSessionUser(resolvedUser);
            } else if (!cancelado) {
              setActiveSessionUser(null);
            }
          } catch (err) {
            if (isUnauthorizedError(err)) {
              console.warn('La sesión expiró o es inválida, limpiando store local');
              logout();
              if (!cancelado) setActiveSessionUser(null);
            } else if (isForbiddenError(err)) {
              if (!cancelado) setActiveSessionUser(null);
            } else if (!cancelado && store.tenantSlug === tenantSlug) {
              // Error de red/500: no cerrar sesión
              setActiveSessionUser(store.user);
            }
          }
        }

        const data = await fetchApi<AdminUser[]>(`/auth/staff/${tenantSlug}`);
        if (cancelado) return;
        const staffConPin = (data || []).filter((u) => u.rol !== 'admin');
        setStaffList(staffConPin);
        if (staffConPin.length === 0) {
          setIsAdminMode(true);
        }
      } catch (err) {
        console.error('Error cargando data inicial', err);
        if (!cancelado) setIsAdminMode(true);
      } finally {
        if (!cancelado) setPageLoading(false);
      }
    }
    loadData();

    const handleStorage = (e: StorageEvent) => {
      if (e.key !== 'admin-storage') return;
      void useAdminStore.persist?.rehydrate?.();
      if (!e.newValue) {
        setActiveSessionUser(null);
        return;
      }
      try {
        const parsed = JSON.parse(e.newValue) as {
          state?: { tenantSlug?: string | null; user?: AdminUser | null };
        };
        if (parsed?.state?.tenantSlug !== tenantSlug || !parsed?.state?.user) {
          setActiveSessionUser(null);
        }
      } catch {
        setActiveSessionUser(null);
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      cancelado = true;
      window.removeEventListener('storage', handleStorage);
    };
  }, [tenantSlug, logout]);

  // 2. Manejar envío del PIN de Staff
  const handleSubmitPin = async (pinToSubmit?: string) => {
    const pinFinal = pinToSubmit || pin;
    if (!selectedUser || pinFinal.length !== 4) return;

    setIsLoading(true);
    setIsError(false);
    setErrorMessage('');
    setSessionExpiredNotice(null);

    try {
      const response = await fetchApi<{ message: string; usuario: AdminUser }>('/auth/login/staff', {
        method: 'POST',
        body: JSON.stringify({
          slug: tenantSlug,
          userId: selectedUser.id,
          pin: pinFinal,
        }),
      });

      login(response.usuario, tenantSlug);
      // El staff tipo `empleado` aterriza en su vista de trabajo dedicada
      // (Fase 6.5); admin/recepción siguen yendo a la agenda operativa.
      const destino = response.usuario.rol === 'empleado' ? 'mi-silla' : 'agenda';
      router.push(`/${tenantSlug}/admin/${destino}`);
    } catch (err) {
      console.error('Login error', err);
      setIsError(true);
      setErrorMessage(mensajeDeError(err) || 'PIN incorrecto');
      setPin('');
    } finally {
      setIsLoading(false);
    }
  };

  // 3. Manejar Login de Admin (Email / Password)
  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminEmail || !adminPassword || isLoading) return;

    setIsLoading(true);
    setIsError(false);
    setErrorMessage('');
    setSessionExpiredNotice(null);

    try {
      const response = await fetchApi<{
        message: string;
        tenantSlug?: string;
        usuario: AdminUser;
      }>('/auth/login/admin', {
        method: 'POST',
        body: JSON.stringify({
          slug: tenantSlug,
          email: adminEmail.trim(),
          password: adminPassword,
        }),
      });

      const confirmedSlug = response.tenantSlug;
      if (!confirmedSlug || confirmedSlug !== tenantSlug) {
        setIsError(true);
        setErrorMessage('Credenciales inválidas de administrador');
        return;
      }

      login(response.usuario, confirmedSlug);
      router.push(`/${confirmedSlug}/admin/agenda`);
    } catch (err) {
      console.error('Admin login error', err);
      setIsError(true);
      setErrorMessage(mensajeDeError(err) || 'Credenciales inválidas de administrador');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetchApi('/auth/logout', { method: 'POST' });
    } catch (e) {
      console.error('Logout error', e);
    } finally {
      logout();
      setActiveSessionUser(null);
      setSelectedUser(null);
    }
  };

  if (pageLoading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-background text-sm font-medium text-muted-foreground">
        Cargando perfiles...
      </div>
    );
  }

  const hasStaff = staffList.length > 0;
  const showingAdminLogin = isAdminMode || !hasStaff;

  return (
    <div className="min-h-dvh flex flex-col items-center px-4 py-6 sm:py-8 bg-background">
      <div className="w-full max-w-xl my-auto flex flex-col items-center">
        {/* Identidad del negocio */}
        <div className="flex items-center gap-2.5 mb-6 sm:mb-8">
        <div className="size-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center text-xs font-semibold shrink-0 overflow-hidden">
          {logoUrl && !logoError ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt={nombreComercial}
              className="size-full object-cover"
              onError={() => setLogoError(true)}
            />
          ) : (
            <span>{getBusinessInitials(nombreComercial)}</span>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-tight text-foreground truncate">
            {nombreComercial}
          </p>
          <p className="text-xs text-muted-foreground">Acceso de equipo</p>
        </div>
      </div>

      {/* Aviso de sesión expirada al volver desde una ruta del panel */}
      {sessionExpiredNotice && (
        <div className="w-full max-w-md mx-auto mb-6">
          <Alert variant="warning" onDismiss={() => setSessionExpiredNotice(null)}>
            {sessionExpiredNotice}
          </Alert>
        </div>
      )}

      {/* Banner de sesión activa — solo si pertenece a ESTE negocio */}
      {activeSessionUser && (
        <div className="w-full max-w-md mx-auto mb-6">
          <Card className="border-primary-border bg-primary-soft">
            <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">
                  Sesión activa: {activeSessionUser.nombreCompleto}
                </p>
                {hasStaff && (
                  <p className="text-xs text-muted-foreground">
                    También puedes entrar con tu PIN de staff abajo.
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    router.push(
                      `/${tenantSlug}/admin/${activeSessionUser.rol === 'empleado' ? 'mi-silla' : 'agenda'}`,
                    )
                  }
                >
                  {activeSessionUser.rol === 'empleado' ? terminologiaAtencion.miEspacioLabel : 'Mi Agenda'}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={handleLogout}>
                  Salir
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Estado 1: Modo Login de Administrador (Email / Password) */}
      {showingAdminLogin && (
        <Card className="w-full max-w-md mx-auto shadow-xs">
          <CardHeader className="border-b border-border pb-4">
            <div className="flex items-center justify-between gap-3 w-full">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="size-9 rounded-lg bg-primary-soft border border-primary-border text-primary flex items-center justify-center shrink-0">
                  <Shield size={18} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <CardTitle>Acceso Administrador (Dueño)</CardTitle>
                  <CardDescription>Ingresa con tu correo y contraseña</CardDescription>
                </div>
              </div>
              {hasStaff && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setIsAdminMode(false);
                    setIsError(false);
                  }}
                >
                  <ArrowLeft size={16} aria-hidden="true" />
                  <span>PIN Staff</span>
                </Button>
              )}
            </div>
          </CardHeader>

          <CardContent className="pt-5 space-y-4">
            {isError && (
              <Alert variant="destructive">
                {errorMessage || 'Credenciales inválidas'}
              </Alert>
            )}

            <form onSubmit={handleAdminSubmit} className="space-y-4">
              <Field label="Correo Electrónico del Administrador" required>
                <Input
                  type="email"
                  required
                  placeholder="admin@negocio.com"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  leadingIcon={<Mail />}
                />
              </Field>

              <Field label="Contraseña" required>
                <Input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  leadingIcon={<Key />}
                />
              </Field>

              <Button type="submit" size="lg" loading={isLoading} className="w-full mt-1">
                {isLoading ? 'Iniciando Sesión...' : 'Ingresar como Administrador'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Estado 2: Seleccionar Perfil (Staff PIN) */}
      {!selectedUser && !showingAdminLogin && (
        <div className="w-full flex flex-col items-center gap-6">
          <ProfileSelector staff={staffList} onSelect={(user) => setSelectedUser(user)} />

          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => setIsAdminMode(true)}
            className="w-full max-w-md h-auto min-h-12 py-2.5 px-4 whitespace-normal text-center leading-snug"
          >
            <Lock size={16} className="text-primary shrink-0" aria-hidden="true" />
            <span>Iniciar Sesión como Administrador (Email / Contraseña)</span>
          </Button>
        </div>
      )}

      {/* Estado 3: Ingresar PIN (Staff) */}
      {selectedUser && !showingAdminLogin && (
        <div className="w-full">
          <NumpadLogin
            userName={selectedUser.nombreCompleto}
            pin={pin}
            setPin={(newPin) => {
              setPin(newPin);
              setIsError(false);
            }}
            onSubmit={handleSubmitPin}
            error={isError}
            isLoading={isLoading}
            onBack={() => {
              setSelectedUser(null);
              setPin('');
              setIsError(false);
            }}
          />
        </div>
      )}
      </div>
    </div>
  );
}
