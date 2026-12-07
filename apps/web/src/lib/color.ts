import type { CSSProperties } from 'react';

export const DEFAULT_PRIMARY_COLOR = '#0f766e';
export const LIGHT_FOREGROUND = '#ffffff';
export const DARK_FOREGROUND = '#050507';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

/**
 * Parsea un color hexadecimal (#RGB o #RRGGBB, con o sin `#`).
 * Devuelve null si el formato no es válido.
 */
export function parseHexColor(input: string | null | undefined): RgbColor | null {
  if (!input) return null;
  const cleaned = input.trim().replace(/^#/, '');

  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    return { r, g, b };
  }

  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    return { r, g, b };
  }

  return null;
}

/**
 * Normaliza un color hex a `#rrggbb` en minúsculas. Devuelve null si no es válido.
 */
export function normalizeHex(input: string | null | undefined): string | null {
  const rgb = parseHexColor(input);
  if (!rgb) return null;
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`;
}

/**
 * Luminancia relativa WCAG 2.1 (0 = negro puro, 1 = blanco puro).
 */
export function getRelativeLuminance(hex: string): number {
  const rgb = parseHexColor(hex);
  if (!rgb) return 0;

  const linearize = (channel: number) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };

  const r = linearize(rgb.r);
  const g = linearize(rgb.g);
  const b = linearize(rgb.b);

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Relación de contraste WCAG 2.1 entre dos colores hex (1 a 21).
 */
export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Elige entre blanco (`#ffffff`) o casi negro (`#050507`) garantizando contraste WCAG AA (>= 4.5:1)
 * sobre cualquier color de fondo hexadecimal.
 */
export function getAccessibleForeground(backgroundHex: string): string {
  const normalized = normalizeHex(backgroundHex) ?? DEFAULT_PRIMARY_COLOR;
  const contrastWithWhite = getContrastRatio(normalized, LIGHT_FOREGROUND);
  const contrastWithDark = getContrastRatio(normalized, DARK_FOREGROUND);
  return contrastWithWhite >= contrastWithDark ? LIGHT_FOREGROUND : DARK_FOREGROUND;
}

/**
 * Mezcla linealmente dos colores hex en sRGB (`weightB` de 0 a 1).
 */
export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = parseHexColor(hexA) ?? parseHexColor(DEFAULT_PRIMARY_COLOR)!;
  const b = parseHexColor(hexB) ?? parseHexColor(LIGHT_FOREGROUND)!;
  const w = Math.max(0, Math.min(1, weightB));

  const mix = (c1: number, c2: number) => Math.round(c1 * (1 - w) + c2 * w);
  const toHex = (n: number) => n.toString(16).padStart(2, '0');

  return `#${toHex(mix(a.r, b.r))}${toHex(mix(a.g, b.g))}${toHex(mix(a.b, b.b))}`;
}

/**
 * Deriva un color de ring visible (contraste >= 3:1 sobre fondo blanco) a partir del color primario.
 * Si el primario ya tiene buen contraste, lo conserva; si es muy claro, lo oscurece hacia `#111827`.
 */
export function getAccessibleRingColor(primaryHex: string): string {
  const normalized = normalizeHex(primaryHex) ?? DEFAULT_PRIMARY_COLOR;
  if (getContrastRatio(normalized, '#ffffff') >= 3) {
    return normalized;
  }

  for (let step = 0.15; step <= 1; step += 0.1) {
    const candidate = mixHex(normalized, '#111827', step);
    if (getContrastRatio(candidate, '#ffffff') >= 3.2) {
      return candidate;
    }
  }

  return '#111827';
}

/**
 * Genera el fondo suave en hex claro (útil para inspecciones o entornos sin `color-mix`).
 */
export function getSoftAccentHex(primaryHex: string): string {
  const normalized = normalizeHex(primaryHex) ?? DEFAULT_PRIMARY_COLOR;
  return mixHex(normalized, '#ffffff', 0.91);
}

/**
 * Variables CSS inline para white-labeling de un tenant en `[tenantSlug]/layout.tsx`.
 * Preserva el mecanismo de CSS variables inline derivando `--primary-foreground` (AA),
 * `--ring`, `--primary-soft` y `--primary-border` (además de sus pares en `--sidebar-*`).
 */
export function getTenantThemeVars(colorPrimario: string | null | undefined): CSSProperties {
  const primary = normalizeHex(colorPrimario) ?? DEFAULT_PRIMARY_COLOR;
  const primaryForeground = getAccessibleForeground(primary);
  const ring = getAccessibleRingColor(primary);
  const primarySoft = `color-mix(in srgb, ${primary} 9%, var(--background))`;
  const primaryBorder = `color-mix(in srgb, ${primary} 28%, var(--border))`;

  const luminance = getRelativeLuminance(primary);
  const isVeryLight = luminance > 0.45;
  const isVeryDark = luminance < 0.04;

  const chart1 = primary;
  const chart2 = isVeryLight
    ? `color-mix(in srgb, ${primary} 62%, var(--foreground))`
    : `color-mix(in srgb, ${primary} 54%, var(--background))`;
  const chart3 = isVeryDark
    ? `color-mix(in srgb, ${primary} 34%, var(--background))`
    : isVeryLight
      ? `color-mix(in srgb, ${primary} 38%, var(--foreground))`
      : `color-mix(in srgb, ${primary} 70%, var(--foreground))`;
  const chart4 = isVeryLight
    ? `color-mix(in srgb, ${primary} 55%, var(--background))`
    : `color-mix(in srgb, ${primary} 28%, var(--background))`;
  const chart5 = isVeryDark
    ? `color-mix(in srgb, ${primary} 74%, var(--background))`
    : `color-mix(in srgb, ${primary} 42%, var(--muted-foreground))`;

  return {
    '--primary': primary,
    '--primary-foreground': primaryForeground,
    '--primary-soft': primarySoft,
    '--primary-border': primaryBorder,
    '--ring': ring,
    '--chart-1': chart1,
    '--chart-2': chart2,
    '--chart-3': chart3,
    '--chart-4': chart4,
    '--chart-5': chart5,
    '--sidebar-primary': primary,
    '--sidebar-primary-foreground': primaryForeground,
    '--sidebar-ring': ring,
  } as CSSProperties;
}
