'use client';

import type { ComponentProps } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFieldControlProps } from '@/components/ui/field';

export interface SelectProps extends ComponentProps<'select'> {
  containerClassName?: string;
}

/**
 * Selector nativo estilizado con chevron limpio y altura táctil >= 44px.
 */
export function Select({
  className,
  containerClassName,
  children,
  id,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  ...props
}: SelectProps) {
  const fieldProps = useFieldControlProps({
    id,
    'aria-invalid': ariaInvalid,
    'aria-describedby': ariaDescribedBy,
  });

  return (
    <div className={cn('relative flex items-center w-full', containerClassName)}>
      <select
        data-slot="select"
        className={cn(
          'min-h-11 h-11 w-full appearance-none rounded-lg border border-input bg-card pl-3.5 pr-10 py-2 text-base sm:text-sm text-foreground transition-colors outline-none cursor-pointer focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:opacity-60 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20',
          className,
        )}
        {...fieldProps}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 size-4 text-muted-foreground"
      />
    </div>
  );
}
