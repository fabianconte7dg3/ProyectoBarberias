'use client';

import type { ComponentProps } from 'react';
import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import { cn } from '@/lib/utils';

export interface SwitchProps extends Omit<ComponentProps<typeof SwitchPrimitive.Root>, 'className'> {
  className?: string;
  label?: string;
  description?: string;
}

/**
 * Interruptor accesible basado en `@base-ui/react/switch` con área táctil >= 44px.
 */
export function Switch({
  className,
  label,
  description,
  id,
  ...props
}: SwitchProps) {
  const control = (
    <SwitchPrimitive.Root
      id={id}
      data-slot="switch"
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent bg-border-strong p-0.5 transition-colors outline-none before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] data-[checked]:bg-primary focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-5 rounded-full bg-white shadow-xs transition-transform translate-x-0 data-[checked]:translate-x-5"
      />
    </SwitchPrimitive.Root>
  );

  if (!label && !description) {
    return control;
  }

  return (
    <label
      htmlFor={id}
      className="flex min-h-11 items-center justify-between gap-4 cursor-pointer select-none"
    >
      <span className="flex flex-col gap-0.5">
        {label && <span className="text-sm font-medium text-foreground">{label}</span>}
        {description && <span className="text-xs text-muted-foreground">{description}</span>}
      </span>
      {control}
    </label>
  );
}
