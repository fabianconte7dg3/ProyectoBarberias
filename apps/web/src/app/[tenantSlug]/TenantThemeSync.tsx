'use client';

import { useEffect } from 'react';
import { getTenantThemeVars } from '@/lib/color';

/**
 * Sincroniza las variables CSS del tenant en `<html>` (`document.documentElement`)
 * para que portales montados en `document.body` (como Dialog, ConfirmDialog o Toast)
 * hereden `--primary` y `--ring` del negocio, y limpia los estilos al salir del tenant
 * (p. ej. al navegar a otro negocio o a `/super-admin`).
 */
export function TenantThemeSync({ colorPrimario }: { colorPrimario: string | null }) {
  useEffect(() => {
    const root = document.documentElement;
    const vars = getTenantThemeVars(colorPrimario) as Record<string, string>;
    const entries = Object.entries(vars);

    for (const [prop, value] of entries) {
      root.style.setProperty(prop, value);
    }

    return () => {
      for (const [prop] of entries) {
        root.style.removeProperty(prop);
      }
    };
  }, [colorPrimario]);

  return null;
}
