import React, { useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { KeyRound } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';

interface ResetPinModalProps {
  isOpen: boolean;
  usuario: { id: string; nombreCompleto: string } | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function ResetPinModal({ isOpen, usuario, onClose, onSuccess }: ResetPinModalProps) {
  const [nuevoPin, setNuevoPin] = useState('');
  const [confirmarPin, setConfirmarPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen || !usuario) return null;

  const handleClose = () => {
    if (loading) return;
    const hadSuccess = Boolean(successMsg);
    setNuevoPin('');
    setConfirmarPin('');
    setError('');
    setSuccessMsg('');
    if (hadSuccess) onSuccess();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (nuevoPin.length !== 4 || !/^\d{4}$/.test(nuevoPin)) {
      setError('El nuevo PIN debe tener exactamente 4 dígitos numéricos.');
      return;
    }
    if (nuevoPin !== confirmarPin) {
      setError('Los PINs ingresados no coinciden.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const res = await fetchApi<{ message: string }>(`/usuarios/${usuario.id}/reset-pin`, {
        method: 'POST',
        body: JSON.stringify({ nuevoPin }),
      });
      setSuccessMsg(res.message);
    } catch (err) {
      console.error('Error reseteando PIN:', err);
      setError(mensajeDeError(err) || 'Error al resetear el PIN.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={isOpen && Boolean(usuario)}
      onOpenChange={(open) => {
        if (!open && !loading) handleClose();
      }}
      disablePointerDismissal={loading}
    >
      <DialogContent size="sm" showCloseButton={!loading}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-primary" aria-hidden="true" />
            <span>Resetear PIN de {usuario.nombreCompleto}</span>
          </DialogTitle>
          <DialogDescription>
            Define un nuevo PIN de 4 dígitos. Reemplaza al PIN anterior de inmediato.
          </DialogDescription>
        </DialogHeader>

        {successMsg ? (
          <>
            <DialogBody className="space-y-4">
              <Alert variant="success">{successMsg}</Alert>
              <p className="text-xs text-muted-foreground">
                Comparte el nuevo PIN de forma segura con {usuario.nombreCompleto} para que pueda
                volver a ingresar.
              </p>
            </DialogBody>
            <DialogFooter>
              <Button type="button" onClick={handleClose}>
                Cerrar
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
            <DialogBody className="space-y-4">
              {error && (
                <Alert variant="destructive" onDismiss={() => setError('')}>
                  {error}
                </Alert>
              )}

              <Field label="Nuevo PIN de 4 dígitos" required>
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={nuevoPin}
                  onChange={(e) => setNuevoPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="text-center tracking-[0.75em] text-lg font-mono font-semibold"
                />
              </Field>

              <Field label="Confirmar nuevo PIN" required>
                <Input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={confirmarPin}
                  onChange={(e) => setConfirmarPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="text-center tracking-[0.75em] text-lg font-mono font-semibold"
                />
              </Field>
            </DialogBody>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleClose} disabled={loading}>
                Cancelar
              </Button>
              <Button
                type="submit"
                loading={loading}
                disabled={nuevoPin.length !== 4 || confirmarPin.length !== 4}
              >
                {loading ? 'Reseteando...' : 'Resetear PIN'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
