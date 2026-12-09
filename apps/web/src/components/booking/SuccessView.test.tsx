import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { SuccessView, normalizarTelefonoWhatsApp } from './SuccessView';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';

function makeTenant(telefonoNegocio: string | null): TenantPublica {
  return {
    nombreComercial: 'Barbería El Patio',
    slug: 'el-patio',
    telefonoNegocio,
    colorPrimario: null,
    logoUrl: null,
    industria: 'barberia',
    terminologiaEmpleado: 'Barbero',
    terminologiaServicio: 'Servicio',
    terminologiaCliente: 'Cliente',
    configCamposPersonalizados: [],
    configWidgetsDestacados: [],
    killSwitchActivo: false,
  };
}

describe('normalizarTelefonoWhatsApp', () => {
  it('agrega prefijo 507 a números panameños de 8 dígitos y limpia caracteres no numéricos', () => {
    expect(normalizarTelefonoWhatsApp('61234567')).toBe('50761234567');
    expect(normalizarTelefonoWhatsApp('6123-4567')).toBe('50761234567');
    expect(normalizarTelefonoWhatsApp(' 6123 4567 ')).toBe('50761234567');
  });

  it('conserva el código de país cuando ya viene incluido y limpia símbolos', () => {
    expect(normalizarTelefonoWhatsApp('+507 6999-8877')).toBe('50769998877');
    expect(normalizarTelefonoWhatsApp('(507) 6999 8877')).toBe('50769998877');
    expect(normalizarTelefonoWhatsApp('+1 305 555 1234')).toBe('13055551234');
  });

  it('devuelve null cuando no hay dígitos válidos', () => {
    expect(normalizarTelefonoWhatsApp(null)).toBeNull();
    expect(normalizarTelefonoWhatsApp(undefined)).toBeNull();
    expect(normalizarTelefonoWhatsApp('')).toBeNull();
    expect(normalizarTelefonoWhatsApp('   ')).toBeNull();
    expect(normalizarTelefonoWhatsApp('---')).toBeNull();
  });
});

const reserva = {
  fecha: '2099-06-15',
  hora: '14:30',
  servicioNombre: 'Combo corte y barba',
  precio: '20.00',
  empleadoNombre: 'Carlos',
  pacienteNombre: null,
};

describe('SuccessView', () => {
  afterEach(() => {
    cleanup();
  });

  it('usa el telefonoNegocio del tenant normalizado con prefijo 507 para el enlace wa.me', () => {
    render(
      <TenantProvider tenant={makeTenant('6555-1234')}>
        <SuccessView tenantSlug="el-patio" />
      </TenantProvider>,
    );

    const link = screen.getByRole('link', { name: /Avisar por WhatsApp/i });
    const href = link.getAttribute('href') ?? '';
    expect(href).toMatch(/^https:\/\/wa\.me\/50765551234\?text=/);
  });

  it('mantiene el número cuando ya incluye +507', () => {
    render(
      <TenantProvider tenant={makeTenant('+507 6777 8888')}>
        <SuccessView tenantSlug="el-patio" />
      </TenantProvider>,
    );

    const link = screen.getByRole('link', { name: /Avisar por WhatsApp/i });
    const href = link.getAttribute('href') ?? '';
    expect(href).toMatch(/^https:\/\/wa\.me\/50767778888\?text=/);
  });

  it('oculta el botón de WhatsApp si el negocio no tiene teléfono configurado', () => {
    render(
      <TenantProvider tenant={makeTenant(null)}>
        <SuccessView tenantSlug="el-patio" />
      </TenantProvider>,
    );

    expect(screen.queryByRole('link', { name: /Avisar por WhatsApp/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /Volver al Inicio/i })).not.toBeNull();
  });

  it('oculta el botón de WhatsApp si el teléfono está vacío', () => {
    render(
      <TenantProvider tenant={makeTenant('   ')}>
        <SuccessView tenantSlug="el-patio" />
      </TenantProvider>,
    );

    expect(screen.queryByRole('link', { name: /Avisar por WhatsApp/i })).toBeNull();
  });

  it('muestra el nombre de la mascota o paciente cuando se pasa pacienteNombre', () => {
    const { rerender } = render(
      <TenantProvider tenant={{ ...makeTenant(null), industria: 'veterinaria' }}>
        <SuccessView tenantSlug="vet-piloto" reserva={{ ...reserva, pacienteNombre: 'Firulais' }} />
      </TenantProvider>,
    );

    expect(screen.getByText(/Mascota:/i)).toBeTruthy();
    expect(screen.getByText('Firulais')).toBeTruthy();

    rerender(
      <TenantProvider tenant={{ ...makeTenant(null), industria: 'clinica_medica' }}>
        <SuccessView tenantSlug="clinica" reserva={{ ...reserva, pacienteNombre: 'Sofía Ruiz' }} />
      </TenantProvider>,
    );

    expect(screen.getByText(/Paciente:/i)).toBeTruthy();
    expect(screen.getByText('Sofía Ruiz')).toBeTruthy();
  });

  it('muestra día de la semana, fecha, hora, servicio y quién atiende con el término del negocio', () => {
    render(
      <TenantProvider tenant={{ ...makeTenant(null), terminologiaEmpleado: 'Estilista' }}>
        <SuccessView tenantSlug="el-patio" reserva={reserva} />
      </TenantProvider>,
    );

    expect(screen.getByText('lunes 15 de junio')).toBeTruthy();
    expect(screen.getByText('02:30 PM')).toBeTruthy();
    expect(screen.getByText('Combo corte y barba')).toBeTruthy();
    expect(screen.getByText('Carlos')).toBeTruthy();
    expect(screen.getByText('Estilista')).toBeTruthy();
    expect(screen.queryByText('Barbero')).toBeNull();
  });
});
