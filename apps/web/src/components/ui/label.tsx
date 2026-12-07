import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export interface LabelProps extends ComponentProps<'label'> {
  required?: boolean;
}

/**
 * Etiqueta accesible para controles de formulario.
 */
export function Label({ className, required, children, ...props }: LabelProps) {
  return (
    <label
      data-slot="label"
      className={cn(
        'inline-flex items-center gap-1 text-[13px] font-medium leading-none text-foreground select-none peer-disabled:cursor-not-allowed peer-disabled:opacity-60',
        className,
      )}
      {...props}
    >
      <span>{children}</span>
      {required && (
        <span className="text-destructive" aria-hidden="true">
          *
        </span>
      )}
    </label>
  );
}
