'use client';

import { ErrorFallback } from '@/components/shared/ErrorFallback';

export default function TenantError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return <ErrorFallback error={error} retry={retry} />;
}
