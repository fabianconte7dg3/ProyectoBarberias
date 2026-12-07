'use client';

import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { useFieldControlProps } from '@/components/ui/field';

export type TextareaProps = ComponentProps<'textarea'>;

/**
 * Área de texto multilínea coherente con Input y accesible dentro de `<Field>`.
 */
export function Textarea({
  className,
  id,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  ...props
}: TextareaProps) {
  const fieldProps = useFieldControlProps({
    id,
    'aria-invalid': ariaInvalid,
    'aria-describedby': ariaDescribedBy,
  });

  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'min-h-24 w-full rounded-lg border border-input bg-card px-3.5 py-2.5 text-base sm:text-sm text-foreground placeholder:text-muted-foreground transition-colors outline-none resize-y focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:opacity-60 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20',
        className,
      )}
      {...fieldProps}
      {...props}
    />
  );
}
