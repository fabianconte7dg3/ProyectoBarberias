'use client';

import { useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';

export interface Plan {
  id: string;
  nombre: string;
  /** Decimal de Postgres: llega como string ("29.99"), no como number. */
  precioMensual: string;
  limiteEmpleados: number;
}

/**
 * Catálogo de planes para los selectores de la consola SuperAdmin.
 *
 * Lee `GET /super-admin/planes` en vez de repetir nombres y precios en cada componente:
 * antes estaban hardcodeados en dos lugares y se desincronizaron de la tabla `planes` y
 * de docs/01-vision-y-plan/Estrategia_Precios.md (mostraban $29 y $79, y al plan `pro`
 * no había forma de asignarlo desde la UI).
 */
export function usePlanes() {
  const [planes, setPlanes] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;

    (async () => {
      try {
        const data = await fetchApi<Plan[]>('/super-admin/planes');
        if (!cancelado) setPlanes(data || []);
      } catch (err) {
        const mensaje = err instanceof Error ? err.message : 'No se pudieron cargar los planes';
        if (!cancelado) setError(mensaje);
      } finally {
        if (!cancelado) setLoading(false);
      }
    })();

    return () => {
      cancelado = true;
    };
  }, []);

  return { planes, loading, error };
}

/** "Plan Starter (1 a 3 Empleados)" + precio → etiqueta completa del selector. */
export function etiquetaPlan(plan: Plan): string {
  return `${plan.nombre} - $${plan.precioMensual}/mo`;
}

/**
 * Versión compacta para el selector de la tabla de tenants, que vive en una celda:
 * saca el paréntesis del nombre ("Plan Starter (1 a 3 Empleados)" → "Plan Starter").
 */
export function etiquetaPlanCorta(plan: Plan): string {
  return `${plan.nombre.replace(/\s*\(.*\)\s*$/, '')} ($${plan.precioMensual}/mo)`;
}
