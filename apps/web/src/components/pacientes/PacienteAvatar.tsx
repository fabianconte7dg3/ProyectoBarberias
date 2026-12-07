'use client';

import React, { useEffect, useState } from 'react';
import { PawPrint } from 'lucide-react';
import { fetchApiBlob } from '@/lib/api';
import { cn } from '@/lib/utils';

const TAMANOS = {
  sm: 'size-10 rounded-lg',
  md: 'size-14 rounded-xl',
  lg: 'size-20 sm:size-24 rounded-2xl',
} as const;

const ICONOS = { sm: 'size-5', md: 'size-7', lg: 'size-10' } as const;

export interface PacienteAvatarProps {
  /** URL directa de la imagen (blob: o endpoint público). Si falta, se muestra la huella. */
  src?: string | null;
  nombre?: string;
  size?: keyof typeof TAMANOS;
  className?: string;
}

/** Avatar de mascota: foto si existe, icono de huella en caso contrario o si la imagen falla. */
export function PacienteAvatar({ src, nombre, size = 'sm', className }: PacienteAvatarProps) {
  const [fallo, setFallo] = useState<string | null>(null);
  const mostrar = Boolean(src) && fallo !== src;

  return (
    <div
      className={cn(
        'bg-primary-soft border border-primary-border text-primary flex items-center justify-center shrink-0 overflow-hidden print:border-border',
        TAMANOS[size],
        className,
      )}
    >
      {mostrar ? (
        // eslint-disable-next-line @next/next/no-img-element -- blob:/endpoint con auth, next/image no aplica
        <img
          src={src as string}
          alt={nombre ? `Foto de ${nombre}` : 'Foto de la mascota'}
          className="size-full object-cover"
          onError={() => setFallo(src ?? null)}
        />
      ) : (
        <PawPrint className={ICONOS[size]} aria-hidden="true" />
      )}
    </div>
  );
}

/**
 * Descarga la foto autenticada como blob y libera el object URL al desmontar o
 * cuando cambia la mascota / la versión. `habilitado=false` evita la petición.
 */
export function usePacienteFotoUrl(
  pacienteId: string | null | undefined,
  habilitado: boolean,
  version = 0,
): string | null {
  const [resultado, setResultado] = useState<{ clave: string; url: string | null } | null>(null);
  const clave = `${pacienteId ?? ''}:${version}`;

  useEffect(() => {
    if (!pacienteId || !habilitado) return;
    let activo = true;
    let urlLocal: string | null = null;

    fetchApiBlob(`/pacientes/${pacienteId}/foto`)
      .then((blob) => {
        if (!activo) return;
        urlLocal = blob ? URL.createObjectURL(blob) : null;
        setResultado({ clave, url: urlLocal });
      })
      .catch(() => {
        if (activo) setResultado({ clave, url: null });
      });

    return () => {
      activo = false;
      if (urlLocal) URL.revokeObjectURL(urlLocal);
    };
  }, [pacienteId, habilitado, clave]);

  if (!pacienteId || !habilitado) return null;
  return resultado?.clave === clave ? resultado.url : null;
}

export interface PacienteAvatarAuthProps {
  pacienteId: string | null | undefined;
  /** Si es false no se hace petición y se muestra la huella. undefined = intentar. */
  tieneFoto?: boolean;
  version?: number;
  nombre?: string;
  size?: keyof typeof TAMANOS;
  className?: string;
}

export function PacienteAvatarAuth({
  pacienteId,
  tieneFoto = true,
  version = 0,
  nombre,
  size,
  className,
}: PacienteAvatarAuthProps) {
  const url = usePacienteFotoUrl(pacienteId, tieneFoto, version);
  return <PacienteAvatar src={url} nombre={nombre} size={size} className={className} />;
}
