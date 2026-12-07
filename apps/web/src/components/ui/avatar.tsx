'use client';

import { useState, type ReactNode } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const avatarVariants = cva(
  'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border font-semibold select-none',
  {
    variants: {
      size: {
        sm: 'size-7 text-[11px]',
        md: 'size-9 text-xs',
        lg: 'size-11 text-sm',
      },
      selected: {
        true: 'border-primary bg-primary text-primary-foreground',
        false: 'border-border bg-surface text-foreground',
      },
    },
    defaultVariants: {
      size: 'md',
      selected: false,
    },
  },
);

function getInitials(name?: string): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export interface AvatarProps extends VariantProps<typeof avatarVariants> {
  name?: string;
  src?: string | null;
  alt?: string;
  fallback?: ReactNode;
  className?: string;
}

/**
 * Avatar circular con imagen opcional y fallback automático a iniciales.
 */
export function Avatar({
  name,
  src,
  alt,
  fallback,
  size = 'md',
  selected = false,
  className,
}: AvatarProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <span
      data-slot="avatar"
      className={cn(avatarVariants({ size, selected }), className)}
    >
      {src && !imgError ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt ?? name ?? 'Avatar'}
          className="size-full object-cover"
          onError={() => setImgError(true)}
        />
      ) : (
        <span aria-hidden={!alt}>{fallback ?? getInitials(name)}</span>
      )}
    </span>
  );
}
