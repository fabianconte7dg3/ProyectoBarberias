'use client';

import { ErrorFallback } from '@/components/shared/ErrorFallback';

export default function RootError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return <ErrorFallback error={error} retry={retry} />;
}
