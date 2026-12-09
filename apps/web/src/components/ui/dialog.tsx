'use client';

import { createContext, useContext, useState, type ComponentProps } from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type DialogProps = ComponentProps<typeof DialogPrimitive.Root> & {
  /**
   * Para formularios: en cuanto se escribe o elige algo, tocar fuera ya no cierra
   * el diálogo (la X, «Cancelar» y Escape sí).
   */
  protegerDatos?: boolean;
};

const MarcarDatosContext = createContext<(() => void) | undefined>(undefined);

/**
 * Modal accesible con focus trap, cierre por Escape, bloqueo de scroll y hoja inferior en móvil.
 */
export function Dialog({
  modal = true,
  protegerDatos = false,
  disablePointerDismissal,
  onOpenChangeComplete,
  ...props
}: DialogProps) {
  const [conDatos, setConDatos] = useState(false);

  return (
    <MarcarDatosContext.Provider value={protegerDatos ? () => setConDatos(true) : undefined}>
      <DialogPrimitive.Root
        modal={modal}
        disablePointerDismissal={disablePointerDismissal || conDatos}
        onOpenChangeComplete={(open) => {
          if (!open) setConDatos(false);
          onOpenChangeComplete?.(open);
        }}
        {...props}
      />
    </MarcarDatosContext.Provider>
  );
}

export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

const sizeClasses = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
} as const;

export interface DialogContentProps
  extends ComponentProps<typeof DialogPrimitive.Popup> {
  size?: keyof typeof sizeClasses;
  showCloseButton?: boolean;
  closeLabel?: string;
}

export function DialogContent({
  className,
  children,
  size = 'md',
  showCloseButton = true,
  closeLabel = 'Cerrar diálogo',
  ...props
}: DialogContentProps) {
  const marcarDatos = useContext(MarcarDatosContext);

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop
        data-slot="dialog-backdrop"
        className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0"
      />
      <DialogPrimitive.Viewport
        data-slot="dialog-viewport"
        className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
      >
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          className={cn(
            'relative z-50 flex w-full flex-col overflow-y-auto border border-border bg-card text-card-foreground shadow-xl outline-none max-h-[90dvh] rounded-t-2xl sm:max-h-[85vh] sm:rounded-2xl pb-[env(safe-area-inset-bottom)] sm:pb-0 transition-all duration-200 data-[ending-style]:translate-y-4 data-[ending-style]:opacity-0 sm:data-[ending-style]:translate-y-0 sm:data-[ending-style]:scale-95 data-[starting-style]:translate-y-4 data-[starting-style]:opacity-0 sm:data-[starting-style]:translate-y-0 sm:data-[starting-style]:scale-95',
            sizeClasses[size],
            className,
          )}
          // Los botones cuentan: sugerencias y atajos rellenan campos sin evento de cambio.
          onChangeCapture={marcarDatos}
          onClickCapture={(e) => {
            if ((e.target as Element).closest('button')) marcarDatos?.();
          }}
          {...props}
        >
          {/* Indicador visual de hoja inferior solo en móvil */}
          <div
            aria-hidden="true"
            className="mx-auto mt-2.5 mb-0.5 h-1 w-10 shrink-0 rounded-full bg-border-strong sm:hidden"
          />
          {showCloseButton && (
            <DialogPrimitive.Close
              aria-label={closeLabel}
              className="absolute right-2.5 top-2.5 z-10 inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 cursor-pointer"
            >
              <X className="size-4" aria-hidden="true" />
            </DialogPrimitive.Close>
          )}
          {children}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Viewport>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        'flex shrink-0 flex-col gap-1 border-b border-border px-5 pt-4 pb-3.5 pr-14',
        className,
      )}
      {...props}
    />
  );
}

export function DialogTitle({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('text-base font-semibold tracking-tight text-foreground', className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-[13px] text-muted-foreground', className)}
      {...props}
    />
  );
}

export function DialogBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-body"
      className={cn('flex-1 min-h-0 overflow-y-auto px-5 py-4', className)}
      {...props}
    />
  );
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        'flex shrink-0 flex-col-reverse gap-2 border-t border-border bg-surface/60 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end',
        className,
      )}
      {...props}
    />
  );
}
