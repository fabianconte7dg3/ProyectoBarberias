import {
  isValidTenantSlug,
  RESERVED_SUBDOMAINS,
  resolveTenantSubdomain,
} from './tenant-routing';

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export const TENANT_MISMATCH_EVENT = 'volumetrix:tenant-mismatch';
export const SESSION_EXPIRED_NOTICE = 'Tu sesión venció, vuelve a entrar';
export const SESSION_EXPIRED_ACTION_MESSAGE = 'Tu sesión venció. Vuelve a entrar para continuar.';
const SESSION_EXPIRED_STORAGE_KEY = 'volumetrix:sesion-vencida';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const ESPERA_RENOVACION_MS = 2000;
const SALIDA_VOLUNTARIA_KEY = 'volumetrix:salida-voluntaria';

function esSesionViva(endpoint: string): boolean {
  const ruta = endpoint.split('?')[0];
  return ruta.startsWith('/auth/login/') || ruta === '/auth/me' || ruta.endsWith('/impersonar');
}

function marcarSalidaVoluntaria(salio: boolean) {
  try {
    if (salio) window.sessionStorage?.setItem(SALIDA_VOLUNTARIA_KEY, '1');
    else window.sessionStorage?.removeItem(SALIDA_VOLUNTARIA_KEY);
  } catch {
    // Ignorar si sessionStorage no está disponible
  }
}
let renovacionEnCurso: Promise<unknown> = Promise.resolve();
let activeAdminTenantSlug: string | null = null;
let redirigiendoPor401 = false;
let navegarALogin = (url: string) => {
  window.location.replace(url);
};

/**
 * Registra el slug del panel admin activo en esta pestaña para abortar
 * cualquier petición de negocio si otra pestaña reemplazó la sesión en localStorage.
 */
export function setActiveAdminTenantSlug(slug: string | null) {
  activeAdminTenantSlug = slug;
  if (slug !== null) {
    redirigiendoPor401 = false;
  }
}

export function estaRedirigiendoPor401(): boolean {
  return redirigiendoPor401;
}

/**
 * Lee y consume el aviso de sesión vencida guardado antes de redirigir al login.
 */
export function consumirAvisoSesionVencida(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const aviso = window.sessionStorage?.getItem(SESSION_EXPIRED_STORAGE_KEY) ?? null;
    if (aviso) {
      window.sessionStorage.removeItem(SESSION_EXPIRED_STORAGE_KEY);
    }
    return aviso;
  } catch {
    return null;
  }
}

/**
 * Solo para pruebas: intercepta la navegación al login y reinicia el guard de 401.
 */
export function configurarNavegacion401ParaPruebas(fn?: (url: string) => void) {
  redirigiendoPor401 = false;
  navegarALogin = fn ?? ((url: string) => window.location.replace(url));
}

function getStoredAdminTenantSlug(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = localStorage.getItem('admin-storage');
    if (!stored) return null;
    const parsed = JSON.parse(stored) as { state?: { tenantSlug?: string | null } };
    return typeof parsed?.state?.tenantSlug === 'string' ? parsed.state.tenantSlug : null;
  } catch {
    return null;
  }
}

/**
 * Limpia localmente la sesión del negocio (adminStore + cookie legacy `jwt` en localStorage).
 * Se llama automáticamente cuando una ruta protegida de negocio devuelve 401.
 * Nunca borra `super_jwt` para que la expiración de una sesión o impersonación
 * de negocio no expulse de `/super-admin`.
 */
function clearTenantLocalSession() {
  if (typeof window === 'undefined') return;
  try {
    const currentSlug = activeAdminTenantSlug ?? obtenerSlugPanelAdminActual(true);
    const storedSlug = getStoredAdminTenantSlug();
    if (storedSlug && currentSlug && storedSlug !== currentSlug) {
      return;
    }
    // Limpiar adminStore de Zustand (persist key = 'admin-storage')
    const stored = localStorage.getItem('admin-storage');
    if (stored) {
      const parsed = JSON.parse(stored);
      parsed.state = { user: null, tenantSlug: null, impersonation: null };
      localStorage.setItem('admin-storage', JSON.stringify(parsed));
    }
    localStorage.removeItem('jwt');
  } catch {
    // Ignorar si localStorage no está disponible
  }
}

/**
 * Limpia SOLO el token de SuperAdmin del localStorage.
 * Se llama al hacer login exitoso como Staff/Admin de una barbería (tenant)
 * o cuando un endpoint protegido de `/super-admin` devuelve 401.
 */
function clearSuperAdminToken() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('super_jwt');
  } catch {
    // Ignorar si localStorage no está disponible
  }
}

// Endpoints de login de tenant (Staff/Admin de Barbería). Al autenticarse por
// aquí, se limpia cualquier super_jwt previo para evitar colisión de contexto.
const TENANT_LOGIN_ENDPOINTS = ['/auth/login/staff', '/auth/login/admin'];

// Endpoints públicos de autenticación/activación donde un 401 indica credenciales
// o token de invitación inválidos, no expiración de una sesión activa previa.
const NO_CLEAR_ON_401_PREFIXES = [
  '/auth/login/',
  '/super-admin/login',
  '/super-admin/setup',
  '/super-admin/activar-admin',
  '/usuarios/activar',
  '/usuarios/activacion/verificar',
];

function shouldSkipClearOn401(normalizedEndpoint: string): boolean {
  const pathOnly = normalizedEndpoint.split('?')[0];
  return NO_CLEAR_ON_401_PREFIXES.some((prefix) =>
    prefix.endsWith('/')
      ? pathOnly.startsWith(prefix)
      : pathOnly === prefix || pathOnly.startsWith(`${prefix}/`),
  );
}

// Prefijo de endpoints exclusivos de SuperAdmin. Solo estas rutas pueden
// leer/enviar el Authorization: Bearer con super_jwt.
const SUPER_ADMIN_PREFIX = '/super-admin';

/**
 * Aborta peticiones de negocio si otra pestaña reemplazó la sesión del panel
 * (TENANT_MISMATCH). Compartida por fetchApi, fetchApiBlob y fetchApiForm.
 */
function assertSesionNegocio(normalizedEndpoint: string) {
  const isSuperAdminEndpoint = normalizedEndpoint.startsWith(SUPER_ADMIN_PREFIX);
  const isAuthEndpoint = normalizedEndpoint.startsWith('/auth/');
  if (typeof window === 'undefined' || !activeAdminTenantSlug || isSuperAdminEndpoint || isAuthEndpoint) {
    return;
  }
  const storedSlug = getStoredAdminTenantSlug();
  if (storedSlug && storedSlug !== activeAdminTenantSlug) {
    window.dispatchEvent(
      new CustomEvent(TENANT_MISMATCH_EVENT, {
        detail: { expected: activeAdminTenantSlug, actual: storedSlug },
      }),
    );
    throw new ApiError('La sesión activa pertenece a otro negocio.', 401);
  }
}

function obtenerSlugPanelAdminActual(incluirLogin = false): string | null {
  if (typeof window === 'undefined') return null;
  const pathname = window.location.pathname || '';

  const matchConSlug = pathname.match(/^\/([^/]+)\/admin(?:\/(.*))?$/);
  if (matchConSlug) {
    const slug = matchConSlug[1];
    const resto = matchConSlug[2] ?? '';
    if (!isValidTenantSlug(slug) || RESERVED_SUBDOMAINS.has(slug)) {
      return null;
    }
    if (!incluirLogin && (resto === 'login' || resto.startsWith('login/'))) {
      return null;
    }
    return slug;
  }

  const matchSubdominio = pathname.match(/^\/admin(?:\/(.*))?$/);
  if (matchSubdominio) {
    const resto = matchSubdominio[1] ?? '';
    if (!incluirLogin && (resto === 'login' || resto.startsWith('login/'))) {
      return null;
    }
    const slug = activeAdminTenantSlug || resolveTenantSubdomain(window.location.host);
    if (isValidTenantSlug(slug) && !RESERVED_SUBDOMAINS.has(slug)) {
      return slug;
    }
  }

  return null;
}

/**
 * Interceptor global 401: solo limpia la sesión del contexto que expiró, y nunca
 * en endpoints de login/activación donde 401 es un intento fallido.
 * Solo redirige automáticamente en peticiones GET del panel `/<slug>/admin/*`;
 * en POST/PUT/PATCH/DELETE y subidas devuelve un mensaje amigable sin navegar
 * para no perder los datos del formulario.
 */
function manejar401(
  status: number,
  normalizedEndpoint: string,
  method = 'GET',
): string | null {
  if (status !== 401 || shouldSkipClearOn401(normalizedEndpoint)) return null;
  if (normalizedEndpoint.startsWith(SUPER_ADMIN_PREFIX)) {
    clearSuperAdminToken();
    return null;
  }
  clearTenantLocalSession();

  const pathOnly = normalizedEndpoint.split('?')[0];
  if (pathOnly === '/auth/logout') return null;

  if (method.toUpperCase() !== 'GET') {
    return SESSION_EXPIRED_ACTION_MESSAGE;
  }

  const slug = obtenerSlugPanelAdminActual();
  if (!slug || redirigiendoPor401) return null;

  redirigiendoPor401 = true;
  try {
    // Tras cerrar sesión a propósito, «atrás» no debe decir que la sesión venció.
    if (!window.sessionStorage?.getItem(SALIDA_VOLUNTARIA_KEY)) {
      window.sessionStorage?.setItem(SESSION_EXPIRED_STORAGE_KEY, SESSION_EXPIRED_NOTICE);
    }
  } catch {
    // Ignorar si sessionStorage no está disponible
  }
  navegarALogin(`/${slug}/admin/login`);
  return null;
}

/**
 * Wrapper de `fetch` preconfigurado para hacer peticiones autenticadas al backend.
 * - Soporta cookies httpOnly (credentials: 'include') — es la ÚNICA fuente de
 *   autenticación para rutas de tenant ([tenantSlug]/...).
 * - El Authorization: Bearer con `super_jwt` SOLO se envía cuando el endpoint
 *   empieza explícitamente con `/super-admin`. Nunca se usa como fallback para
 *   rutas de tenant.
 * - Interceptor global de 401: limpia la sesión local automáticamente.
 * - Al hacer login exitoso como Staff/Admin de una barbería, limpia cualquier
 *   super_jwt residual para evitar colisión de contexto entre SuperAdmin y Tenant.
 */
export async function fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const url = `${API_URL}${normalizedEndpoint}`;
  const isSuperAdminEndpoint = normalizedEndpoint.startsWith(SUPER_ADMIN_PREFIX);

  assertSesionNegocio(normalizedEndpoint);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  // Authorization Bearer SOLO para endpoints explícitos de /super-admin.
  // Las rutas de tenant dependen 100% de la cookie httpOnly `jwt` enviada
  // automáticamente por `credentials: 'include'`; no hay fallback a
  // localStorage aquí para evitar que un super_jwt (u otro token viejo)
  // se cuele en peticiones de barbería.
  if (typeof window !== 'undefined' && isSuperAdminEndpoint) {
    const token = localStorage.getItem('super_jwt');
    if (token && !headers['Authorization']) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  // Cerrar sesión espera a la renovación en curso para que su cookie no llegue
  // después; con tope, para no quedarse colgado.
  if (normalizedEndpoint === '/auth/logout') {
    marcarSalidaVoluntaria(true);
    await Promise.race([
      renovacionEnCurso,
      new Promise((resolve) => setTimeout(resolve, ESPERA_RENOVACION_MS)),
    ]);
  }

  const method = (options.method || 'GET').toUpperCase();
  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (!response.ok) {
    const overrideMessage = manejar401(response.status, normalizedEndpoint, method);

    let errorMessage = overrideMessage || 'Error en la petición';
    if (!overrideMessage) {
      try {
        const errorData = await response.json();
        errorMessage = errorData.message || errorMessage;
      } catch {
        // Ignorar si no es JSON
      }
    }
    throw new ApiError(errorMessage, response.status);
  }

  // Login exitoso de Staff/Admin de Barbería: limpiar cualquier super_jwt
  // previo para que un contexto de SuperAdmin no contamine el del tenant.
  if (TENANT_LOGIN_ENDPOINTS.some((loginEndpoint) => normalizedEndpoint.startsWith(loginEndpoint))) {
    clearSuperAdminToken();
    redirigiendoPor401 = false;
  }
  // Hay sesión viva (login, otra pestaña o soporte): una expiración vuelve a avisarse.
  if (esSesionViva(normalizedEndpoint)) marcarSalidaVoluntaria(false);

  return response.json() as Promise<T>;
}

/**
 * Renueva la cookie de sesión del negocio. Silenciosa a propósito: usa `fetch`
 * directo para que un fallo no pase por `manejar401` (ni limpia ni redirige).
 */
export function renovarSesion(): void {
  renovacionEnCurso = fetch(`${API_URL}/auth/renovar`, {
    method: 'POST',
    credentials: 'include',
  }).catch(() => {});
}

async function leerMensajeError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { message?: string | string[] };
    const msg = Array.isArray(data.message) ? data.message[0] : data.message;
    return msg || 'Error en la petición';
  } catch {
    return 'Error en la petición';
  }
}

/**
 * Descarga un recurso binario autenticado (cookie httpOnly) como Blob.
 * Un `<img src>` cross-origin (web :3000 / API :4000) no es una fuente fiable
 * de autenticación, por eso se carga como blob. Devuelve null en 204 (sin recurso).
 * Quien lo use debe liberar el object URL con URL.revokeObjectURL.
 */
export async function fetchApiBlob(endpoint: string): Promise<Blob | null> {
  const normalized = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  assertSesionNegocio(normalized);
  const response = await fetch(`${API_URL}${normalized}`, { credentials: 'include' });
  manejar401(response.status, normalized, 'GET');
  if (response.status === 204) return null;
  if (!response.ok) throw new ApiError(await leerMensajeError(response), response.status);
  return response.blob();
}

/** Envía un FormData (multipart) autenticado; el navegador fija el boundary. */
export async function fetchApiForm<T>(
  endpoint: string,
  body: FormData,
  method: 'POST' | 'PUT' = 'PUT',
): Promise<T> {
  const normalized = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  assertSesionNegocio(normalized);
  const response = await fetch(`${API_URL}${normalized}`, {
    method,
    body,
    credentials: 'include',
  });
  if (!response.ok) {
    const overrideMessage = manejar401(response.status, normalized, method);
    throw new ApiError(overrideMessage ?? (await leerMensajeError(response)), response.status);
  }
  return response.json() as Promise<T>;
}

/**
 * Fetch SIN credenciales ni token de sesión, para endpoints públicos
 * (ej. /reservar, /activar). Evita que páginas públicas interfieran con
 * sesiones activas de staff/admin en el mismo navegador.
 */
export async function fetchPublic<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    },
    credentials: 'omit', // NO enviar cookies ni tokens
  });

  if (!response.ok) {
    let errorMessage = 'Error en la petición';
    try {
      const errorData = await response.json();
      errorMessage = errorData.message || errorMessage;
    } catch {
      // Ignorar si no es JSON
    }
    throw new ApiError(errorMessage, response.status);
  }

  return response.json() as Promise<T>;
}
