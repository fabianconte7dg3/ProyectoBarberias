import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { BookingSidebarSummary } from './BookingSidebarSummary';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';

const tenantVeterinaria: TenantPublica = {
  nombreComercial: 'Veterinaria Demo',
  slug: 'vet-demo',
  telefonoNegocio: null,
  colorPrimario: null,
  logoUrl: null,
  industria: 'veterinaria',
  terminologiaEmpleado: 'Veterinaria',
  terminologiaServicio: 'Consulta',
  terminologiaCliente: 'Dueño de mascota',
  configCamposPersonalizados: [],
  configWidgetsDestacados: [],
  killSwitchActivo: false,
};

describe('BookingSidebarSummary', () => {
  afterEach(() => cleanup());

  it('redacta textos neutros al género para terminologiaServicio y terminologiaEmpleado femeninos', () => {
    render(
      <TenantProvider tenant={tenantVeterinaria}>
        <BookingSidebarSummary />
      </TenantProvider>,
    );

    expect(screen.queryByText('Elige tu consulta...')).not.toBeNull();
    expect(screen.queryByText('Elige tu veterinaria...')).not.toBeNull();
    expect(screen.queryByText(/un consulta/i)).toBeNull();
    expect(screen.queryByText(/un veterinaria/i)).toBeNull();
  });
});
