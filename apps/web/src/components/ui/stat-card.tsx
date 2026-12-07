import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface StatCardProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  trend?: {
    text: string;
    tone?: 'neutral' | 'success' | 'warning' | 'destructive';
  };
  variant?: 'surface' | 'card';
  className?: string;
}

const trendToneClasses = {
  neutral: 'text-muted-foreground',
  success: 'text-success',
  warning: 'text-warning',
  destructive: 'text-destructive',
} as const;

/**
 * Tarjeta compacta de métrica/KPI con tipografía tabular alineada al estilo Propuesta A.
 */
export function StatCard({
  label,
  value,
  hint,
  icon,
  trend,
  variant = 'surface',
  className,
}: StatCardProps) {
  return (
    <div
      data-slot="stat-card"
      className={cn(
        'flex flex-col gap-1.5 rounded-xl border border-border p-3.5 sm:p-4',
        variant === 'surface' ? 'bg-surface' : 'bg-card',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {icon && (
          <span
            aria-hidden="true"
            className="flex size-7 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground [&_svg]:size-3.5"
          >
            {icon}
          </span>
        )}
      </div>

      <div className="text-xl sm:text-2xl font-bold tracking-tight text-foreground tabular">
        {value}
      </div>

      {(trend || hint) && (
        <div className="flex items-center justify-between gap-2 text-xs">
          {trend && (
            <span className={cn('font-medium', trendToneClasses[trend.tone ?? 'neutral'])}>
              {trend.text}
            </span>
          )}
          {hint && <span className="text-muted-foreground">{hint}</span>}
        </div>
      )}
    </div>
  );
}
