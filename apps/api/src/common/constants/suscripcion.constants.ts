/**
 * Suscripción de prueba — ver docs/01-vision-y-plan/Estrategia_Precios.md §2 ("El Gancho").
 *
 * El modelo comercial es 1 mes gratis sin tarjeta, con acceso al 100% de las funciones.
 * No se restringe nada durante la prueba a propósito: el valor del producto recién se ve
 * cuando al dueño le cuadra la caja a fin de mes, así que recortar funciones sabotearía
 * justamente lo que tiene que convencerlo.
 */
export const DIAS_TRIAL = 30;

/** Fecha de corte de la prueba para un tenant que se da de alta ahora. */
export function calcularFinDeTrial(desde: Date = new Date()): Date {
  const fin = new Date(desde);
  fin.setDate(fin.getDate() + DIAS_TRIAL);
  return fin;
}

/**
 * Días que le quedan de prueba a un tenant. `null` cuando no aplica: o ya paga,
 * o nunca tuvo prueba (tenants anteriores a la migración 0023).
 * Negativo significa prueba vencida sin pagar — el caso que barre el job diario.
 */
export function diasRestantesDeTrial(
  trialTerminaEn: Date | string | null | undefined,
  esPagante: boolean,
): number | null {
  if (esPagante || !trialTerminaEn) return null;
  const fin = new Date(trialTerminaEn).getTime();
  return Math.ceil((fin - Date.now()) / (1000 * 60 * 60 * 24));
}
