import { ReactNode } from 'react';

interface AdminPageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: ReactNode;
  children?: ReactNode;
}

export function AdminPageHeader({
  title,
  description,
  eyebrow,
  children,
}: AdminPageHeaderProps) {
  return (
    <header className="border-b border-border bg-background px-4 sm:px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        {eyebrow && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {eyebrow}
          </div>
        )}
        <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-foreground truncate">
          {title}
        </h1>
        {description && (
          <p className="text-xs sm:text-[13px] text-muted-foreground">{description}</p>
        )}
      </div>
      {children && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {children}
        </div>
      )}
    </header>
  );
}
