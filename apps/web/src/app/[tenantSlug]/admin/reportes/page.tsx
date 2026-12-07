'use client';

import React, { Suspense, useEffect, useState, useRef } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import {
  Users, RefreshCw, Calendar, Award, ChevronDown, Check, ShoppingBag,
  Package, ShieldAlert, Layers, Download, DollarSign, QrCode, CreditCard, Receipt,
  PieChart as PieChartIcon, BarChart3, Wallet,
} from 'lucide-react';
import { IndustryIcon } from '@/components/shared/IndustryIcon';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { format, startOfMonth, endOfMonth, subDays, startOfYear, subMonths } from 'date-fns';
import { useTenant } from '@/lib/tenant-context';
import {
  ResponsiveContainer, PieChart, Pie, Cell, Legend, Tooltip, BarChart, Bar,
  CartesianGrid, XAxis, YAxis, AreaChart, Area,
} from 'recharts';
import { WIDGET_REGISTRY } from '@/components/admin/dashboard-widgets';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardAction, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { StatCard } from '@/components/ui/stat-card';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';

interface RendimientoEmpleado {
  empleadoId: string;
  nombreCompleto: string;
  porcentajeComision: number;
  porcentajeComisionProducto?: number;
  totalCitas: number;
  facturadoServicios?: number;
  facturadoProductos?: number;
  totalFacturado: number;
  comisionTotal: number;
  propinaTotal: number;
}

interface TopServicio {
  servicioId: string;
  nombre: string;
  totalCitas: number;
  totalRecaudado: number;
}

interface TopProducto {
  productoId: string;
  nombre: string;
  totalVendidos: number;
  totalRecaudado: number;
}

interface ComparativaProductoStock {
  productoId: string;
  nombre: string;
  unidadesVendidas: number;
  stockActual: number;
  stockMinimo: number;
  totalRecaudado: number;
}

interface PuntoTendenciaDiaria {
  fecha: string;
  label: string;
  servicios: number;
  productos: number;
  total: number;
}

interface ProductoStockBajo {
  id: string;
  nombre: string;
  stockActual: number;
  stockMinimo: number;
}

interface ClienteStrike {
  id: string;
  nombreCompleto: string;
  telefonoWhatsapp: string;
  strikesCount: number;
}

interface ReportesData {
  rangoFechas: { desde: string; hasta: string };
  ingresosTotales: number;
  ingresosServicios?: number;
  ingresosProductos?: number;
  totalTransacciones: number;
  desgloseMetodosPago: {
    efectivo: number;
    yappy: number;
    mixto: number;
  };
  tendenciaDiaria?: PuntoTendenciaDiaria[];
  topServicios: TopServicio[];
  topProductos?: TopProducto[];
  comparativaProductosStock?: ComparativaProductoStock[];
  productosStockBajoCount?: number;
  productosStockBajoList?: ProductoStockBajo[];
  rendimientoEmpleados: RendimientoEmpleado[];
  clientesStrikes: ClienteStrike[];
  pacientesActivosCount?: number;
  proximasRevisionesCount?: number;
}

export type PeriodoPreset =
  | 'hoy'
  | 'ayer'
  | 'ultimos_7_dias'
  | 'ultimos_30_dias'
  | 'este_mes'
  | 'mes_anterior'
  | 'este_ano'
  | 'personalizado';

export type ReportesTab = 'finanzas' | 'ventas' | 'staff' | 'riesgos';

const PRESETS_LABEL: Record<PeriodoPreset, string> = {
  hoy: 'Hoy',
  ayer: 'Ayer',
  ultimos_7_dias: 'Últimos 7 días',
  ultimos_30_dias: 'Últimos 30 días',
  este_mes: 'Este mes',
  mes_anterior: 'Mes anterior',
  este_ano: 'Este año',
  personalizado: 'Rango personalizado',
};

const PRESETS_LIST: PeriodoPreset[] = [
  'hoy',
  'ayer',
  'ultimos_7_dias',
  'ultimos_30_dias',
  'este_mes',
  'mes_anterior',
  'este_ano',
  'personalizado',
];

const CHART_PALETTE = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'color-mix(in srgb, var(--primary) 20%, var(--muted-foreground))',
];

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--card)',
  borderColor: 'var(--border)',
  borderRadius: '10px',
  fontSize: '12px',
  color: 'var(--foreground)',
};

function parseTabParam(raw: string | null): ReportesTab {
  if (raw === 'finanzas' || raw === 'ventas' || raw === 'staff' || raw === 'riesgos') {
    return raw;
  }
  return 'finanzas';
}

function AdminReportesContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tenantSlug = params.tenantSlug as string;
  const { terminologiaEmpleado, terminologiaServicio, configWidgetsDestacados } = useTenant();

  const [data, setData] = useState<ReportesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  const [activeTab, setActiveTab] = useState<ReportesTab>(() => parseTabParam(searchParams.get('tab')));

  const [preset, setPreset] = useState<PeriodoPreset>('ultimos_30_dias');
  const [fechaDesde, setFechaDesde] = useState(() => format(subDays(new Date(), 30), 'yyyy-MM-dd'));
  const [fechaHasta, setFechaHasta] = useState(() => format(new Date(), 'yyyy-MM-dd'));

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({ tenantSlug, requiredRole: 'admin' });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  useEffect(() => {
    if (!canRender) return;
    loadReportes(fechaDesde, fechaHasta);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRender]);

  async function loadReportes(desde: string, hasta: string) {
    setLoading(true);
    setError('');
    try {
      const res = await fetchApi<ReportesData>(`/reportes/dashboard?desde=${desde}&hasta=${hasta}`);
      setData(res);
    } catch (err) {
      console.error('Error cargando reportes:', err);
      setError(mensajeDeError(err) || 'Error al conectar con el reporte.');
    } finally {
      setLoading(false);
    }
  }

  const handlePresetSelect = (newPreset: PeriodoPreset) => {
    setPreset(newPreset);
    setIsDropdownOpen(false);

    const now = new Date();
    let d = format(now, 'yyyy-MM-dd');
    let h = format(now, 'yyyy-MM-dd');

    if (newPreset === 'hoy') {
      d = format(now, 'yyyy-MM-dd');
      h = format(now, 'yyyy-MM-dd');
    } else if (newPreset === 'ayer') {
      const ayer = subDays(now, 1);
      d = format(ayer, 'yyyy-MM-dd');
      h = format(ayer, 'yyyy-MM-dd');
    } else if (newPreset === 'ultimos_7_dias') {
      d = format(subDays(now, 7), 'yyyy-MM-dd');
      h = format(now, 'yyyy-MM-dd');
    } else if (newPreset === 'ultimos_30_dias') {
      d = format(subDays(now, 30), 'yyyy-MM-dd');
      h = format(now, 'yyyy-MM-dd');
    } else if (newPreset === 'este_mes') {
      d = format(startOfMonth(now), 'yyyy-MM-dd');
      h = format(endOfMonth(now), 'yyyy-MM-dd');
    } else if (newPreset === 'mes_anterior') {
      const prevMonth = subMonths(now, 1);
      d = format(startOfMonth(prevMonth), 'yyyy-MM-dd');
      h = format(endOfMonth(prevMonth), 'yyyy-MM-dd');
    } else if (newPreset === 'este_ano') {
      d = format(startOfYear(now), 'yyyy-MM-dd');
      h = format(now, 'yyyy-MM-dd');
    }

    if (newPreset !== 'personalizado') {
      setFechaDesde(d);
      setFechaHasta(h);
      loadReportes(d, h);
    }
  };

  const handleCustomDateApply = (e: React.FormEvent) => {
    e.preventDefault();
    loadReportes(fechaDesde, fechaHasta);
  };

  const handleExportar = () => {
    setExporting(true);
    const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
    window.open(`${baseUrl}/datos/exportar/transacciones?desde=${fechaDesde}&hasta=${fechaHasta}`, '_blank');
    setTimeout(() => setExporting(false), 1500);
  };

  if (!canRender) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 text-sm font-medium text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  const ticketPromedio = data && data.totalTransacciones > 0
    ? (data.ingresosTotales / data.totalTransacciones).toFixed(2)
    : '0.00';

  const pieDataProductos = data?.topProductos
    ? data.topProductos
      .map((p) => ({ name: p.nombre, value: p.totalRecaudado }))
      .filter((p) => p.value > 0)
    : [];

  const pieDataMetodosPago = data
    ? [
      { name: 'Efectivo', value: data.desgloseMetodosPago.efectivo },
      { name: 'Yappy', value: data.desgloseMetodosPago.yappy },
      { name: 'Mixto / Tarjeta', value: data.desgloseMetodosPago.mixto },
    ].filter((item) => item.value > 0)
    : [];

  const initialSkeleton = loading && !data;

  return (
    <div className="min-h-screen min-w-0 bg-background text-foreground flex flex-col font-sans">
      <AdminPageHeader
        title="Reportes"
        description={`Período: ${fechaDesde} al ${fechaHasta}`}
      >
        <div className="relative" ref={dropdownRef}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
            aria-expanded={isDropdownOpen}
            aria-haspopup="listbox"
          >
            <Calendar className="text-muted-foreground" />
            <span>{PRESETS_LABEL[preset]}</span>
            <ChevronDown
              className={`text-muted-foreground transition-transform duration-200 ${isDropdownOpen ? 'rotate-180' : ''}`}
            />
          </Button>

          {isDropdownOpen && (
            <div
              role="listbox"
              aria-label="Seleccionar período"
              className="absolute left-0 md:left-auto md:right-0 top-full mt-2 w-56 rounded-xl border border-border bg-popover p-1.5 shadow-lg z-50 space-y-0.5"
            >
              {PRESETS_LIST.map((p) => {
                const isActive = preset === p;
                return (
                  <button
                    key={p}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onClick={() => handlePresetSelect(p)}
                    className={`w-full min-h-10 sm:min-h-9 flex items-center justify-between px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-primary-soft text-primary font-semibold'
                        : 'text-foreground hover:bg-surface-hover'
                    }`}
                  >
                    <span>{PRESETS_LABEL[p]}</span>
                    {isActive && <Check className="size-3.5 text-primary shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => loadReportes(fechaDesde, fechaHasta)}
          disabled={loading}
          title="Actualizar datos"
        >
          <RefreshCw className={loading ? 'animate-spin' : ''} />
          <span className="hidden sm:inline">Actualizar</span>
        </Button>

        <Button
          type="button"
          variant="default"
          size="sm"
          loading={exporting}
          onClick={handleExportar}
          title="Exportar transacciones del período en CSV"
        >
          {!exporting && <Download />}
          <span>Exportar reporte</span>
        </Button>
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {preset === 'personalizado' && (
          <Card variant="surface">
            <CardContent className="p-4">
              <form onSubmit={handleCustomDateApply} className="flex flex-wrap items-end gap-3">
                <Field label="Desde" className="w-full sm:w-44">
                  <Input
                    type="date"
                    required
                    value={fechaDesde}
                    onChange={(e) => setFechaDesde(e.target.value)}
                    className="tabular"
                  />
                </Field>
                <Field label="Hasta" className="w-full sm:w-44">
                  <Input
                    type="date"
                    required
                    value={fechaHasta}
                    onChange={(e) => setFechaHasta(e.target.value)}
                    className="tabular"
                  />
                </Field>
                <Button type="submit" size="default" disabled={loading}>
                  Aplicar rango
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {error && (
          <Alert variant="destructive" title="No se pudo cargar el reporte">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{error}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => loadReportes(fechaDesde, fechaHasta)}
              >
                Reintentar
              </Button>
            </div>
          </Alert>
        )}

        {initialSkeleton ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Skeleton className="h-28 w-full rounded-xl" />
              <Skeleton className="h-28 w-full rounded-xl" />
              <Skeleton className="h-28 w-full rounded-xl" />
            </div>
            <Skeleton className="h-10 w-full sm:w-96 rounded-lg" />
            <Skeleton className="h-80 w-full rounded-xl" />
          </div>
        ) : (
          <>
            {(data?.productosStockBajoCount || 0) > 0 && (
              <Alert variant="warning" title="Stock bajo en inventario">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span>
                    Hay <strong>{data?.productosStockBajoCount} productos</strong> por debajo de su mínimo recomendado.
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => router.push(`/${tenantSlug}/admin/productos`)}
                  >
                    Ver inventario
                  </Button>
                </div>
              </Alert>
            )}

            {data && configWidgetsDestacados.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {configWidgetsDestacados.map((key) => {
                  const Widget = WIDGET_REGISTRY[key];
                  if (!Widget) return null;
                  return (
                    <Widget
                      key={key}
                      data={data}
                      terminologiaEmpleado={terminologiaEmpleado}
                      terminologiaServicio={terminologiaServicio}
                    />
                  );
                })}
              </div>
            )}

            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as ReportesTab)}>
              <TabsList variant="segmented">
                <TabsTrigger value="finanzas">
                  <Wallet className="size-4" />
                  <span>Finanzas</span>
                </TabsTrigger>
                <TabsTrigger value="ventas">
                  <IndustryIcon className="size-4" />
                  <span>{terminologiaServicio}s y Productos</span>
                </TabsTrigger>
                <TabsTrigger value="staff">
                  <Award className="size-4" />
                  <span>Rendimiento de Staff</span>
                </TabsTrigger>
                <TabsTrigger value="riesgos">
                  <ShieldAlert className="size-4" />
                  <span>Riesgo CRM e Inventario</span>
                </TabsTrigger>
              </TabsList>

              {/* TAB 1: FINANZAS Y RECAUDACIÓN */}
              <TabsContent value="finanzas" className="space-y-6 pt-2">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <StatCard
                    variant="card"
                    label="Ingresos facturados totales"
                    value={`$${(data?.ingresosTotales || 0).toFixed(2)}`}
                    hint={`${terminologiaServicio}s: $${(data?.ingresosServicios || 0).toFixed(2)} · Productos: $${(data?.ingresosProductos || 0).toFixed(2)}`}
                    icon={<DollarSign />}
                  />
                  <StatCard
                    variant="card"
                    label="Operaciones cobradas"
                    value={data?.totalTransacciones || 0}
                    hint="Citas y ventas de mostrador"
                    icon={<Receipt />}
                  />
                  <StatCard
                    variant="card"
                    label="Ticket promedio por cobro"
                    value={`$${ticketPromedio}`}
                    hint="Ingreso promedio por operación"
                    icon={<BarChart3 />}
                  />
                </div>

                <Card>
                  <CardHeader className="border-b border-border pb-3">
                    <div className="flex items-center gap-2">
                      <BarChart3 className="size-4 text-primary" />
                      <CardTitle>Tendencia de recaudación diaria ($)</CardTitle>
                    </div>
                    <CardAction>
                      <span className="text-xs font-medium text-muted-foreground">Evolución día a día</span>
                    </CardAction>
                  </CardHeader>
                  <CardContent>
                    <div className="h-72 w-full">
                      {data?.tendenciaDiaria && data.tendenciaDiaria.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={data.tendenciaDiaria} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
                            <defs>
                              <linearGradient id="reportesColorTotal" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.28} />
                                <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="label" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} />
                            <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `$${v}`} />
                            <Tooltip
                              contentStyle={TOOLTIP_STYLE}
                              formatter={(value: unknown) => [`$${Number(value).toFixed(2)}`, 'Total facturado']}
                            />
                            <Area
                              type="monotone"
                              dataKey="total"
                              stroke="var(--chart-1)"
                              strokeWidth={2.5}
                              fillOpacity={1}
                              fill="url(#reportesColorTotal)"
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      ) : (
                        <EmptyState
                          icon={<BarChart3 />}
                          title="Sin movimientos diarios"
                          description="No hay datos suficientes para graficar la tendencia en este período."
                          className="h-full border-0 bg-transparent py-6"
                        />
                      )}
                    </div>
                  </CardContent>
                </Card>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card>
                    <CardHeader className="border-b border-border pb-3">
                      <div className="flex items-center gap-2">
                        <Receipt className="size-4 text-primary" />
                        <CardTitle>Desglose por métodos de pago</CardTitle>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="rounded-xl border border-border bg-surface px-4 py-3.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 text-sm font-medium text-foreground">
                          <DollarSign className="size-4 text-primary shrink-0" />
                          <span>Efectivo</span>
                        </div>
                        <span className="text-lg font-bold text-foreground tabular">
                          ${(data?.desgloseMetodosPago.efectivo || 0).toFixed(2)}
                        </span>
                      </div>

                      <div className="rounded-xl border border-border bg-surface px-4 py-3.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 text-sm font-medium text-foreground">
                          <QrCode className="size-4 text-muted-foreground shrink-0" />
                          <span>Yappy</span>
                        </div>
                        <span className="text-lg font-bold text-foreground tabular">
                          ${(data?.desgloseMetodosPago.yappy || 0).toFixed(2)}
                        </span>
                      </div>

                      <div className="rounded-xl border border-border bg-surface px-4 py-3.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 text-sm font-medium text-foreground">
                          <CreditCard className="size-4 text-muted-foreground shrink-0" />
                          <span>Mixto / Tarjeta</span>
                        </div>
                        <span className="text-lg font-bold text-foreground tabular">
                          ${(data?.desgloseMetodosPago.mixto || 0).toFixed(2)}
                        </span>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="border-b border-border pb-3">
                      <div className="flex items-center gap-2">
                        <PieChartIcon className="size-4 text-primary" />
                        <CardTitle>Distribución porcentual</CardTitle>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="h-72 w-full flex items-center justify-center">
                        {pieDataMetodosPago.length > 0 ? (
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart margin={{ top: 10, right: 10, bottom: 10, left: 10 }}>
                              <Pie
                                data={pieDataMetodosPago}
                                cx="50%"
                                cy="44%"
                                innerRadius={50}
                                outerRadius={76}
                                paddingAngle={4}
                                dataKey="value"
                              >
                                {pieDataMetodosPago.map((entry, index) => (
                                  <Cell key={`metodo-${entry.name}`} fill={CHART_PALETTE[index % CHART_PALETTE.length]} />
                                ))}
                              </Pie>
                              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(val: unknown) => [`$${Number(val).toFixed(2)}`, 'Monto']} />
                              <Legend
                                iconType="circle"
                                wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                                formatter={(value: string) => value.length > 22 ? `${value.substring(0, 20)}...` : value}
                              />
                            </PieChart>
                          </ResponsiveContainer>
                        ) : (
                          <EmptyState
                            icon={<PieChartIcon />}
                            title="Sin transacciones registradas"
                            description="Aún no hay cobros en el período seleccionado."
                            className="h-full border-0 bg-transparent py-6"
                          />
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              {/* TAB 2: SERVICIOS Y PRODUCTOS */}
              <TabsContent value="ventas" className="space-y-6 pt-2">
                <Card>
                  <CardHeader className="border-b border-border pb-3">
                    <div className="flex items-center gap-2">
                      <Package className="size-4 text-primary" />
                      <CardTitle>Rotación de inventario: ventas vs stock restante</CardTitle>
                    </div>
                    <CardAction>
                      <span className="text-xs font-medium text-muted-foreground">Cantidad en unidades</span>
                    </CardAction>
                  </CardHeader>
                  <CardContent>
                    <div className="h-72 w-full">
                      {data?.comparativaProductosStock && data.comparativaProductosStock.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={data.comparativaProductosStock} margin={{ top: 10, right: 10, left: -12, bottom: 20 }}>
                            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                            <XAxis
                              dataKey="nombre"
                              stroke="var(--muted-foreground)"
                              fontSize={11}
                              tickLine={false}
                              tickFormatter={(val: string) => val.length > 14 ? `${val.substring(0, 12)}...` : val}
                            />
                            <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} />
                            <Tooltip contentStyle={TOOLTIP_STYLE} />
                            <Legend wrapperStyle={{ fontSize: '12px' }} />
                            <Bar dataKey="unidadesVendidas" fill="var(--chart-1)" radius={[6, 6, 0, 0]} name="Unidades vendidas" />
                            <Bar dataKey="stockActual" fill="var(--chart-2)" radius={[6, 6, 0, 0]} name="Stock restante" />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <EmptyState
                          icon={<Package />}
                          title="Sin datos de inventario"
                          description="No hay productos registrados para comparar rotación."
                          className="h-full border-0 bg-transparent py-6"
                        />
                      )}
                    </div>
                  </CardContent>
                </Card>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card>
                    <CardHeader className="border-b border-border pb-3">
                      <div className="flex items-center gap-2">
                        <IndustryIcon className="size-4 text-primary" />
                        <CardTitle>{terminologiaServicio}s con mayor demanda</CardTitle>
                      </div>
                    </CardHeader>
                    <CardContent>
                      {(data?.topServicios || []).length > 0 ? (
                        <div className="space-y-2.5">
                          {(data?.topServicios || []).map((s, index) => (
                            <div
                              key={s.servicioId}
                              className="px-3.5 py-3 rounded-xl border border-border bg-surface flex items-center justify-between gap-3 text-sm"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Badge variant={index === 0 ? 'primary' : 'neutral'} className="tabular shrink-0">
                                  #{index + 1}
                                </Badge>
                                <span className="font-medium text-foreground truncate">{s.nombre}</span>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="font-semibold text-foreground tabular block">
                                  ${s.totalRecaudado.toFixed(2)}
                                </span>
                                <span className="text-xs text-muted-foreground tabular">
                                  {s.totalCitas} cita{s.totalCitas === 1 ? '' : 's'}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <EmptyState
                          icon={<IndustryIcon />}
                          title={`Sin ${terminologiaServicio.toLowerCase()}s registrados`}
                          description="No hubo atenciones registradas en este período."
                          className="border-0 bg-transparent py-6"
                        />
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="border-b border-border pb-3">
                      <div className="flex items-center gap-2">
                        <ShoppingBag className="size-4 text-primary" />
                        <CardTitle>Distribución de ingresos retail ($)</CardTitle>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="h-72 w-full flex items-center justify-center">
                        {pieDataProductos.length > 0 ? (
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart margin={{ top: 10, right: 10, bottom: 10, left: 10 }}>
                              <Pie
                                data={pieDataProductos}
                                cx="50%"
                                cy="44%"
                                innerRadius={50}
                                outerRadius={76}
                                paddingAngle={4}
                                dataKey="value"
                              >
                                {pieDataProductos.map((entry, index) => (
                                  <Cell key={`prod-${entry.name}`} fill={CHART_PALETTE[index % CHART_PALETTE.length]} />
                                ))}
                              </Pie>
                              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(val: unknown) => [`$${Number(val).toFixed(2)}`, 'Recaudado']} />
                              <Legend
                                iconType="circle"
                                wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                                formatter={(value: string) => value.length > 20 ? `${value.substring(0, 18)}...` : value}
                              />
                            </PieChart>
                          </ResponsiveContainer>
                        ) : (
                          <EmptyState
                            icon={<ShoppingBag />}
                            title="Sin ingresos retail"
                            description="No hay ingresos registrados por venta de productos en este período."
                            className="h-full border-0 bg-transparent py-6"
                          />
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              {/* TAB 3: RENDIMIENTO DE STAFF */}
              <TabsContent value="staff" className="space-y-6 pt-2">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card>
                    <CardHeader className="border-b border-border pb-3">
                      <div className="flex items-center gap-2">
                        <Layers className="size-4 text-primary" />
                        <CardTitle>
                          Producción por {terminologiaEmpleado}: {terminologiaServicio}s vs Retail ($)
                        </CardTitle>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="h-64 w-full">
                        {data?.rendimientoEmpleados && data.rendimientoEmpleados.length > 0 ? (
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={data.rendimientoEmpleados} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
                              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                              <XAxis dataKey="nombreCompleto" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} />
                              <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} tickFormatter={(v) => `$${v}`} />
                              <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v: unknown) => [`$${Number(v).toFixed(2)}`]} />
                              <Legend wrapperStyle={{ fontSize: '12px' }} />
                              <Bar dataKey="facturadoServicios" stackId="a" fill="var(--chart-1)" name={`${terminologiaServicio}s ($)`} radius={[0, 0, 0, 0]} />
                              <Bar dataKey="facturadoProductos" stackId="a" fill="var(--chart-2)" name="Productos ($)" radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        ) : (
                          <EmptyState
                            icon={<Layers />}
                            title="Sin registros de producción"
                            description="No hay datos del equipo para graficar en este período."
                            className="h-full border-0 bg-transparent py-6"
                          />
                        )}
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="border-b border-border pb-3">
                      <div className="flex items-center gap-2">
                        <Users className="size-4 text-primary" />
                        <CardTitle>Citas atendidas por {terminologiaEmpleado}</CardTitle>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="h-64 w-full">
                        {data?.rendimientoEmpleados && data.rendimientoEmpleados.length > 0 ? (
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={data.rendimientoEmpleados} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
                              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                              <XAxis dataKey="nombreCompleto" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} />
                              <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} />
                              <Tooltip contentStyle={TOOLTIP_STYLE} />
                              <Bar dataKey="totalCitas" fill="var(--chart-1)" radius={[6, 6, 0, 0]} name="Citas atendidas" />
                            </BarChart>
                          </ResponsiveContainer>
                        ) : (
                          <EmptyState
                            icon={<Users />}
                            title="Sin citas registradas"
                            description="No hay atenciones completadas para graficar."
                            className="h-full border-0 bg-transparent py-6"
                          />
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </div>

                <Card>
                  <CardHeader className="border-b border-border pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Award className="size-4 text-primary" />
                        <CardTitle>Rendimiento y cálculo neto de comisiones</CardTitle>
                      </div>
                      <CardDescription className="mt-0.5">{PRESETS_LABEL[preset]}</CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-4">
                    {data?.rendimientoEmpleados && data.rendimientoEmpleados.length > 0 ? (
                      <Table mobileCards>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{terminologiaEmpleado}</TableHead>
                            <TableHead className="text-center">Citas</TableHead>
                            <TableHead className="text-right">Facturado bruto</TableHead>
                            <TableHead className="text-center">% {terminologiaServicio} / % Prod</TableHead>
                            <TableHead className="text-right">Comisión total</TableHead>
                            <TableHead className="text-right">Propinas</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {data.rendimientoEmpleados.map((b) => (
                            <TableRow key={b.empleadoId}>
                              <TableCell label={terminologiaEmpleado} className="font-semibold">
                                {b.nombreCompleto}
                              </TableCell>
                              <TableCell label="Citas" className="md:text-center tabular">
                                {b.totalCitas}
                              </TableCell>
                              <TableCell label="Facturado bruto" className="md:text-right font-semibold tabular">
                                ${b.totalFacturado.toFixed(2)}
                              </TableCell>
                              <TableCell label="Comisión %" className="md:text-center">
                                <Badge variant="neutral" className="tabular">
                                  {b.porcentajeComision}%
                                  {Number(b.porcentajeComisionProducto || 0) > 0 && ` / ${b.porcentajeComisionProducto}% Prod`}
                                </Badge>
                              </TableCell>
                              <TableCell label="Comisión total" className="md:text-right font-semibold text-success tabular">
                                ${b.comisionTotal.toFixed(2)}
                              </TableCell>
                              <TableCell label="Propinas" className="md:text-right tabular text-muted-foreground">
                                ${b.propinaTotal.toFixed(2)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    ) : (
                      <EmptyState
                        icon={<Award />}
                        title="Sin registros de comisiones en este período"
                        description="Prueba seleccionando otro rango de fechas o registrando el cobro de una cita."
                      />
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* TAB 4: RIESGO CRM E INVENTARIO */}
              <TabsContent value="riesgos" className="space-y-6 pt-2">
                <Card>
                  <CardHeader className="border-b border-border pb-3">
                    <div className="flex items-center gap-2">
                      <Users className="size-4 text-primary" />
                      <CardTitle>CRM de clientes y registro de ausencias (Strikes)</CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-4">
                    {data?.clientesStrikes && data.clientesStrikes.length > 0 ? (
                      <Table mobileCards>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Cliente</TableHead>
                            <TableHead>WhatsApp</TableHead>
                            <TableHead className="text-center">Ausencias (Strikes)</TableHead>
                            <TableHead className="text-right">Estado CRM</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {data.clientesStrikes.map((c) => (
                            <TableRow key={c.id}>
                              <TableCell label="Cliente" className="font-semibold">
                                {c.nombreCompleto || 'Cliente Registrado'}
                              </TableCell>
                              <TableCell label="WhatsApp" className="text-muted-foreground tabular">
                                {c.telefonoWhatsapp}
                              </TableCell>
                              <TableCell label="Ausencias" className="md:text-center">
                                <Badge variant={c.strikesCount >= 3 ? 'destructive' : 'warning'} className="tabular">
                                  {c.strikesCount} strike{c.strikesCount > 1 ? 's' : ''}
                                </Badge>
                              </TableCell>
                              <TableCell label="Estado CRM" className="md:text-right">
                                {c.strikesCount >= 3 ? (
                                  <Badge variant="destructive" dot>Bloqueado</Badge>
                                ) : (
                                  <Badge variant="warning" dot>Advertencia</Badge>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    ) : (
                      <EmptyState
                        icon={<Users />}
                        title="Sin clientes con ausencias registradas"
                        description="No hay clientes con strikes en este período."
                      />
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </>
        )}
      </main>
    </div>
  );
}

export default function AdminReportesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 text-sm font-medium text-muted-foreground">
          Cargando reportes...
        </div>
      }
    >
      <AdminReportesContent />
    </Suspense>
  );
}
