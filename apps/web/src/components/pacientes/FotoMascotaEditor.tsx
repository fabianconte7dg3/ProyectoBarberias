'use client';

import React, { useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import { fetchApi, fetchApiForm } from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';
import { FotoNoLegibleError, prepararFotoMascota } from '@/lib/foto-mascota';
import { PacienteAvatarAuth } from '@/components/pacientes/PacienteAvatar';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface FotoMascotaEditorProps {
  pacienteId: string;
  nombre: string;
  activo: boolean;
  tieneFoto: boolean;
  onCambio: (tieneFoto: boolean) => void;
}

export function FotoMascotaEditor({
  pacienteId,
  nombre,
  activo,
  tieneFoto,
  onCambio,
}: FotoMascotaEditorProps) {
  const camaraRef = useRef<HTMLInputElement | null>(null);
  const galeriaRef = useRef<HTMLInputElement | null>(null);
  const [version, setVersion] = useState(0);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmarQuitar, setConfirmarQuitar] = useState(false);

  async function manejarArchivo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite volver a elegir el mismo archivo
    if (!file) return;

    setProcesando(true);
    setError(null);
    try {
      const jpeg = await prepararFotoMascota(file);
      const form = new FormData();
      form.append('file', jpeg, 'mascota.jpg');
      await fetchApiForm(`/pacientes/${pacienteId}/foto`, form, 'PUT');
      setVersion((v) => v + 1);
      onCambio(true);
    } catch (err) {
      setError(
        err instanceof FotoNoLegibleError
          ? err.message
          : mensajeDeError(err, 'No se pudo subir la foto. Inténtalo de nuevo.'),
      );
    } finally {
      setProcesando(false);
    }
  }

  async function quitar() {
    setProcesando(true);
    setError(null);
    try {
      await fetchApi(`/pacientes/${pacienteId}/foto`, { method: 'DELETE' });
      setVersion((v) => v + 1);
      onCambio(false);
      setConfirmarQuitar(false);
    } catch (err) {
      setConfirmarQuitar(false);
      setError(mensajeDeError(err, 'No se pudo quitar la foto.'));
    } finally {
      setProcesando(false);
    }
  }

  return (
    <div className="flex items-center gap-4 min-w-0">
      <PacienteAvatarAuth
        pacienteId={pacienteId}
        tieneFoto={tieneFoto}
        version={version}
        nombre={nombre}
        size="lg"
      />

      <div className="min-w-0 flex-1 space-y-2">
        {activo ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={procesando}
                onClick={() => camaraRef.current?.click()}
              >
                <Camera aria-hidden="true" />
                <span>Tomar foto</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={procesando}
                onClick={() => galeriaRef.current?.click()}
              >
                <ImagePlus aria-hidden="true" />
                <span>Elegir de la galería</span>
              </Button>
              {tieneFoto && (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive-soft"
                  disabled={procesando}
                  onClick={() => setConfirmarQuitar(true)}
                >
                  <Trash2 aria-hidden="true" />
                  <span>Quitar</span>
                </Button>
              )}
            </div>
            <input
              ref={camaraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              tabIndex={-1}
              aria-label="Tomar foto con la cámara"
              data-testid="foto-input-camara"
              onChange={(e) => void manejarArchivo(e)}
            />
            <input
              ref={galeriaRef}
              type="file"
              accept="image/*"
              className="sr-only"
              tabIndex={-1}
              aria-label="Elegir foto de la galería"
              data-testid="foto-input-galeria"
              onChange={(e) => void manejarArchivo(e)}
            />
            {procesando && (
              <p role="status" className="text-xs text-muted-foreground">
                Procesando foto…
              </p>
            )}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            Mascota inactiva: no se puede cambiar la foto.
          </p>
        )}
        {error && (
          <Alert variant="destructive" title="No se pudo guardar la foto">
            {error}
          </Alert>
        )}
      </div>

      <ConfirmDialog
        open={confirmarQuitar}
        onOpenChange={setConfirmarQuitar}
        title="¿Quitar la foto?"
        description={`Se eliminará la foto de ${nombre}. También dejará de verse en el carnet público.`}
        variant="destructive"
        confirmLabel="Quitar foto"
        loading={procesando}
        onConfirm={() => void quitar()}
      />
    </div>
  );
}
