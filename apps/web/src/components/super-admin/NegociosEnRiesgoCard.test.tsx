import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import NegociosEnRiesgoCard from './NegociosEnRiesgoCard';
import { fetchApi } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  fetchApi: vi.fn(),
}));

const mockedFetchApi = vi.mocked(fetchApi);

describe('NegociosEnRiesgoCard', () => {
  beforeEach(() => {
    mockedFetchApi.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('muestra todos los planes reales existentes (independiente, basico, pro, premium) en vez de "0 Básico · 0 Premium"', async () => {
    mockedFetchApi.mockResolvedValueOnce({
      nuevasMes: 4,
      nuevasSemana: 2,
      canceladasMes: 1,
      barberiasBasico: 1,
      barberiasPremium: 0,
      distribucionPlanes: [
        { planId: 'independiente', nombre: 'Plan Individual (1 Empleado)', cantidad: 2 },
        { planId: 'basico', nombre: 'Plan Starter (1 a 3 Empleados)', cantidad: 1 },
        { planId: 'pro', nombre: 'Plan Pro (4 a 8 Empleados)', cantidad: 3 },
        { planId: 'premium', nombre: 'Plan Elite (9+ Empleados)', cantidad: 0 },
      ],
      barberiasEnRiesgo: [],
    });

    const { container } = render(<NegociosEnRiesgoCard />);

    await waitFor(() => {
      expect(screen.getByText('6 activos')).toBeTruthy();
    });

    expect(screen.queryByText(/0 Básico · 0 Premium/)).toBeNull();
    expect(screen.getByText('Individual')).toBeTruthy();
    expect(screen.getByText('Starter')).toBeTruthy();
    expect(screen.getByText('Pro')).toBeTruthy();
    expect(screen.getByText('Elite')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();

    expect(container.querySelector('[title="Plan Individual (1 Empleado): 2"]')).not.toBeNull();
    expect(container.querySelector('[title="Plan Pro (4 a 8 Empleados): 3"]')).not.toBeNull();
  });
});
