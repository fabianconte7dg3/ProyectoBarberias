'use client';

import { useEffect, useState } from 'react';
import { fetchPublic } from '@/lib/api';

export type EstadoTokenActivacion = 'verificando' | 'valido' | 'invalido';

interface ResultadoVerificacion {
  token: string;
  estado: Exclude<EstadoTokenActivacion, 'verificando'>;
}

/**
 * Verifica al montar si el token de activación existe y sigue vigente.
 * - Sin token: devuelve `'invalido'` sin llamar a la API.
 * - Si la API responde `{ valido: false }`: devuelve `'invalido'`.
 * - Si falla por red, 429 u otro error transitorio: hace fallback a `'valido'`
 *   para mostrar el formulario (el envío ya valida el token).
 */
export function useVerificarTokenActivacion(token: string): EstadoTokenActivacion {
  const tokenLimpio = token.trim();
  const [resultado, setResultado] = useState<ResultadoVerificacion | null>(null);

  useEffect(() => {
    if (!tokenLimpio) return;

    let cancelado = false;

    fetchPublic<{ valido: boolean }>('/usuarios/activacion/verificar', {
      method: 'POST',
      body: JSON.stringify({ token: tokenLimpio }),
    })
      .then((res) => {
        if (cancelado) return;
        setResultado({
          token: tokenLimpio,
          estado: res?.valido === true ? 'valido' : 'invalido',
        });
      })
      .catch(() => {
        // Red, 429 u otro error transitorio: mostrar el formulario como respaldo
        if (cancelado) return;
        setResultado({ token: tokenLimpio, estado: 'valido' });
      });

    return () => {
      cancelado = true;
    };
  }, [tokenLimpio]);

  if (!tokenLimpio) {
    return 'invalido';
  }

  if (resultado && resultado.token === tokenLimpio) {
    return resultado.estado;
  }

  return 'verificando';
}
