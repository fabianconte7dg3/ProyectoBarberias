'use client';

import { createContext, useContext, useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Label } from '@/components/ui/label';

interface FieldContextValue {
  id: string;
  invalid: boolean;
  describedBy?: string;
}

const FieldContext = createContext<FieldContextValue | null>(null);

/**
 * Permite que Input, Textarea y Select hereden automáticamente `id`, `aria-invalid`
 * y `aria-describedby` cuando se usan dentro de `<Field>`.
 */
export function useFieldControlProps(overrides?: {
  id?: string;
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling';
  'aria-describedby'?: string;
}) {
  const ctx = useContext(FieldContext);
  if (!ctx) return overrides ?? {};

  const describedBy =
    [ctx.describedBy, overrides?.['aria-describedby']].filter(Boolean).join(' ') || undefined;

  return {
    id: overrides?.id ?? ctx.id,
    'aria-invalid': overrides?.['aria-invalid'] ?? (ctx.invalid || undefined),
    'aria-describedby': describedBy,
  };
}

export interface FieldProps {
  id?: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Contenedor de campo de formulario con etiqueta, ayuda contextual y mensaje de error accesible.
 */
export function Field({
  id,
  label,
  hint,
  error,
  required,
  className,
  children,
}: FieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <FieldContext.Provider
      value={{
        id: fieldId,
        invalid: Boolean(error),
        describedBy,
      }}
    >
      <div data-slot="field" className={cn('flex flex-col gap-1.5', className)}>
        {label && (
          <Label htmlFor={fieldId} required={required}>
            {label}
          </Label>
        )}
        {children}
        {error ? (
          <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
            {error}
          </p>
        ) : hint ? (
          <p id={hintId} className="text-xs text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}
