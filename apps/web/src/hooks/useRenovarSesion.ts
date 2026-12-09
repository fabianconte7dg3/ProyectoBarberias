import { useEffect, useRef } from 'react';
import { renovarSesion } from '@/lib/api';

export const RENOVAR_SESION_INTERVALO_MS = 5 * 60_000;

/**
 * Mantiene viva la sesión del panel solo mientras una persona lo usa: renueva ante
 * toques o teclas, como mucho cada 5 minutos. Los refrescos automáticos (agenda,
 * Mi silla) no cuentan como actividad.
 */
export function useRenovarSesion(activo: boolean) {
  const ultimaRef = useRef(0);

  useEffect(() => {
    if (!activo) return;
    const alInteractuar = () => {
      const ahora = Date.now();
      if (ahora - ultimaRef.current < RENOVAR_SESION_INTERVALO_MS) return;
      ultimaRef.current = ahora;
      renovarSesion();
    };
    // En captura: un componente que detenga la propagación no debe ocultar la actividad.
    window.addEventListener('pointerdown', alInteractuar, true);
    window.addEventListener('keydown', alInteractuar, true);
    return () => {
      window.removeEventListener('pointerdown', alInteractuar, true);
      window.removeEventListener('keydown', alInteractuar, true);
    };
  }, [activo]);
}
