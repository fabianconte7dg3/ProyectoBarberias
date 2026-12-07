import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import NotFound from './not-found';
import RootError from './error';
import TenantError from './[tenantSlug]/error';

describe('Páginas not-found y error en español', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('NotFound muestra mensaje amable en español y enlace para volver al inicio', () => {
    render(<NotFound />);

    expect(screen.getByText('No encontramos esta página')).toBeTruthy();
    const link = screen.getByRole('link', { name: /Volver al inicio/i });
    expect(link.getAttribute('href')).toBe('/');
  });

  it('RootError muestra mensaje en español y ejecuta retry al pulsar Reintentar', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const retry = vi.fn();

    render(<RootError error={new Error('API caída')} retry={retry} />);

    expect(screen.getByText('Algo salió mal')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/i }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(consoleSpy).toHaveBeenCalled();
  });

  it('TenantError muestra mensaje en español y ejecuta retry al pulsar Reintentar', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const retry = vi.fn();

    render(<TenantError error={new Error('Fallo temporal')} retry={retry} />);

    expect(screen.getByText('Algo salió mal')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/i }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
