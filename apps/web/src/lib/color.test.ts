import { describe, it, expect } from 'vitest';
import {
  DARK_FOREGROUND,
  DEFAULT_PRIMARY_COLOR,
  LIGHT_FOREGROUND,
  getAccessibleForeground,
  getAccessibleRingColor,
  getContrastRatio,
  getSoftAccentHex,
  getTenantThemeVars,
  normalizeHex,
} from './color';

describe('color utilities y contraste WCAG AA', () => {
  it('normaliza colores hex cortos, largos y sin numeral, y descarta inválidos', () => {
    expect(normalizeHex('#0F766E')).toBe('#0f766e');
    expect(normalizeHex('abc')).toBe('#aabbcc');
    expect(normalizeHex(' #Ff0 ')).toBe('#ffff00');
    expect(normalizeHex('')).toBeNull();
    expect(normalizeHex(null)).toBeNull();
    expect(normalizeHex('rojo')).toBeNull();
    expect(normalizeHex('#12345')).toBeNull();
  });

  it('calcula relación de contraste WCAG 2.1 exacta', () => {
    expect(getContrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 2);
    expect(getContrastRatio('#0f766e', '#0f766e')).toBeCloseTo(1, 5);
    expect(getContrastRatio('#0f766e', '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('elige blanco o casi negro garantizando contraste AA (>= 4.5:1) para cualquier acento', () => {
    const samples = [
      '#0f766e',
      '#b0004a',
      '#111827',
      '#000000',
      '#ffffff',
      '#facc15',
      '#fde047',
      '#38bdf8',
      '#a3e635',
      '#fb923c',
      '#7c3aed',
      '#e5e7eb',
    ];

    for (const bg of samples) {
      const fg = getAccessibleForeground(bg);
      expect([LIGHT_FOREGROUND, DARK_FOREGROUND]).toContain(fg);
      expect(getContrastRatio(bg, fg)).toBeGreaterThanOrEqual(4.5);
    }

    expect(getAccessibleForeground('#0f766e')).toBe(LIGHT_FOREGROUND);
    expect(getAccessibleForeground('#facc15')).toBe(DARK_FOREGROUND);
    expect(getAccessibleForeground('#ffffff')).toBe(DARK_FOREGROUND);
  });

  it('deriva un ring legible (>= 3:1 sobre blanco) incluso para colores primarios muy claros', () => {
    expect(getAccessibleRingColor('#0f766e')).toBe('#0f766e');
    const lightRing = getAccessibleRingColor('#fef08a');
    expect(getContrastRatio(lightRing, '#ffffff')).toBeGreaterThanOrEqual(3);
    const whiteRing = getAccessibleRingColor('#ffffff');
    expect(getContrastRatio(whiteRing, '#ffffff')).toBeGreaterThanOrEqual(3);
  });

  it('genera variables CSS completas para white-labeling con fallback seguro', () => {
    const fallbackVars = getTenantThemeVars(null) as Record<string, string>;
    expect(fallbackVars['--primary']).toBe(DEFAULT_PRIMARY_COLOR);
    expect(fallbackVars['--primary-foreground']).toBe(LIGHT_FOREGROUND);
    expect(fallbackVars['--ring']).toBe(DEFAULT_PRIMARY_COLOR);
    expect(fallbackVars['--primary-soft']).toContain('color-mix');

    const yellowVars = getTenantThemeVars('#facc15') as Record<string, string>;
    expect(yellowVars['--primary']).toBe('#facc15');
    expect(yellowVars['--primary-foreground']).toBe(DARK_FOREGROUND);
    expect(yellowVars['--sidebar-primary']).toBe('#facc15');
    expect(yellowVars['--sidebar-primary-foreground']).toBe(DARK_FOREGROUND);
    expect(getContrastRatio(yellowVars['--ring'], '#ffffff')).toBeGreaterThanOrEqual(3);

    // Las series de gráficas derivan del color primario del negocio y son distintas entre sí
    const customVars = getTenantThemeVars('#be123c') as Record<string, string>;
    const charts = [
      customVars['--chart-1'],
      customVars['--chart-2'],
      customVars['--chart-3'],
      customVars['--chart-4'],
      customVars['--chart-5'],
    ];
    expect(charts[0]).toBe('#be123c');
    charts.slice(1).forEach((c) => expect(c).toContain('#be123c'));
    expect(new Set(charts).size).toBe(5);

    const darkVars = getTenantThemeVars('#111827') as Record<string, string>;
    expect(
      new Set([
        darkVars['--chart-1'],
        darkVars['--chart-2'],
        darkVars['--chart-3'],
        darkVars['--chart-4'],
        darkVars['--chart-5'],
      ]).size,
    ).toBe(5);

    expect(getSoftAccentHex('#0f766e')).toMatch(/^#[0-9a-f]{6}$/);
  });
});
