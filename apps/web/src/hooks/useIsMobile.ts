'use client';

import { useSyncExternalStore } from 'react';

const MOBILE_MEDIA_QUERY = '(max-width: 767px)';

function getMediaQueryList(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return null;
  }
  return window.matchMedia(MOBILE_MEDIA_QUERY);
}

function subscribeViewport(callback: () => void): () => void {
  const mq = getMediaQueryList();
  if (!mq) return () => {};

  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', callback);
    return () => mq.removeEventListener('change', callback);
  }
  if (typeof mq.addListener === 'function') {
    mq.addListener(callback);
    return () => mq.removeListener(callback);
  }
  return () => {};
}

function getIsMobileViewport(): boolean {
  return Boolean(getMediaQueryList()?.matches);
}

function getServerIsMobile(): boolean {
  return false;
}

/**
 * Detecta si el viewport actual corresponde a móvil (`< 768px`) usando `matchMedia`.
 * En SSR o entornos sin `matchMedia` retorna `false` para no alterar la vista de escritorio.
 */
export function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribeViewport,
    getIsMobileViewport,
    getServerIsMobile,
  );
}
