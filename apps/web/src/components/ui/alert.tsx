import type { ComponentProps, ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

const alertVariants = cva(
  'relative flex items-start gap-3 rounded-xl border px-4 py-3 text-[13px]',
  {
    variants: {
      variant: {
        neutral: 'border-border bg-surface text-foreground',
        info: 'border-primary-border bg-primary-soft text-foreground',
        success: 'border-success-border bg-success-soft text-success',
        warning: 'border-warning-border bg-warning-soft text-warning',
        destructive: 'border-destructive-border bg-destructive-soft text-destructive',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

const defaultIcons = {
  neutral: Info,
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  destructive: AlertCircle,
} as const;

export interface AlertProps
  extends Omit<ComponentProps<'div'>, 'title'>,
    VariantProps<typeof alertVariants> {
  title?: ReactNode;
  icon?: ReactNode;
  onDismiss?: () => void;
}

/**
 * Mensaje contextual inline para feedback de éxito, advertencia, error o información.
 */
export function Alert({
  className,
  variant = 'neutral',
  title,
  icon,
  onDismiss,
  children,
  ...props
}: AlertProps) {
  const Icon = defaultIcons[variant ?? 'neutral'];
  const role = variant === 'destructive' || variant === 'warning' ? 'alert' : 'status';

  return (
    <div
      data-slot="alert"
      role={role}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    >
      <span aria-hidden="true" className="mt-0.5 shrink-0 [&_svg]:size-4">
        {icon ?? <Icon />}
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        {title && <p className="font-semibold leading-snug">{title}</p>}
        {children && <div className="leading-relaxed opacity-90">{children}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Cerrar aviso"
          className="-mr-2 -mt-1.5 inline-flex size-11 shrink-0 items-center justify-center rounded-lg opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 cursor-pointer"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
