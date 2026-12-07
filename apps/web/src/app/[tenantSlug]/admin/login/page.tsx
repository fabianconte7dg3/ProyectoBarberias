'use client';
import { useEffect, useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams, useRouter } from 'next/navigation';
import { ProfileSelector } from '@/components/admin/ProfileSelector';
import { NumpadLogin } from '@/components/admin/NumpadLogin';
import { fetchApi } from '@/lib/api';
import { useAdminStore, AdminUser } from '@/lib/adminStore';
import { isForbiddenError, isUnauthorizedError, type AuthMeResponse } from '@/hooks/useAdminAuth';
import { Lock, Mail, Key, Shield, ArrowLeft } from 'lucide-react';

export default function AdminLoginPage() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.tenantSlug as string;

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
  const [isLoading, setIsLoading] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);

  // 1. Validar sesión existente contra el servidor (fuente de verdad) y cargar perfiles.
  //    Si la sesión pertenece a OTRO negocio, NO se muestra ni se cierra: simplemente
  //    se oculta el banner para ese otro negocio y se muestra el login de este.
  useEffect(() => {
    let cancelado = false;

    async function loadData() {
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

    try {
      const response = await fetchApi<{ message: string, usuario: AdminUser }>('/auth/login/staff', {
        method: 'POST',
        body: JSON.stringify({
          slug: tenantSlug,
          userId: selectedUser.id,
          pin: pinFinal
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
    return <div className="min-h-screen flex items-center justify-center text-sm font-semibold">Cargando perfiles...</div>;
  }

  const hasStaff = staffList.length > 0;
  const showingAdminLogin = isAdminMode || !hasStaff;

  return (
    <div className="min-h-screen flex flex-col justify-center items-center p-4 bg-background transition-all duration-300">
      
      {/* Banner de sesión activa — solo si pertenece a ESTE negocio */}
      {activeSessionUser && (
        <div className="w-full max-w-sm mx-auto mb-6 animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 truncate">
                Sesión activa: {activeSessionUser.nombreCompleto}
              </p>
              {hasStaff && (
                <p className="text-[11px] text-muted-foreground">
                  También puedes entrar con tu PIN de staff abajo.
                </p>
              )}
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                onClick={() => router.push(`/${tenantSlug}/admin/${activeSessionUser.rol === 'empleado' ? 'mi-silla' : 'agenda'}`)}
                className="px-3 py-1.5 bg-emerald-600 text-white text-[11px] font-bold rounded-lg hover:bg-emerald-700 transition-colors"
              >
                {activeSessionUser.rol === 'empleado' ? 'Mi Silla' : 'Mi Agenda'}
              </button>
              <button
                onClick={handleLogout}
                className="px-3 py-1.5 bg-secondary text-secondary-foreground text-[11px] font-semibold rounded-lg hover:bg-destructive hover:text-destructive-foreground transition-colors"
              >
                Salir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Estado 1: Modo Login de Administrador (Email / Password) */}
      {showingAdminLogin && (
        <div className="animate-in fade-in zoom-in-95 duration-300 w-full max-w-md mx-auto bg-card border border-border p-6 rounded-2xl shadow-xl space-y-6">
          <div className="flex items-center justify-between border-b border-border pb-4">
            <div className="flex items-center gap-2 font-bold text-lg">
              <Shield size={20} className="text-emerald-500" />
              <span>Acceso Administrador (Dueño)</span>
            </div>
            {hasStaff && (
              <button
                type="button"
                onClick={() => { setIsAdminMode(false); setIsError(false); }}
                className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-secondary-foreground transition-colors text-xs flex items-center gap-1"
              >
                <ArrowLeft size={16} />
                <span>PIN Staff</span>
              </button>
            )}
          </div>

          {isError && (
            <div className="p-3 bg-destructive/10 border border-destructive/30 rounded-xl text-destructive text-xs font-semibold">
              {errorMessage || 'Credenciales inválidas'}
            </div>
          )}

          <form onSubmit={handleAdminSubmit} className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mb-1.5">
                <Mail size={14} />
                <span>Correo Electrónico del Administrador</span>
              </label>
              <input
                type="email"
                required
                placeholder="admin@negocio.com"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-secondary/30 border border-border rounded-xl text-sm font-medium focus:border-emerald-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mb-1.5">
                <Key size={14} />
                <span>Contraseña</span>
              </label>
              <input
                type="password"
                required
                placeholder="••••••••"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-secondary/30 border border-border rounded-xl text-sm font-medium focus:border-emerald-500 focus:outline-hidden"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-sm shadow-md transition-all active:scale-95 disabled:opacity-50"
            >
              {isLoading ? 'Iniciando Sesión...' : 'Ingresar como Administrador'}
            </button>
          </form>
        </div>
      )}

      {/* Estado 2: Seleccionar Perfil (Staff PIN) */}
      {!selectedUser && !showingAdminLogin && (
        <div className="animate-in fade-in zoom-in-95 duration-500 w-full flex flex-col items-center gap-6">
          <ProfileSelector 
            staff={staffList} 
            onSelect={(user) => setSelectedUser(user)} 
          />

          <button
            onClick={() => setIsAdminMode(true)}
            className="flex items-center gap-2 px-4 py-2 bg-secondary/60 hover:bg-secondary border border-border text-xs font-semibold rounded-xl transition-all hover:scale-105 text-foreground hover:text-secondary-foreground shadow-xs"
          >
            <Lock size={14} className="text-emerald-500" />
            <span>Iniciar Sesión como Administrador (Email / Contraseña)</span>
          </button>
        </div>
      )}

      {/* Estado 3: Ingresar PIN (Staff) */}
      {selectedUser && !showingAdminLogin && (
        <div className="animate-in fade-in slide-in-from-right-4 duration-300 w-full">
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
  );
}
