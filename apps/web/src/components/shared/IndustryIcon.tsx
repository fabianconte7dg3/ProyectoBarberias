'use client';

import type { ComponentType } from 'react';
import {
  Briefcase,
  Building2,
  PawPrint,
  Scissors,
  Sparkles,
  Stethoscope,
  Wrench,
  type LucideProps,
} from 'lucide-react';
import { useTenant } from '@/lib/tenant-context';

export function getIndustryIconComponent(industria: string): ComponentType<LucideProps> {
  switch (industria) {
    case 'barberia':
      return Scissors;
    case 'salon_belleza':
    case 'spa_masajes':
      return Sparkles;
    case 'veterinaria':
      return PawPrint;
    case 'clinica_medica':
      return Stethoscope;
    case 'taller_mecanico':
      return Wrench;
    case 'espacio_alquiler':
      return Building2;
    default:
      return Briefcase;
  }
}

/**
 * Ícono representativo del vertical del negocio según `useTenant().industria`.
 */
export function IndustryIcon(props: LucideProps) {
  const { industria } = useTenant();

  switch (industria) {
    case 'barberia':
      return <Scissors aria-hidden="true" {...props} />;
    case 'salon_belleza':
    case 'spa_masajes':
      return <Sparkles aria-hidden="true" {...props} />;
    case 'veterinaria':
      return <PawPrint aria-hidden="true" {...props} />;
    case 'clinica_medica':
      return <Stethoscope aria-hidden="true" {...props} />;
    case 'taller_mecanico':
      return <Wrench aria-hidden="true" {...props} />;
    case 'espacio_alquiler':
      return <Building2 aria-hidden="true" {...props} />;
    default:
      return <Briefcase aria-hidden="true" {...props} />;
  }
}
