'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface BottomActionProps {
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  /** Resumen opcional mostrado a la izquierda de la acción (ej. precio y duración). */
  summary?: ReactNode;
  className?: string;
}

/**
 * Barra de acción inferior fija para flujos móviles.
 * Reserva automáticamente su altura exacta en el flujo del documento (o como paddingBottom
 * si el contenedor padre es `flex-row`) para que nunca tape el contenido inferior.
 */
export function BottomAction({
  disabled = false,
  onClick,
  children,
  summary,
  className,
}: BottomActionProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const [spacerHeight, setSpacerHeight] = useState<number | null>(null);
  const [isRowParent, setIsRowParent] = useState(false);

  useEffect(() => {
    const barEl = barRef.current;
    const spacerEl = spacerRef.current;
    const parentEl = spacerEl?.parentElement ?? null;
    if (!barEl) return;

    const prevParentPaddingBottom = parentEl ? parentEl.style.paddingBottom : '';

    const syncLayout = () => {
      const measured = Math.ceil(barEl.getBoundingClientRect().height);
      const barHeight = measured > 0 ? measured : 96;
      setSpacerHeight(barHeight);

      if (parentEl && typeof window !== 'undefined') {
        const computed = window.getComputedStyle(parentEl);
        const row =
          (computed.display === 'flex' || computed.display === 'inline-flex') &&
          computed.flexDirection === 'row';
        setIsRowParent(row);
        if (row) {
          parentEl.style.paddingBottom = `${barHeight}px`;
        } else {
          parentEl.style.paddingBottom = prevParentPaddingBottom;
        }
      }
    };

    syncLayout();

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncLayout) : null;
    observer?.observe(barEl);
    if (parentEl) observer?.observe(parentEl);
    window.addEventListener('resize', syncLayout);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncLayout);
      if (parentEl) {
        parentEl.style.paddingBottom = prevParentPaddingBottom;
      }
    };
  }, []);

  return (
    <>
      <div
        ref={spacerRef}
        aria-hidden="true"
        data-slot="bottom-action-spacer"
        className={cn('w-full shrink-0', isRowParent && 'hidden')}
        style={{ height: spacerHeight ? `${spacerHeight}px` : '6rem' }}
      />

      <div
        ref={barRef}
        data-slot="bottom-action"
        className={cn(
          'fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur-md',
          'px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]',
          className,
        )}
      >
        <div
          className={cn(
            'mx-auto flex w-full max-w-md gap-2.5 sm:gap-3',
            summary
              ? 'flex-col min-[430px]:flex-row min-[430px]:items-center justify-between'
              : 'items-center justify-center',
          )}
        >
          {summary && <div className="min-w-0 flex-1">{summary}</div>}

          <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className={cn(
              'inline-flex min-h-11 h-12 items-center justify-center gap-2 rounded-xl px-5 text-[15px] font-semibold transition-colors outline-none select-none cursor-pointer focus-visible:ring-3 focus-visible:ring-ring/30',
              summary ? 'w-full min-[430px]:w-auto shrink-0' : 'w-full',
              disabled
                ? 'cursor-not-allowed bg-muted text-muted-foreground opacity-70'
                : 'bg-primary text-primary-foreground hover:bg-primary/90 active:translate-y-px',
            )}
          >
            {children}
          </button>
        </div>
      </div>
    </>
  );
}
