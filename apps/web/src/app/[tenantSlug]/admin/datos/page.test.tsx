import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import AdminDatosPage from './page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'vet-demo' }),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/vet-demo/admin/datos',
}));

vi.mock('@/hooks/useAdminAuth', () => ({
  useAdminAuth: () => ({ currentUser: { id: 'admin-1', nombreCompleto: 'Admin', rol: 'admin' } }),
}));

vi.mock('@/components/admin/AdminPageHeader', () => ({
  AdminPageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

const tenantDemo: TenantPublica = {
  nombreComercial: 'Veterinaria Demo',
  slug: 'vet-demo',
  telefonoNegocio: null,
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

describe('AdminDatosPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('habilita el botón de importación al pegar un CSV con el ratón sin teclear y no muestra backticks literales', () => {
    const { container } = render(
      <TenantProvider tenant={tenantDemo}>
        <AdminDatosPage />
      </TenantProvider>,
    );

    const submitBtn = screen.getByRole('button', { name: /Iniciar Importación de Clientes/i }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    const csvPegado = 'NombreCompleto,TelefonoWhatsApp\nAna,+50766001122';
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.paste(textarea, {
      clipboardData: {
        getData: () => csvPegado,
      },
    });

    expect(textarea.value).toBe(csvPegado);
    expect(submitBtn.disabled).toBe(false);
    expect(container.textContent).not.toContain('`OWASP CSV Injection`');
    expect(container.textContent).not.toContain('`aceptaMarketing`');
  });
});
