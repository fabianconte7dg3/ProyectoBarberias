import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { CarnetPublicoClient } from './CarnetPublicoClient';
import { metadata } from '@/app/[tenantSlug]/carnet/[token]/page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import { ApiError, fetchPublic } from '@/lib/api';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    fetchPublic: vi.fn(),
  };
});

const mockedFetchPublic = vi.mocked(fetchPublic);

const tenantVet: TenantPublica = {
  nombreComercial: 'Vet Patitas',
  slug: 'vet-patitas',
  telefonoNegocio: '60000000',
  colorPrimario: '#0f766e',
  logoUrl: null,
  industria: 'veterinaria',
  terminologiaEmpleado: 'Veterinario',
  terminologiaServicio: 'Consulta',
  terminologiaCliente: 'Dueño',
  configCamposPersonalizados: [],
  configWidgetsDestacados: [],
  killSwitchActivo: false,
};

describe('CarnetPublicoClient y metadata pública', () => {
  beforeEach(() => {
    mockedFetchPublic.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('exporta metadata con robots noindex/nofollow y referrer no-referrer', () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.referrer).toBe('no-referrer');
  });

  it('muestra datos de la mascota, próximas dosis destacadas, gráfica de peso, Reservar cita e Imprimir', async () => {
    const printMock = vi.fn();
    vi.stubGlobal('print', printMock);

    mockedFetchPublic.mockResolvedValueOnce({
      negocio: { nombre: 'Vet Patitas', telefono: '6000-0000' },
      mascota: {
        nombre: 'Luna',
        numeroExpediente: 7,
        especie: 'Gato',
        raza: 'Siamés',
        sexo: 'hembra',
        color: 'Crema',
        fechaNacimiento: '2024-06-01',
        microchip: 'MC-999',
      },
      registros: [
        {
          tipo: 'vacuna',
          fecha: '2026-11-15',
          nombre: 'Triple felina',
          lote: 'L-12',
          pesoLb: 9.5,
          temperaturaC: 38.2,
          proximaDosis: '2027-11-15',
          externo: false,
          profesional: 'Dra. Elena',
        },
        {
          tipo: 'desparasitacion',
          fecha: '2026-08-01',
          nombre: 'Fenbendazol',
          lote: null,
          pesoLb: 8.8,
          temperaturaC: null,
          proximaDosis: '2026-11-01',
          externo: true,
          profesional: null,
        },
      ],
    });

    render(
      <TenantProvider tenant={tenantVet}>
        <CarnetPublicoClient tenantSlug="vet-patitas" token="tok_valido_123" />
      </TenantProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Luna' })).toBeTruthy();
    expect(screen.getByText('EXP-0007')).toBeTruthy();
    expect(screen.getByText('Vet Patitas')).toBeTruthy();
    expect(screen.getByText('Próximas dosis')).toBeTruthy();
    expect(screen.getAllByText('Triple felina').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Fenbendazol').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Atendió: Dra. Elena')).toBeTruthy();
    expect(screen.getByText('Carnet previo / externo')).toBeTruthy();
    expect(screen.getByRole('img', { name: /Gráfica de evolución de peso \(2 mediciones\)/i })).toBeTruthy();

    const reservarLinks = screen.getAllByRole('link', { name: /Reservar cita/i });
    expect(reservarLinks[0].getAttribute('href')).toBe('/vet-patitas/reservar');

    fireEvent.click(screen.getByRole('button', { name: 'Imprimir' }));
    expect(printMock).toHaveBeenCalledTimes(1);
  });

  it('muestra la foto de la mascota con la URL pública cuando tieneFoto es true y huella si no', async () => {
    const base = {
      negocio: { nombre: 'Vet Patitas', telefono: null },
      registros: [],
    };
    const mascota = {
      nombre: 'Luna',
      numeroExpediente: 1,
      especie: null,
      raza: null,
      sexo: null,
      color: null,
      fechaNacimiento: null,
      microchip: null,
    };
    mockedFetchPublic.mockResolvedValueOnce({ ...base, mascota: { ...mascota, tieneFoto: true } });
    const { unmount } = render(
      <TenantProvider tenant={tenantVet}>
        <CarnetPublicoClient tenantSlug="vet-patitas" token="tok_valido_123" />
      </TenantProvider>,
    );
    const img = await screen.findByRole('img', { name: 'Foto de Luna' });
    expect(img.getAttribute('src')).toMatch(/\/carnet\/publico\/vet-patitas\/tok_valido_123\/foto$/);
    unmount();

    mockedFetchPublic.mockResolvedValueOnce({ ...base, mascota: { ...mascota, tieneFoto: false } });
    render(
      <TenantProvider tenant={tenantVet}>
        <CarnetPublicoClient tenantSlug="vet-patitas" token="tok_valido_123" />
      </TenantProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Luna' })).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Foto de Luna' })).toBeNull();
  });

  it('muestra mensaje amable si el enlace no sirve (404)', async () => {
    mockedFetchPublic.mockRejectedValueOnce(new ApiError('Carnet no encontrado.', 404));

    render(
      <TenantProvider tenant={tenantVet}>
        <CarnetPublicoClient tenantSlug="vet-patitas" token="invalido" />
      </TenantProvider>,
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Este enlace del carnet no está disponible',
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /Reservar cita en Vet Patitas/i }).getAttribute('href'),
    ).toBe('/vet-patitas/reservar');
  });

  it('el botón de reservar en token inválido permite ajuste de línea para no cortarse en 360px con nombres largos', async () => {
    mockedFetchPublic.mockRejectedValueOnce(new ApiError('Carnet no encontrado.', 404));

    render(
      <TenantProvider
        tenant={{
          ...tenantVet,
          nombreComercial: 'Clínica Veterinaria Huellitas Felices Internacional',
        }}
      >
        <CarnetPublicoClient tenantSlug="vet-patitas" token="invalido" />
      </TenantProvider>,
    );

    const link = await screen.findByRole('link', {
      name: /Reservar cita en Clínica Veterinaria Huellitas Felices Internacional/i,
    });
    expect(link.className).toContain('whitespace-normal');
    expect(link.className).toContain('max-w-full');
    expect(link.className).toContain('h-auto');
  });

  it('distingue 429/red con botón Reintentar y oculta menciones veterinarias o reserva en negocios no veterinarios', async () => {
    mockedFetchPublic
      .mockRejectedValueOnce(new ApiError('Rate limit', 429))
      .mockRejectedValueOnce(new ApiError('Carnet no encontrado.', 404));

    const tenantBarberia: TenantPublica = {
      ...tenantVet,
      nombreComercial: 'Barbería Clásica',
      slug: 'barberia-clasica',
      industria: 'barberia',
    };

    render(
      <TenantProvider tenant={tenantBarberia}>
        <CarnetPublicoClient tenantSlug="barberia-clasica" token="tok_test" />
      </TenantProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'No se pudo cargar el carnet' })).toBeTruthy();
    const retryBtn = screen.getByRole('button', { name: /Reintentar/i });
    fireEvent.click(retryBtn);

    expect(
      await screen.findByRole('heading', {
        name: 'Este enlace del carnet no está disponible',
      }),
    ).toBeTruthy();
    expect(screen.queryByText(/veterinaria/i)).toBeNull();
    expect(screen.queryByRole('link', { name: /Reservar cita/i })).toBeNull();
  });

  it('muestra iniciales de respaldo si el logo del negocio falla al cargar', async () => {
    mockedFetchPublic.mockResolvedValueOnce({
      negocio: { nombre: 'Vet Patitas', telefono: null },
      mascota: {
        nombre: 'Luna',
        numeroExpediente: 2,
        especie: 'Gato',
        raza: null,
        sexo: null,
        color: null,
        fechaNacimiento: null,
        microchip: null,
      },
      registros: [],
    });

    render(
      <TenantProvider tenant={{ ...tenantVet, logoUrl: 'https://broken.example/logo.png' }}>
        <CarnetPublicoClient tenantSlug="vet-patitas" token="tok_logo" />
      </TenantProvider>,
    );

    const img = await screen.findByRole('img', { name: 'Vet Patitas' });
    fireEvent.error(img);
    expect(screen.getByText('VP')).toBeTruthy();
  });
});
