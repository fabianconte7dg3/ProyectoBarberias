'use client';

import { cn } from '@/lib/utils';

interface Props {
  steps: string[];
  currentStep: number; // 0-indexed
}

export function BookingStepper({ steps, currentStep }: Props) {
  return (
    <nav aria-label="Progreso de reserva" className="grid grid-cols-[1.3fr_1fr_0.85fr] gap-2 sm:gap-4">
      {steps.map((label, i) => {
        const isDone = i < currentStep;
        const isActive = i === currentStep;
        return (
          <div
            key={label}
            aria-current={isActive ? 'step' : undefined}
            className="flex flex-col gap-1.5 min-w-0"
          >
            <div
              className={cn(
                'h-[3px] w-full rounded-full transition-colors',
                isActive || isDone ? 'bg-primary' : 'bg-border',
              )}
            />
            <span
              className={cn(
                'text-[11px] sm:text-xs leading-tight truncate',
                isActive
                  ? 'font-semibold text-foreground'
                  : isDone
                  ? 'font-medium text-primary'
                  : 'font-medium text-muted-foreground',
              )}
            >
              {i + 1}. {label}
            </span>
          </div>
        );
      })}
    </nav>
  );
}
