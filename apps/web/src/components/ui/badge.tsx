import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap leading-5',
  {
    variants: {
      variant: {
        neutral: 'border-border bg-surface text-muted-foreground',
        primary: 'border-primary-border bg-primary-soft text-primary font-semibold',
        success: 'border-success-border bg-success-soft text-success',
        warning: 'border-warning-border bg-warning-soft text-warning',
        destructive: 'border-destructive-border bg-destructive-soft text-destructive',
        solid: 'border-foreground bg-foreground text-background',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

export type BadgeProps = ComponentProps<'span'> &
  VariantProps<typeof badgeVariants> & {
    dot?: boolean;
  };

/**
 * Insignia de estado sobria con soporte semántico (`success`, `warning`, `destructive`, `primary`, `neutral`).
 */
export function Badge({
  className,
  variant = 'neutral',
  dot = false,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    >
      {dot && <span aria-hidden="true" className="size-1.5 rounded-full bg-current shrink-0" />}
      {children}
    </span>
  );
}

export { badgeVariants };
