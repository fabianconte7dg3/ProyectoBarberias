'use client';

import { createContext, useContext, type ComponentProps } from 'react';
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';
import { cn } from '@/lib/utils';

type TabsVariant = 'segmented' | 'underline';

const TabsVariantContext = createContext<TabsVariant>('segmented');

export type TabsProps = ComponentProps<typeof TabsPrimitive.Root>;

/**
 * Pestañas accesibles con navegación por teclado basadas en `@base-ui/react/tabs`.
 */
export function Tabs({ className, ...props }: TabsProps) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn('flex flex-col gap-3', className)}
      {...props}
    />
  );
}

export interface TabsListProps extends ComponentProps<typeof TabsPrimitive.List> {
  variant?: TabsVariant;
}

export function TabsList({
  className,
  variant = 'segmented',
  ...props
}: TabsListProps) {
  return (
    <TabsVariantContext.Provider value={variant}>
      <TabsPrimitive.List
        data-slot="tabs-list"
        className={cn(
          variant === 'segmented'
            ? 'inline-flex items-center gap-1 rounded-lg border border-border bg-surface p-1 w-full sm:w-auto overflow-x-auto'
            : 'flex items-center gap-4 border-b border-border w-full overflow-x-auto',
          className,
        )}
        {...props}
      />
    </TabsVariantContext.Provider>
  );
}

export type TabsTriggerProps = ComponentProps<typeof TabsPrimitive.Tab>;

export function TabsTrigger({ className, ...props }: TabsTriggerProps) {
  const variant = useContext(TabsVariantContext);

  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        'inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-xs sm:text-[13px] font-medium transition-colors outline-none cursor-pointer select-none disabled:pointer-events-none disabled:opacity-50 focus-visible:ring-3 focus-visible:ring-ring/30',
        variant === 'segmented'
          ? 'min-h-11 sm:min-h-8 flex-1 sm:flex-initial rounded-md px-3 text-muted-foreground hover:text-foreground aria-selected:bg-card aria-selected:text-foreground aria-selected:font-semibold aria-selected:border aria-selected:border-border aria-selected:shadow-2xs'
          : 'min-h-11 sm:min-h-10 border-b-2 border-transparent px-1 pb-2.5 pt-2 text-muted-foreground hover:text-foreground aria-selected:border-primary aria-selected:text-foreground aria-selected:font-semibold',
        className,
      )}
      {...props}
    />
  );
}

export type TabsContentProps = ComponentProps<typeof TabsPrimitive.Panel>;

export function TabsContent({ className, ...props }: TabsContentProps) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn('outline-none focus-visible:ring-3 focus-visible:ring-ring/30 rounded-lg', className)}
      {...props}
    />
  );
}
