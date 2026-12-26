'use client';

import React, { useRef, useState } from 'react';
import { Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import { ApiError, fetchApi, fetchApiForm } from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';
import { LogoNoValidoError, prepararLogo, resolverLogoUrl } from '@/lib/logo-negocio';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';

interface LogoNegocioEditorProps {
  /** Ruta del logo subido (relativa a la API, ya versionada) o null si no hay. */
  logoArchivoUrl: string | null;
  /** Enlace externo guardado/en edición (se envía con el resto de la identidad). */
  logoUrlExterno: string;
  onLogoUrlExternoChange: (valor: string) => void;
  /** Se llama tras subir o quitar el archivo, con la nueva ruta (o null). */
  onCambio: (logoArchivoUrl: string | null) => void;
}

export function LogoNegocioEditor({
  logoArchivoUrl,
  logoUrlExterno,
  onLogoUrlExternoChange,
  onCambio,
}: LogoNegocioEditorProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmarQuitar, setConfirmarQuitar] = useState(false);
  const [vistaRota, setVistaRota] = useState<string | null>(null);

  const externo = logoUrlExterno.trim();
  const vista = resolverLogoUrl(logoArchivoUrl) ?? (externo || null);

  async function manejarArchivo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite volver a elegir el mismo archivo
    if (!file) return;

    setProcesando(true);
    setError(null);
    try {
      const { blob, nombre } = await prepararLogo(file);
      const form = new FormData();
      form.append('file', blob, nombre);
      const res = await fetchApiForm<{ logoArchivoUrl: string }>(
        '/usuarios/configuracion/logo',
        form,
        'PUT',
      );
      onCambio(res.logoArchivoUrl);
    } catch (err) {
      if (err instanceof LogoNoValidoError) setError(err.message);
      else if (err instanceof ApiError && err.status === 413) {
        setError('El logo pesa más de 300 KB. Prueba con una imagen más pequeña.');
      } else {
        setError(mensajeDeError(err, 'No se pudo subir el logo. Inténtalo de nuevo.'));
      }
    } finally {
      setProcesando(false);
    }
  }

  async function quitar() {
    setProcesando(true);
    setError(null);
    try {
      await fetchApi('/usuarios/configuracion/logo', { method: 'DELETE' });
      onCambio(null);
      setConfirmarQuitar(false);
    } catch (err) {
      setConfirmarQuitar(false);
      setError(mensajeDeError(err, 'No se pudo quitar el logo.'));
    } finally {
      setProcesando(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 min-w-0">
        {vista && vistaRota !== vista ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={vista}
            alt="Logo del negocio"
            data-testid="logo-vista-previa"
            className="size-20 shrink-0 rounded-lg border border-border bg-surface object-contain"
            onError={() => setVistaRota(vista)}
          />
        ) : (
          <div className="size-20 shrink-0 rounded-lg border border-dashed border-border bg-surface flex items-center justify-center text-muted-foreground">
            <ImageIcon className="size-6" aria-hidden="true" />
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              loading={procesando}
              onClick={() => inputRef.current?.click()}
            >
              {!procesando && <Upload aria-hidden="true" />}
              <span>{logoArchivoUrl ? 'Cambiar logo' : 'Subir logo'}</span>
            </Button>
            {logoArchivoUrl && (
              <Button
                type="button"
                size="sm"
                variant="destructive-soft"
                disabled={procesando}
                onClick={() => setConfirmarQuitar(true)}
              >
                <Trash2 aria-hidden="true" />
                <span>Quitar logo</span>
              </Button>
            )}
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".png,.jpg,.jpeg,image/png,image/jpeg"
            className="sr-only"
            tabIndex={-1}
            aria-label="Elegir archivo de logo"
            data-testid="logo-input-archivo"
            onChange={(e) => void manejarArchivo(e)}
          />
          {procesando && (
            <p role="status" className="text-xs text-muted-foreground">
              Procesando logo…
            </p>
          )}
        </div>
      </div>

      {logoArchivoUrl && externo && (
        <p className="text-xs text-muted-foreground">
          Se usa el archivo subido. El enlace de abajo queda guardado, pero no se muestra mientras
          haya un archivo.
        </p>
      )}

      {error && (
        <Alert variant="destructive" title="No se pudo guardar el logo">
          {error}
        </Alert>
      )}

      <details className="rounded-lg border border-border bg-surface/50">
        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium text-foreground">
          Usar un enlace en vez de un archivo
        </summary>
        <div className="space-y-2 px-3 pb-3">
          <Input
            type="url"
            aria-label="Enlace del logo"
            value={logoUrlExterno}
            onChange={(e) => onLogoUrlExternoChange(e.target.value)}
            placeholder="https://..."
          />
          <p className="text-xs text-muted-foreground">
            Se guarda con el botón «Guardar Identidad del Negocio». Si subes un archivo, el archivo
            tiene prioridad sobre el enlace.
          </p>
        </div>
      </details>

      <ConfirmDialog
        open={confirmarQuitar}
        onOpenChange={setConfirmarQuitar}
        title="¿Quitar el logo?"
        description="Se eliminará el archivo. Si hay un enlace guardado, se usará ese; si no, se mostrará la inicial del negocio."
        variant="destructive"
        confirmLabel="Quitar logo"
        loading={procesando}
        onConfirm={() => void quitar()}
      />
    </div>
  );
}
