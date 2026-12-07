import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { TenantThemeSync } from './TenantThemeSync';

describe('TenantThemeSync', () => {
  afterEach(() => {
    cleanup();
    document.documentElement.removeAttribute('style');
  });

  it('aplica el color del negocio en document.documentElement para portales y lo limpia al desmontar', () => {
    const { unmount } = render(<TenantThemeSync colorPrimario="#be123c" />);

    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#be123c');
    expect(document.documentElement.style.getPropertyValue('--ring')).toBe('#be123c');

    // Simula salir del negocio (p. ej. navegar a /super-admin)
    unmount();

    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--ring')).toBe('');
  });

  it('actualiza al cambiar de negocio sin dejar el color anterior pegado', () => {
    const { rerender } = render(<TenantThemeSync colorPrimario="#be123c" />);
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#be123c');

    rerender(<TenantThemeSync colorPrimario={null} />);
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#0f766e');
  });
});
