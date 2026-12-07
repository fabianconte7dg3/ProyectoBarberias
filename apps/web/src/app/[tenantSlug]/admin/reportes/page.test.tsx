import React from 'react';
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import AdminReportesPage from './page';
import AdminDashboardRedirectPage from '../dashboard/page';
import AdminFinanzasRedirectPage from '../finanzas/page';
import { TenantProvider, type TenantPublica } from '@/lib/tenant-context';

const mockPush = vi.fn();
const mockReplace = vi.fn();
let mockTabQuery: string | null = null;
let mockAuthState = {
  currentUser: { id: 'admin-1', nombreCompleto: 'Admin QA', rol: 'admin' },
  isChecking: false,
  isAuthorized: true,
};

vi.mock('next/navigation', () => ({
  useParams: () => ({ tenantSlug: 'qa-test' }),
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useSearchParams: () => ({
    get: (k: string) => (k === 'tab' ? mockTabQuery : null),
  }),
}));

vi.mock('@/hooks/useAdminAuth', () => ({
  useAdminAuth: () => mockAuthState,
}));

vi.mock('@/components/admin/AdminPageHeader', () => ({
  AdminPageHeader: ({
    title,
    description,
    children,
  }: {
    title: string;
    description?: string;
    children?: React.ReactNode;
  }) => (
    <header>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
      <div>{children}</div>
    </header>
  ),
}));

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AreaChart: () => <div data-testid="area-chart" />,
  BarChart: () => <div data-testid="bar-chart" />,
  PieChart: () => <div data-testid="pie-chart" />,
  Area: () => null,
  Bar: () => null,
  Pie: () => null,
  Cell: () => null,
  Legend: () => null,
  Tooltip: () => null,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

const mockFetchApi = vi.fn();
vi.mock('@/lib/api', () => ({
  fetchApi: (...args: unknown[]) => mockFetchApi(...args),
}));

const tenantDemo: TenantPublica = {
  nombreComercial: 'QA Barber',
  slug: 'qa-test',
  telefonoNegocio: null,
  colorPrimario: null,
  logoUrl: null,
  industria: 'barberia',
  terminologiaEmpleado: 'Barbero',
  terminologiaServicio: 'Servicio',
  terminologiaCliente: 'Cliente',
  configCamposPersonalizados: [],
  configWidgetsDestacados: ['produccion_empleado', 'top_servicios'],
  killSwitchActivo: false,
};

const sampleReportData = {
  rangoFechas: { desde: '2026-11-07', hasta: '2026-12-07' },
  ingresosTotales: 154,
  ingresosServicios: 100,
  ingresosProductos: 54,
  totalTransacciones: 7,
  desgloseMetodosPago: { efectivo: 129, yappy: 0, mixto: 25 },
  tendenciaDiaria: [{ fecha: '2026-12-07', label: '7 Dic', servicios: 100, productos: 54, total: 154 }],
  topServicios: [{ servicioId: 's1', nombre: 'Corte QA', totalCitas: 2, totalRecaudado: 40 }],
  topProductos: [{ productoId: 'p1', nombre: 'Cera QA', totalVendidos: 2, totalRecaudado: 54 }],
  comparativaProductosStock: [
    { productoId: 'p1', nombre: 'Cera QA', unidadesVendidas: 2, stockActual: 8, stockMinimo: 2, totalRecaudado: 54 },
  ],
  productosStockBajoCount: 1,
  rendimientoEmpleados: [
    {
      empleadoId: 'e1',
      nombreCompleto: 'Mateo Silva',
      porcentajeComision: 50,
      porcentajeComisionProducto: 10,
      totalCitas: 4,
      facturadoServicios: 100,
      facturadoProductos: 54,
      totalFacturado: 154,
      comisionTotal: 55.4,
      propinaTotal: 10,
    },
  ],
  clientesStrikes: [{ id: 'c1', nombreCompleto: 'Carlos', telefonoWhatsapp: '+50760000001', strikesCount: 2 }],
};

describe('AdminReportesPage y redirecciones', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTabQuery = null;
    mockAuthState = {
      currentUser: { id: 'admin-1', nombreCompleto: 'Admin QA', rol: 'admin' },
      isChecking: false,
      isAuthorized: true,
    };
    mockFetchApi.mockResolvedValue(sampleReportData);
  });

  afterEach(() => {
    cleanup();
  });

  it('no solicita datos hasta que canRender sea true', () => {
    mockAuthState = {
      currentUser: null as unknown as { id: string; nombreCompleto: string; rol: string },
      isChecking: true,
      isAuthorized: false,
    };

    render(
      <TenantProvider tenant={tenantDemo}>
        <AdminReportesPage />
      </TenantProvider>,
    );

    expect(mockFetchApi).not.toHaveBeenCalled();
    expect(screen.getByText('Verificando sesión...')).toBeTruthy();
  });

  it('muestra finanzas, widgets, exportación y permite navegar entre todas las pestañas con un único selector de período', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    render(
      <TenantProvider tenant={tenantDemo}>
        <AdminReportesPage />
      </TenantProvider>,
    );

    await waitFor(() => {
      expect(mockFetchApi).toHaveBeenCalledTimes(1);
    });
    expect(mockFetchApi.mock.calls[0][0]).toMatch(/^\/reportes\/dashboard\?desde=\d{4}-\d{2}-\d{2}&hasta=\d{4}-\d{2}-\d{2}$/);

    // Métricas de Finanzas
    expect((await screen.findAllByText('$154.00')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByText('$22.00')).toBeTruthy();
    expect(screen.getByText('$129.00')).toBeTruthy();
    expect(screen.getByText('$25.00')).toBeTruthy();

    // Alerta de stock bajo y widgets destacados
    expect(screen.getByText(/Stock bajo en inventario/i)).toBeTruthy();
    expect(screen.getByText('Top Barberos')).toBeTruthy();
    expect(screen.getByText('Top Servicios')).toBeTruthy();

    // Desplegable de período alineado a la izquierda en móvil para evitar recorte
    const periodoBtn = screen.getByRole('button', { name: /Últimos 30 días/i });
    fireEvent.click(periodoBtn);
    const listbox = screen.getByRole('listbox', { name: /Seleccionar período/i });
    expect(listbox.className).toContain('left-0');
    expect(listbox.className).toContain('md:left-auto');
    expect(listbox.className).toContain('md:right-0');
    fireEvent.click(periodoBtn);

    // Exportación CSV
    fireEvent.click(screen.getByRole('button', { name: /Exportar reporte/i }));
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(String(openSpy.mock.calls[0][0])).toContain('/datos/exportar/transacciones?desde=');
    openSpy.mockRestore();

    // Pestaña Servicios y Productos
    fireEvent.click(screen.getByRole('tab', { name: /Servicios y Productos/i }));
    expect(await screen.findByText('2 citas')).toBeTruthy();

    // Pestaña Rendimiento de Staff
    fireEvent.click(screen.getByRole('tab', { name: /Rendimiento de Staff/i }));
    expect(await screen.findByText('$55.40')).toBeTruthy();

    // Pestaña Riesgo CRM e Inventario
    fireEvent.click(screen.getByRole('tab', { name: /Riesgo CRM e Inventario/i }));
    expect(await screen.findByText('Carlos')).toBeTruthy();
    expect(screen.getByText('2 strikes')).toBeTruthy();
  });

  it('usa el ícono de la industria en widgets, pestaña y tarjetas sin mostrar tijeras en clínica/veterinaria', async () => {
    const tenantClinica: TenantPublica = {
      ...tenantDemo,
      nombreComercial: 'Clínica Norte',
      industria: 'clinica_medica',
      terminologiaEmpleado: 'Doctor',
      terminologiaServicio: 'Consulta',
      terminologiaCliente: 'Paciente',
    };
    mockFetchApi.mockResolvedValueOnce({
      ...sampleReportData,
      topServicios: [],
    });

    const { container } = render(
      <TenantProvider tenant={tenantClinica}>
        <AdminReportesPage />
      </TenantProvider>,
    );

    expect(await screen.findByText('Top Consultas')).toBeTruthy();
    expect(container.querySelector('.lucide-scissors')).toBeNull();
    expect(container.querySelectorAll('.lucide-stethoscope').length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole('tab', { name: /Consultas y Productos/i }));
    expect(await screen.findByText('Consultas con mayor demanda')).toBeTruthy();
    expect(screen.getByText('Sin consultas registrados')).toBeTruthy();
    expect(container.querySelector('.lucide-scissors')).toBeNull();
    expect(container.querySelectorAll('.lucide-stethoscope').length).toBeGreaterThanOrEqual(3);
  });

  it('redirecciona /dashboard y /finanzas hacia /reportes respetando tab', () => {
    render(<AdminDashboardRedirectPage />);
    expect(mockReplace).toHaveBeenCalledWith('/qa-test/admin/reportes');

    mockReplace.mockClear();
    render(<AdminFinanzasRedirectPage />);
    expect(mockReplace).toHaveBeenCalledWith('/qa-test/admin/reportes?tab=finanzas');
  });
});
