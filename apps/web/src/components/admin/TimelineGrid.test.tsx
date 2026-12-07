import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { TimelineGrid } from './TimelineGrid';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';
import type { CitaAgenda } from './CitaCard';

const tenantDemo: TenantPublica = {
  nombreComercial: 'Barbería Demo',
  slug: 'barberia-demo',
  telefonoNegocio: null,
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

function makeCita(id: string, estado: CitaAgenda['estado'], precio: number): CitaAgenda {
  const base = new Date();
  base.setHours(10, 0, 0, 0);
  const fin = new Date(base.getTime() + 30 * 60_000);
  return {
    id,
    inicioEstimado: base.toISOString(),
    finEstimado: fin.toISOString(),
    estado,
    origen: 'manual',
    empleadoId: 'emp-1',
    empleadoNombre: 'Carlos',
    clienteId: `cli-${id}`,
    clienteNombre: `Cliente ${id}`,
    clienteTelefono: '60000001',
    servicioId: 'srv-1',
    servicioNombre: 'Corte',
    servicioPrecio: precio,
    servicioDuracion: 30,
  };
}

describe('TimelineGrid', () => {
  afterEach(() => {
    cleanup();
  });

  it('excluye cancelada y ausente_strike del total estimado por empleado', () => {
    render(
      <TenantProvider tenant={tenantDemo}>
        <TimelineGrid
          empleados={[{ id: 'emp-1', nombreCompleto: 'Carlos', rol: 'empleado' }]}
          citas={[
            makeCita('1', 'completada', 30),
            makeCita('2', 'cancelada', 20),
            makeCita('3', 'ausente_strike', 25),
          ]}
          selectedDate={new Date()}
          currentUserId="admin-1"
          currentUserRole="admin"
          onStatusChange={() => {}}
        />
      </TenantProvider>,
    );

    expect(screen.queryByText(/3 citas · \$30\.00/)).not.toBeNull();
  });

  it('con 4 empleados mantiene cabecera apilada con ancho mínimo por columna y badge Tú sin solaparse', () => {
    const { container } = render(
      <TenantProvider tenant={tenantDemo}>
        <TimelineGrid
          empleados={[
            { id: 'emp-1', nombreCompleto: 'Dra. Ana Sofía Morales', rol: 'admin' },
            { id: 'emp-2', nombreCompleto: 'Dr. Carlos Mendoza', rol: 'empleado' },
            { id: 'emp-3', nombreCompleto: 'Dra. Valeria Ruiz', rol: 'empleado' },
            { id: 'emp-4', nombreCompleto: 'Dr. Mateo Herrera', rol: 'empleado' },
          ]}
          citas={[]}
          selectedDate={new Date()}
          currentUserId="emp-1"
          currentUserRole="admin"
          onStatusChange={() => {}}
        />
      </TenantProvider>,
    );

    const gridWrapper = container.querySelector('[style*="min-width"]') as HTMLElement | null;
    expect(gridWrapper).not.toBeNull();
    expect(parseInt(gridWrapper!.style.minWidth, 10)).toBeGreaterThanOrEqual(912);

    const nombre = screen.getByText('Dra. Ana Sofía Morales');
    const badgeTu = screen.getByText('Tú');
    expect(badgeTu.className).toContain('shrink-0');
    expect(nombre.className).toContain('truncate');
    expect(nombre.parentElement?.className).toContain('min-w-0');
    // El contador de citas vive fuera del row de Avatar+Nombre+Tú
    const contadores = screen.getAllByText('0 citas · $0.00');
    expect(contadores).toHaveLength(4);
    expect(nombre.parentElement?.contains(contadores[0])).toBe(false);
  });
});
