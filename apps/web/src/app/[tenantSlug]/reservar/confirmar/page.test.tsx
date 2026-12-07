import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import ConfirmarReservaPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { useBookingStore } from '@/lib/store';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), back: vi.fn() }),
  useParams: () => ({ tenantSlug: 'veterinaria-piloto' }),
  useSearchParams: () => new URLSearchParams(),
}));

const tenantVet: TenantPublica = {
  nombreComercial: 'Vet Piloto',
  slug: 'veterinaria-piloto',
  telefonoNegocio: '61234567',
  colorPrimario: null,
  logoUrl: null,
  industria: 'veterinaria',
  terminologiaEmpleado: 'Veterinario',
  terminologiaServicio: 'Consulta',
  terminologiaCliente: 'Dueño de mascota',
  configCamposPersonalizados: [],
  configWidgetsDestacados: [],
  killSwitchActivo: false,
};

describe('ConfirmarReservaPage - validación de motivo y datos', () => {
  beforeEach(() => {
    useBookingStore.setState({
      servicioId: 'srv-1',
      comboId: undefined,
      empleadoId: 'emp-1',
      itemNombre: 'Consulta',
      itemPrecio: '25.00',
      duracionMinutos: 30,
      empleadoNombre: 'Dr. Vet',
      fecha: '2099-06-15',
      hora: '10:00',
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('limita motivo a 2000 caracteres y muestra error si se excede o queda vacío al salir', () => {
    render(
      <TenantProvider tenant={tenantVet}>
        <ConfirmarReservaPage />
      </TenantProvider>,
    );

    const textarea = screen.getByLabelText(/Motivo de la visita/i) as HTMLTextAreaElement;
    expect(textarea.maxLength).toBe(2000);

    fireEvent.blur(textarea);
    expect(screen.getByText(/Indica el motivo de la visita/i)).toBeTruthy();

    fireEvent.change(textarea, { target: { value: 'a'.repeat(2001) } });
    expect(screen.getByText(/no puede superar los 2000 caracteres/i)).toBeTruthy();
  });
});
