'use client';

import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { format, addDays, subDays, isToday } from 'date-fns';
import { es } from 'date-fns/locale';

interface DateNavigatorProps {
  selectedDate: Date;
  onDateChange: (date: Date) => void;
}

export function DateNavigator({ selectedDate, onDateChange }: DateNavigatorProps) {
  const isSelectedToday = isToday(selectedDate);

  return (
    <div className="inline-flex items-center rounded-lg border border-border bg-card overflow-hidden">
      <button
        type="button"
        onClick={() => onDateChange(subDays(selectedDate, 1))}
        className="inline-flex size-11 sm:size-9 items-center justify-center text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 cursor-pointer"
        title="Día anterior"
        aria-label="Día anterior"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
      </button>

      <div className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 border-x border-border px-3 text-[13px] font-medium text-foreground whitespace-nowrap">
        <CalendarIcon className="size-3.5 text-outline shrink-0" aria-hidden="true" />
        <span className="capitalize tabular">
          {isSelectedToday ? 'Hoy · ' : ''}
          {format(selectedDate, isSelectedToday ? 'EEE d MMM' : "EEE d 'de' MMM", { locale: es })}
        </span>
      </div>

      <button
        type="button"
        onClick={() => onDateChange(addDays(selectedDate, 1))}
        className="inline-flex size-11 sm:size-9 items-center justify-center text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 cursor-pointer"
        title="Día siguiente"
        aria-label="Día siguiente"
      >
        <ChevronRight className="size-4" aria-hidden="true" />
      </button>

      {!isSelectedToday && (
        <button
          type="button"
          onClick={() => onDateChange(new Date())}
          className="min-h-11 sm:min-h-9 border-l border-border px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 cursor-pointer"
        >
          Hoy
        </button>
      )}
    </div>
  );
}
