/**
 * useAdminAuth — Guard de autenticación y aislamiento multi-tenant para el panel admin.
 *
 * Responsabilidades:
 * - Valida la cookie httpOnly contra `GET /auth/me` (fuente de verdad del servidor)
 *   y compara `me.tenantSlug` con el `tenantSlug` de la URL.
 * - Si la sesión pertenece a OTRO negocio, NO cierra ni borra la sesión del otro
 *   negocio (para que siga activa al volver), no muestra datos ni nombre ajenos,
 *   y redirige a `/<tenantSlug>/admin/login`.
 * - En errores de red/500 conserva el comportamiento actual: NO cierra sesión;
 *   solo permite continuar si `admin-storage` ya pertenece a este `tenantSlug`.
 * - Mantiene coherencia entre pestañas escuchando `storage`, `focus`,
 *   `visibilitychange` y `TENANT_MISMATCH_EVENT`.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import { useAdminStore, type AdminUser, type ImpersonationInfo } from '@/lib/adminStore';
import {
  estaRedirigiendoPor401,
  fetchApi,
  setActiveAdminTenantSlug,
  TENANT_MISMATCH_EVENT,
} from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';

export interface AuthMeResponse {
  userId: string;
  tenantId: string;
  tenantSlug: string;
  rol: 'admin' | 'empleado' | 'recepcion';
  nombreCompleto?: string;
  imp?: boolean;
  impBy?: string;
  impByEmail?: string;
}

export interface AdminAuthContextValue {
  tenantSlug: string;
  user: AdminUser | null;
  verifiedAt: number;
}

export const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

interface UseAdminAuthOptions {
  /** El slug del tenant (para validar la sesión y redirigir al login correcto). */
  tenantSlug: string;
  /** Rol requerido para acceder a la página. Si no coincide, redirige a /agenda. */
  requiredRole?: 'admin' | 'empleado' | 'recepcion';
}

export const FOCUS_REVALIDATE_INTERVAL_MS = 30_000;
export const ERROR_BACKOFF_DELAYS_MS = [2000, 4000, 8000, 16000, 30000] as const;

type AuthStatus = 'checking' | 'authorized' | 'unauthorized' | 'error';

function getNumericStatus(err: unknown): number | null {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number' && Number.isFinite(status)) {
      return status;
    }
  }
  return null;
}

export function isUnauthorizedError(err: unknown): boolean {
  const status = getNumericStatus(err);
  if (status !== null) {
    return status === 401;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('401') ||
    msg.includes('unauthorized') ||
    msg.includes('no autorizado') ||
    msg.includes('token') ||
    msg.includes('sesion') ||
    msg.includes('sesión')
  );
}

export function isForbiddenError(err: unknown): boolean {
  const status = getNumericStatus(err);
  if (status !== null) {
    return status === 403;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('403') ||
    msg.includes('forbidden') ||
    msg.includes('permisos suficientes')
  );
}

function sameImpersonation(
  a: ImpersonationInfo | null,
  b: ImpersonationInfo | null,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.active === b.active && a.superAdminEmail === b.superAdminEmail;
}

export function useAdminAuth({
  tenantSlug,
  requiredRole,
}: UseAdminAuthOptions) {
  const router = useRouter();
  const parentAuth = useContext(AdminAuthContext);

  const storeUser = useAdminStore((state) => state.user);
  const storeTenantSlug = useAdminStore((state) => state.tenantSlug);
  const logout = useAdminStore((state) => state.logout);

  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const [verifiedUser, setVerifiedUser] = useState<AdminUser | null>(null);
  const [verifiedAt, setVerifiedAt] = useState<number>(0);
  const [authError, setAuthError] = useState<string | null>(null);

  const inFlightRef = useRef<Promise<void> | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);
  const authStatusRef = useRef<AuthStatus>('checking');
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptRef = useRef<number>(0);
  const routerRef = useRef(router);
  const logoutRef = useRef(logout);
  const verifySessionRef = useRef<
    (opts?: { silent?: boolean; force?: boolean }) => Promise<void>
  >(async () => {});
  useEffect(() => {
    routerRef.current = router;
    logoutRef.current = logout;
  }, [router, logout]);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const updateAuthStatus = useCallback((next: AuthStatus) => {
    authStatusRef.current = next;
    if (mountedRef.current) {
      setAuthStatus(next);
    }
  }, []);

  const verifySession = useCallback(
    async ({ silent = false, force = false }: { silent?: boolean; force?: boolean } = {}) => {
      const now = Date.now();
      if (!force && now - lastCheckAtRef.current < 500) {
        return;
      }
      if (inFlightRef.current) {
        return inFlightRef.current;
      }

      if (!silent && mountedRef.current) {
        setAuthError(null);
        updateAuthStatus('checking');
      }

      const promise = (async () => {
        try {
          lastCheckAtRef.current = Date.now();
          const me = await fetchApi<AuthMeResponse>('/auth/me');
          if (!mountedRef.current) return;

          clearRetryTimer();
          retryAttemptRef.current = 0;
          setAuthError(null);

          if (me.tenantSlug !== tenantSlug) {
            // La sesión pertenece a otro negocio: no cerrar ni borrar su store,
            // solo bloquear esta ruta y redirigir al login de este tenant.
            setVerifiedUser(null);
            updateAuthStatus('unauthorized');
            routerRef.current.push(`/${tenantSlug}/admin/login`);
            return;
          }

          const store = useAdminStore.getState();
          const fallbackName =
            store.tenantSlug === me.tenantSlug && store.user?.id === me.userId
              ? store.user.nombreCompleto
              : '';
          const resolvedUser: AdminUser = {
            id: me.userId,
            nombreCompleto: me.nombreCompleto || fallbackName,
            rol: me.rol,
          };
          const nextImpersonation: ImpersonationInfo | null = me.imp
            ? { active: true, superAdminEmail: me.impByEmail || 'desconocido' }
            : null;

          const needsStoreSync =
            store.tenantSlug !== me.tenantSlug ||
            store.user?.id !== resolvedUser.id ||
            store.user?.rol !== resolvedUser.rol ||
            store.user?.nombreCompleto !== resolvedUser.nombreCompleto ||
            !sameImpersonation(store.impersonation, nextImpersonation);

          if (needsStoreSync) {
            store.login(resolvedUser, me.tenantSlug, nextImpersonation);
          }

          if (requiredRole && me.rol !== requiredRole) {
            setVerifiedUser(resolvedUser);
            updateAuthStatus('unauthorized');
            routerRef.current.push(`/${tenantSlug}/admin/agenda`);
            return;
          }

          setVerifiedUser(resolvedUser);
          setVerifiedAt(Date.now());
          updateAuthStatus('authorized');
        } catch (err: unknown) {
          if (!mountedRef.current) return;

          if (isUnauthorizedError(err)) {
            clearRetryTimer();
            retryAttemptRef.current = 0;
            setAuthError(null);
            const store = useAdminStore.getState();
            if (!store.tenantSlug || store.tenantSlug === tenantSlug) {
              logoutRef.current();
            }
            setVerifiedUser(null);
            updateAuthStatus('unauthorized');
            if (!(typeof estaRedirigiendoPor401 === 'function' && estaRedirigiendoPor401())) {
              routerRef.current.push(`/${tenantSlug}/admin/login`);
            }
            return;
          }

          if (isForbiddenError(err)) {
            // Ej. cookie de superadmin sin tenant intentando entrar a /<slug>/admin:
            // redirigir al login del negocio sin destruir super_jwt ni sesiones ajenas.
            clearRetryTimer();
            retryAttemptRef.current = 0;
            setAuthError(null);
            setVerifiedUser(null);
            updateAuthStatus('unauthorized');
            routerRef.current.push(`/${tenantSlug}/admin/login`);
            return;
          }

          // Error de red/CORS/500/429: nunca cerrar sesión. Solo permitir trabajar
          // si la caché local ya pertenece a este mismo negocio.
          const store = useAdminStore.getState();
          if (store.user && store.tenantSlug === tenantSlug) {
            clearRetryTimer();
            retryAttemptRef.current = 0;
            setAuthError(null);
            if (requiredRole && store.user.rol !== requiredRole) {
              setVerifiedUser(store.user);
              updateAuthStatus('unauthorized');
              routerRef.current.push(`/${tenantSlug}/admin/agenda`);
            } else {
              setVerifiedUser(store.user);
              updateAuthStatus('authorized');
            }
          } else {
            // Sin verificación previa para este negocio: mostrar estado de error
            // reintentable con backoff y al recuperar foco, sin mostrar datos ni
            // quedarse colgado en "Verificando sesión...".
            setVerifiedUser(null);
            setAuthError(
              mensajeDeError(
                err,
                'No se pudo verificar la sesión con el servidor.',
              ),
            );
            updateAuthStatus('error');

            const attempt = retryAttemptRef.current;
            if (attempt < ERROR_BACKOFF_DELAYS_MS.length) {
              const delay = ERROR_BACKOFF_DELAYS_MS[attempt];
              retryAttemptRef.current = attempt + 1;
              clearRetryTimer();
              retryTimerRef.current = setTimeout(() => {
                retryTimerRef.current = null;
                if (mountedRef.current && authStatusRef.current === 'error') {
                  void verifySessionRef.current({ silent: true, force: true });
                }
              }, delay);
            }
          }
        } finally {
          inFlightRef.current = null;
        }
      })();

      inFlightRef.current = promise;
      return promise;
    },
    [tenantSlug, requiredRole, updateAuthStatus, clearRetryTimer],
  );

  useEffect(() => {
    verifySessionRef.current = verifySession;
  }, [verifySession]);

  const retry = useCallback(() => {
    clearRetryTimer();
    retryAttemptRef.current = 0;
    setAuthError(null);
    void verifySession({ force: true });
  }, [clearRetryTimer, verifySession]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearRetryTimer();
    };
  }, [clearRetryTimer]);

  useEffect(() => {
    if (parentAuth && parentAuth.tenantSlug === tenantSlug && parentAuth.user) {
      clearRetryTimer();
      retryAttemptRef.current = 0;
      void Promise.resolve().then(() => {
        if (!mountedRef.current) return;
        setAuthError(null);
        if (requiredRole && parentAuth.user?.rol !== requiredRole) {
          setVerifiedUser(parentAuth.user);
          updateAuthStatus('unauthorized');
          routerRef.current.push(`/${tenantSlug}/admin/agenda`);
          return;
        }
        setVerifiedUser(parentAuth.user);
        setVerifiedAt(parentAuth.verifiedAt);
        updateAuthStatus('authorized');
      });
      return;
    }

    void verifySession({ force: true });
    return () => {
      clearRetryTimer();
    };
  }, [tenantSlug, requiredRole, parentAuth, verifySession, updateAuthStatus, clearRetryTimer]);

  useEffect(() => {
    if (parentAuth) return;

    if (typeof setActiveAdminTenantSlug === 'function') {
      setActiveAdminTenantSlug(tenantSlug);
    }

    const handleStorage = (e: StorageEvent) => {
      if (e.key !== 'admin-storage') return;
      void useAdminStore.persist?.rehydrate?.();

      let nextTenantSlug: string | null = null;
      let hasUser = false;
      if (e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as {
            state?: { tenantSlug?: string | null; user?: AdminUser | null };
          };
          nextTenantSlug = parsed?.state?.tenantSlug ?? null;
          hasUser = Boolean(parsed?.state?.user);
        } catch {
          // Ignorar JSON malformado
        }
      }

      if (nextTenantSlug && nextTenantSlug !== tenantSlug) {
        setVerifiedUser(null);
        updateAuthStatus('unauthorized');
        void verifySession({ force: true });
        return;
      }

      if (!hasUser || authStatusRef.current === 'authorized') {
        void verifySession({ silent: true, force: true });
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') {
        return;
      }
      if (authStatusRef.current === 'error') {
        clearRetryTimer();
        void verifySession({ silent: true, force: true });
        return;
      }
      if (
        authStatusRef.current === 'authorized' &&
        Date.now() - lastCheckAtRef.current >= FOCUS_REVALIDATE_INTERVAL_MS
      ) {
        void verifySession({ silent: true });
      }
    };

    const mismatchEventName = TENANT_MISMATCH_EVENT || 'volumetrix:tenant-mismatch';
    const handleTenantMismatch = () => {
      clearRetryTimer();
      setVerifiedUser(null);
      updateAuthStatus('unauthorized');
      routerRef.current.push(`/${tenantSlug}/admin/login`);
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener(mismatchEventName, handleTenantMismatch);

    return () => {
      if (typeof setActiveAdminTenantSlug === 'function') {
        setActiveAdminTenantSlug(null);
      }
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener(mismatchEventName, handleTenantMismatch);
    };
  }, [parentAuth, tenantSlug, verifySession, updateAuthStatus, clearRetryTimer]);

  const scopedStoreUser = storeTenantSlug === tenantSlug ? storeUser : null;
  const currentUser =
    authStatus === 'authorized' ? (verifiedUser ?? scopedStoreUser) : null;

  return {
    currentUser,
    isChecking: authStatus === 'checking',
    isAuthorized: authStatus === 'authorized',
    isError: authStatus === 'error',
    authError,
    retry,
    verifiedAt,
  };
}
