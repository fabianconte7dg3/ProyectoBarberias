'use client';

import { format, addDays, isSameDay } from 'date-fns';
import { es } from 'date-fns/locale';
import { useMemo } from 'react';
import { cn } from '@/lib/utils';

interface Props {
  selectedDate?: string;
  onSelect: (date: string) => void;
}

export function DaySelector({ selectedDate, onSelect }: Props) {
  const days = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 14 }).map((_, i) => addDays(today, i));
  }, []);

  return (
    <section aria-labelledby="booking-day-title" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="booking-day-title"
          className="text-base font-semibold tracking-tight text-foreground"
        >
          ¿Qué día prefieres?
        </h2>
        <span className="text-xs text-muted-foreground">Próximos 14 días</span>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-2 snap-x no-scrollbar">
        {days.map((date) => {
          const dateStr = format(date, 'yyyy-MM-dd');
          const isSelected = selectedDate === dateStr;
          const isToday = isSameDay(date, new Date());
          const dayName = isToday
            ? 'Hoy'
            : format(date, 'EEE', { locale: es }).replace(/\.$/, '').toUpperCase();
          const dayNumber = format(date, 'dd');

          return (
            <button
              key={dateStr}
              type="button"
              onClick={() => onSelect(dateStr)}
              aria-pressed={isSelected}
              className={cn(
                'snap-start shrink-0 min-w-[68px] flex flex-col items-center justify-center py-3 px-2.5 rounded-xl border transition-colors cursor-pointer min-h-14 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                isSelected
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card hover:border-border-strong text-foreground',
              )}
            >
              <span
                className={cn(
                  'text-[11px] font-medium mb-0.5',
                  isSelected ? 'text-primary-foreground/85' : 'text-muted-foreground',
                )}
              >
                {dayName}
              </span>
              <span className="text-lg font-bold tabular leading-tight">{dayNumber}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
