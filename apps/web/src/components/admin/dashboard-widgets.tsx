'use client';

import React from 'react';
import { Award, PawPrint, CalendarClock, ShieldAlert, Package } from 'lucide-react';
import { IndustryIcon } from '@/components/shared/IndustryIcon';
import { Card } from '@/components/ui/card';
import { StatCard } from '@/components/ui/stat-card';

/**
 * Motor de widgets destacados del dashboard (Fase 2.2 — ver
 * docs/02-arquitectura-y-db/Plan_Multi_Industria_Fase4_CombosGruposTemplates.md §1).
 * `barberias.configWidgetsDestacados` (array de claves) decide cuáles se muestran y en
 * qué orden — el tenant lo trae pre-configurado según su industria, editable a futuro.
 * Lo que se prioriza en esta fase es el registro/motor, no cada widget individual.
 */

export interface WidgetData {
  rendimientoEmpleados: { empleadoId: string; nombreCompleto: string; totalFacturado: number }[];
  topServicios: { servicioId: string; nombre: string; totalRecaudado: number }[];
  pacientesActivosCount?: number;
  proximasRevisionesCount?: number;
  clientesStrikes: { id: string }[];
  productosStockBajoCount?: number;
}

interface WidgetProps {
  data: WidgetData;
  terminologiaEmpleado: string;
  terminologiaServicio: string;
}

const RANK_BAR_COLORS = [
  'var(--chart-1, var(--primary))',
  'var(--chart-2, color-mix(in srgb, var(--primary) 54%, var(--background)))',
  'var(--chart-4, color-mix(in srgb, var(--primary) 28%, var(--background)))',
];

function ListWidgetCard({ icon, titulo, children }: { icon: React.ReactNode; titulo: string; children: React.ReactNode }) {
  return (
    <Card variant="surface" className="p-3.5 sm:p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{titulo}</span>
        <span
          aria-hidden="true"
          className="flex size-7 items-center justify-center rounded-lg border border-primary-border bg-primary-soft text-primary [&_svg]:size-3.5"
        >
          {icon}
        </span>
      </div>
      {children}
    </Card>
  );
}

function ProduccionEmpleadoWidget({ data, terminologiaEmpleado }: WidgetProps) {
  const top = [...data.rendimientoEmpleados].sort((a, b) => b.totalFacturado - a.totalFacturado).slice(0, 3);
  const maxFacturado = Math.max(...top.map((e) => e.totalFacturado), 1);
  return (
    <ListWidgetCard icon={<Award />} titulo={`Top ${terminologiaEmpleado}s`}>
      {top.length === 0 ? (
        <p className="text-xs text-muted-foreground">Sin datos en este período.</p>
      ) : (
        <div className="space-y-2">
          {top.map((e, idx) => (
            <div key={e.empleadoId} className="space-y-1">
              <div className="flex justify-between items-center gap-2 text-xs">
                <span className="font-medium text-foreground truncate">{e.nombreCompleto}</span>
                <span className="font-semibold text-foreground tabular shrink-0">${e.totalFacturado.toFixed(2)}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden" aria-hidden="true">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.max(8, Math.round((e.totalFacturado / maxFacturado) * 100))}%`,
                    backgroundColor: RANK_BAR_COLORS[idx % RANK_BAR_COLORS.length],
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </ListWidgetCard>
  );
}

function TopServiciosWidget({ data, terminologiaServicio }: WidgetProps) {
  const top = [...data.topServicios].slice(0, 3);
  const maxRecaudado = Math.max(...top.map((s) => s.totalRecaudado), 1);
  return (
    <ListWidgetCard icon={<IndustryIcon />} titulo={`Top ${terminologiaServicio}s`}>
      {top.length === 0 ? (
        <p className="text-xs text-muted-foreground">Sin datos en este período.</p>
      ) : (
        <div className="space-y-2">
          {top.map((s, idx) => (
            <div key={s.servicioId} className="space-y-1">
              <div className="flex justify-between items-center gap-2 text-xs">
                <span className="font-medium text-foreground truncate">{s.nombre}</span>
                <span className="font-semibold text-foreground tabular shrink-0">${s.totalRecaudado.toFixed(2)}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden" aria-hidden="true">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.max(8, Math.round((s.totalRecaudado / maxRecaudado) * 100))}%`,
                    backgroundColor: RANK_BAR_COLORS[idx % RANK_BAR_COLORS.length],
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </ListWidgetCard>
  );
}

function PacientesActivosWidget({ data }: WidgetProps) {
  return (
    <StatCard
      label="Pacientes activos"
      value={data.pacientesActivosCount ?? 0}
      icon={<PawPrint className="text-primary" />}
    />
  );
}

function RevisionesProximasWidget({ data }: WidgetProps) {
  const count = data.proximasRevisionesCount ?? 0;
  return (
    <StatCard
      label="Próximas revisiones (7 días)"
      value={<span className={count > 0 ? 'text-destructive' : undefined}>{count}</span>}
      icon={<CalendarClock className={count > 0 ? 'text-destructive' : undefined} />}
    />
  );
}

function ClientesEnRiesgoWidget({ data }: WidgetProps) {
  const count = data.clientesStrikes.length;
  return (
    <StatCard
      label="Clientes en riesgo"
      value={<span className={count > 0 ? 'text-warning' : undefined}>{count}</span>}
      icon={<ShieldAlert className={count > 0 ? 'text-warning' : undefined} />}
    />
  );
}

function StockBajoWidget({ data }: WidgetProps) {
  const count = data.productosStockBajoCount ?? 0;
  return (
    <StatCard
      label="Productos con stock bajo"
      value={<span className={count > 0 ? 'text-warning' : undefined}>{count}</span>}
      icon={<Package className={count > 0 ? 'text-warning' : undefined} />}
    />
  );
}

export const WIDGET_REGISTRY: Record<string, React.ComponentType<WidgetProps>> = {
  produccion_empleado: ProduccionEmpleadoWidget,
  top_servicios: TopServiciosWidget,
  pacientes_activos: PacientesActivosWidget,
  revisiones_proximas: RevisionesProximasWidget,
  clientes_en_riesgo: ClientesEnRiesgoWidget,
  stock_bajo: StockBajoWidget,
};
