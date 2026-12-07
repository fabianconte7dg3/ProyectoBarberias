'use client';

import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useFieldControlProps } from '@/components/ui/field';

export interface InputProps extends ComponentProps<'input'> {
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  containerClassName?: string;
}

const baseInputClasses =
  'min-h-11 h-11 w-full rounded-lg border border-input bg-card px-3.5 py-2 text-base sm:text-sm text-foreground placeholder:text-muted-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:opacity-60 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20';

/**
 * Campo de texto estándar con área táctil >= 44px y soporte opcional de íconos laterales.
 */
export function Input({
  className,
  containerClassName,
  leadingIcon,
  trailingIcon,
  type = 'text',
  id,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  ...props
}: InputProps) {
  const fieldProps = useFieldControlProps({
    id,
    'aria-invalid': ariaInvalid,
    'aria-describedby': ariaDescribedBy,
  });

  if (!leadingIcon && !trailingIcon) {
    return (
      <input
        type={type}
        data-slot="input"
        className={cn(baseInputClasses, className)}
        {...fieldProps}
        {...props}
      />
    );
  }

  return (
    <div className={cn('relative flex items-center w-full', containerClassName)}>
      {leadingIcon && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 flex items-center text-outline [&_svg]:size-4"
        >
          {leadingIcon}
        </span>
      )}
      <input
        type={type}
        data-slot="input"
        className={cn(
          baseInputClasses,
          leadingIcon && 'pl-10',
          trailingIcon && 'pr-10',
          className,
        )}
        {...fieldProps}
        {...props}
      />
      {trailingIcon && (
        <span className="absolute right-3 flex items-center text-muted-foreground [&_svg]:size-4">
          {trailingIcon}
        </span>
      )}
    </div>
  );
}
