'use client';

import { createContext, useContext, type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const TableModeContext = createContext(false);

export interface TableProps extends ComponentProps<'table'> {
  /** Convierte filas en tarjetas legibles debajo de `md` usando el prop `label` de `<TableCell>`. */
  mobileCards?: boolean;
  containerClassName?: string;
}

/**
 * Tabla responsiva con soporte para vista en tarjetas en móvil (`mobileCards`) y números tabulares.
 */
export function Table({
  className,
  containerClassName,
  mobileCards = false,
  ...props
}: TableProps) {
  return (
    <TableModeContext.Provider value={mobileCards}>
      <div
        data-slot="table-container"
        className={cn(
          mobileCards
            ? 'w-full md:overflow-x-auto md:rounded-xl md:border md:border-border md:bg-card'
            : 'w-full overflow-x-auto rounded-xl border border-border bg-card',
          containerClassName,
        )}
      >
        <table
          data-slot="table"
          className={cn(
            'w-full border-collapse text-left text-sm tabular',
            mobileCards && 'block md:table',
            className,
          )}
          {...props}
        />
      </div>
    </TableModeContext.Provider>
  );
}

export function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  const mobileCards = useContext(TableModeContext);
  return (
    <thead
      data-slot="table-header"
      className={cn(
        'border-b border-border bg-surface text-xs font-medium text-muted-foreground',
        mobileCards && 'hidden md:table-header-group',
        className,
      )}
      {...props}
    />
  );
}

export function TableBody({ className, ...props }: ComponentProps<'tbody'>) {
  const mobileCards = useContext(TableModeContext);
  return (
    <tbody
      data-slot="table-body"
      className={cn(
        'divide-y divide-border',
        mobileCards && 'block space-y-3 divide-y-0 md:table-row-group md:space-y-0 md:divide-y',
        className,
      )}
      {...props}
    />
  );
}

export function TableFooter({ className, ...props }: ComponentProps<'tfoot'>) {
  const mobileCards = useContext(TableModeContext);
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        'border-t border-border bg-surface font-medium',
        mobileCards && 'block md:table-footer-group',
        className,
      )}
      {...props}
    />
  );
}

export function TableRow({ className, ...props }: ComponentProps<'tr'>) {
  const mobileCards = useContext(TableModeContext);
  return (
    <tr
      data-slot="table-row"
      className={cn(
        'transition-colors hover:bg-surface-hover/70',
        mobileCards &&
          'block rounded-xl border border-border bg-card p-3.5 md:table-row md:rounded-none md:border-0 md:p-0',
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        'px-4 py-3 text-xs font-medium text-muted-foreground whitespace-nowrap',
        className,
      )}
      {...props}
    />
  );
}

export interface TableCellProps extends ComponentProps<'td'> {
  /** Etiqueta mostrada a la izquierda de la celda cuando `<Table mobileCards>` está activo en móvil. */
  label?: string;
}

export function TableCell({ className, label, children, ...props }: TableCellProps) {
  const mobileCards = useContext(TableModeContext);

  if (!mobileCards) {
    return (
      <td
        data-slot="table-cell"
        className={cn('px-4 py-3.5 align-middle text-foreground', className)}
        {...props}
      >
        {children}
      </td>
    );
  }

  return (
    <td
      data-slot="table-cell"
      data-label={label}
      className={cn(
        'flex items-center justify-between gap-4 py-1.5 text-sm md:table-cell md:px-4 md:py-3.5 md:align-middle text-foreground',
        className,
      )}
      {...props}
    >
      {label ? (
        <>
          <span className="text-xs font-medium text-muted-foreground shrink-0 md:hidden">
            {label}
          </span>
          <div className="min-w-0 text-right md:text-left">{children}</div>
        </>
      ) : (
        children
      )}
    </td>
  );
}

export function TableCaption({ className, ...props }: ComponentProps<'caption'>) {
  return (
    <caption
      data-slot="table-caption"
      className={cn('py-3 text-xs text-muted-foreground', className)}
      {...props}
    />
  );
}
