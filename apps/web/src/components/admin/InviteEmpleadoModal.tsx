import React, { useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { UserPlus, Copy, Check } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { useTenant } from '@/lib/tenant-context';
import { buildTenantPublicUrl } from '@/lib/tenant-url';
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
import { Select } from '@/components/ui/select';
import { Alert } from '@/components/ui/alert';

interface InviteEmpleadoModalProps {
  isOpen: boolean;
  tenantSlug: string;
  onClose: () => void;
  onSuccess: () => void;
}

export function InviteEmpleadoModal({
  isOpen,
  tenantSlug,
  onClose,
  onSuccess,
}: InviteEmpleadoModalProps) {
  const { nombreComercial, terminologiaEmpleado, terminologiaServicio } = useTenant();
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [rol, setRol] = useState<'empleado' | 'recepcion'>('empleado');
  const [porcentajeComision, setPorcentajeComision] = useState('60');
  const [porcentajeComisionProducto, setPorcentajeComisionProducto] = useState('0');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activationToken, setActivationToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleClose = () => {
    if (loading) return;
    const hadSuccess = Boolean(activationToken);
    setNombreCompleto('');
    setRol('empleado');
    setPorcentajeComision('60');
    setPorcentajeComisionProducto('0');
    setError('');
    setActivationToken(null);
    setCopied(false);
    if (hadSuccess) onSuccess();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    setLoading(true);
    setError('');

    try {
      const res = await fetchApi<{ message: string; activationToken: string }>(
        '/usuarios/invite',
        {
          method: 'POST',
          body: JSON.stringify({
            nombreCompleto,
            rol,
            porcentajeComision: rol === 'empleado' ? parseFloat(porcentajeComision) : undefined,
            porcentajeComisionProducto:
              rol === 'empleado' ? parseFloat(porcentajeComisionProducto) : undefined,
          }),
        },
      );

      setActivationToken(res.activationToken);
    } catch (err) {
      console.error('Error invitando staff:', err);
      setError(mensajeDeError(err) || 'Error al invitar al integrante del equipo.');
    } finally {
      setLoading(false);
    }
  };

  const activationUrl = activationToken
    ? buildTenantPublicUrl(tenantSlug, `/activar?token=${activationToken}`)
    : '';

  const handleCopyLink = () => {
    if (!activationUrl) return;
    navigator.clipboard.writeText(activationUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !loading) handleClose();
      }}
      disablePointerDismissal={loading}
    >
      <DialogContent size="md" showCloseButton={!loading}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="size-4 text-primary" aria-hidden="true" />
            <span>Invitar {terminologiaEmpleado} / Staff</span>
          </DialogTitle>
          <DialogDescription>
            Genera un enlace de activación para que configure su PIN de acceso.
          </DialogDescription>
        </DialogHeader>

        {!activationToken ? (
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
            <DialogBody className="space-y-4">
              {error && (
                <Alert variant="destructive" onDismiss={() => setError('')}>
                  {error}
                </Alert>
              )}

              <Field label="Nombre completo" required>
                <Input
                  type="text"
                  required
                  placeholder="ej. Mateo Gómez"
                  value={nombreCompleto}
                  onChange={(e) => setNombreCompleto(e.target.value)}
                />
              </Field>

              <Field label={`Rol en ${nombreComercial}`}>
                <Select
                  value={rol}
                  onChange={(e) => setRol(e.target.value as 'empleado' | 'recepcion')}
                >
                  <option value="empleado">
                    {terminologiaEmpleado} ({terminologiaServicio}s &amp; Productos)
                  </option>
                  <option value="recepcion">Recepción / Caja</option>
                </Select>
              </Field>

              {rol === 'empleado' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-border bg-surface p-3.5">
                  <Field label={`Comisión ${terminologiaServicio}s (%)`} required>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      required
                      value={porcentajeComision}
                      onChange={(e) => setPorcentajeComision(e.target.value)}
                      className="font-mono tabular"
                    />
                  </Field>

                  <Field label="Comisión productos (%)" required>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      required
                      value={porcentajeComisionProducto}
                      onChange={(e) => setPorcentajeComisionProducto(e.target.value)}
                      className="font-mono tabular"
                    />
                  </Field>
                </div>
              )}
            </DialogBody>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleClose} disabled={loading}>
                Cancelar
              </Button>
              <Button type="submit" loading={loading}>
                {loading ? 'Generando...' : 'Generar Invitación'}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <>
            <DialogBody className="space-y-4">
              <Alert variant="success">
                ¡Invitación creada con éxito para {nombreCompleto}!
              </Alert>

              <p className="text-xs text-muted-foreground">
                Envía este enlace de activación a {terminologiaEmpleado.toLowerCase()} para que
                ingrese y configure su PIN de acceso de 4 dígitos:
              </p>

              <div className="p-3 bg-surface text-foreground border border-border rounded-xl font-mono text-xs break-all select-all">
                {activationUrl}
              </div>

              <Button type="button" onClick={handleCopyLink} className="w-full">
                {copied ? (
                  <Check className="size-4" aria-hidden="true" />
                ) : (
                  <Copy className="size-4" aria-hidden="true" />
                )}
                <span>
                  {copied ? '¡Enlace copiado al portapapeles!' : 'Copiar enlace de activación'}
                </span>
              </Button>
            </DialogBody>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                onClick={handleClose}
              >
                Cerrar y actualizar lista
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
