import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { useIsMobile } from './useIsMobile';

function Probe() {
  const isMobile = useIsMobile();
  return <span data-testid="viewport">{isMobile ? 'mobile' : 'desktop'}</span>;
}

describe('useIsMobile', () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
  });

  it('retorna false cuando matchMedia no está disponible', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: undefined,
    });

    render(<Probe />);
    expect(screen.getByTestId('viewport').textContent).toBe('desktop');
  });

  it('detecta viewport móvil (< 768px) y responde a cambios de media query', () => {
    let matches = true;
    const listeners = new Set<() => void>();

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        get matches() {
          return matches;
        },
        media: query,
        onchange: null,
        addEventListener: (_event: string, cb: () => void) => listeners.add(cb),
        removeEventListener: (_event: string, cb: () => void) => listeners.delete(cb),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    render(<Probe />);
    expect(screen.getByTestId('viewport').textContent).toBe('mobile');

    act(() => {
      matches = false;
      listeners.forEach((cb) => cb());
    });

    expect(screen.getByTestId('viewport').textContent).toBe('desktop');
  });
});
