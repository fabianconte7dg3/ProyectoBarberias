import type { ReactNode } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export interface StatusScreenProps {
  icon: ReactNode;
  iconClassName?: string;
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
}

/**
 * Pantalla centrada reutilizable para estados de navegación (404 / error).
 */
export function StatusScreen({
  icon,
  iconClassName,
  eyebrow,
  title,
  description,
  actions,
}: StatusScreenProps) {
  return (
    <main className="min-h-screen w-full bg-surface text-foreground flex items-center justify-center px-4 py-12 font-sans">
      <Card className="w-full max-w-md rounded-2xl border-border bg-card">
        <CardContent className="p-6 sm:p-8 text-center space-y-5">
          <div
            aria-hidden="true"
            className={cn(
              'mx-auto size-14 rounded-full border flex items-center justify-center [&_svg]:size-6',
              iconClassName ?? 'bg-surface border-border text-muted-foreground',
            )}
          >
            {icon}
          </div>

          <div className="space-y-2">
            {eyebrow && (
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {eyebrow}
              </p>
            )}
            <h1 className="text-xl font-bold tracking-tight text-foreground">{title}</h1>
            <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
          </div>

          {actions && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
              {actions}
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
