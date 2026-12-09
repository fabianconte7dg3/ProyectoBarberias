'use client';

import { useState } from 'react';
import { Check, Copy, KeyRound, MessageCircle } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';

interface Enlace {
  activationUrl: string;
  adminNombre: string;
  adminEmail: string | null;
}

export function RecuperarAccesoDueno({
  tenantId,
  nombreComercial,
}: {
  tenantId: string;
  nombreComercial: string;
}) {
  const toast = useToast();
  const [confirmando, setConfirmando] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [enlace, setEnlace] = useState<Enlace | null>(null);
  const [copiado, setCopiado] = useState(false);

  const generar = async () => {
    setGenerando(true);
    try {
      const res = await fetchApi<Enlace>(`/super-admin/tenants/${tenantId}/recuperar-admin`, {
        method: 'POST',
      });
      setCopiado(false);
      setEnlace(res);
      setConfirmando(false);
    } catch (err) {
      toast.error('No se pudo generar el enlace', mensajeDeError(err));
    } finally {
      setGenerando(false);
    }
  };

  const copiar = async () => {
    if (!enlace) return;
    try {
      await navigator.clipboard.writeText(enlace.activationUrl);
      setCopiado(true);
    } catch {
      toast.error('No se pudo copiar', 'Selecciona el enlace y cópialo a mano.');
    }
  };

  // Sin destinatario: el enlace da acceso a la cuenta, así que el contacto se elige a mano.
  const urlWhatsApp = enlace
    ? `https://wa.me/?text=${encodeURIComponent(
        `Hola ${enlace.adminNombre}, con este enlace pones una contraseña nueva para ${nombreComercial}. Sirve una sola vez y vence en 24 horas: ${enlace.activationUrl}`,
      )}`
    : null;

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setConfirmando(true)}>
        <KeyRound aria-hidden="true" />
        <span>Recuperar acceso del dueño</span>
      </Button>

      <ConfirmDialog
        open={confirmando}
        onOpenChange={setConfirmando}
        title={`¿Recuperar el acceso del dueño de ${nombreComercial}?`}
        description="Se genera un enlace de un solo uso, válido 24 horas, para poner una contraseña nueva. La actual sigue sirviendo hasta que se use, y un enlace anterior deja de valer. Queda registrado en la auditoría."
        confirmLabel="Generar enlace"
        loading={generando}
        onConfirm={generar}
      />

      <Dialog
        open={Boolean(enlace)}
        disablePointerDismissal
        onOpenChange={(open) => {
          if (!open) setEnlace(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Enlace para {enlace?.adminNombre}</DialogTitle>
            <DialogDescription>
              Compártelo solo con el dueño
              {enlace?.adminEmail ? ` (${enlace.adminEmail})` : ''}. No se vuelve a mostrar.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field label="Enlace de un solo uso" hint="Válido por 24 horas.">
              <Input
                type="text"
                readOnly
                value={enlace?.activationUrl ?? ''}
                className="font-mono text-xs"
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            {urlWhatsApp && (
              <a
                href={urlWhatsApp}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: 'outline' })}
              >
                <MessageCircle aria-hidden="true" />
                <span>Elegir contacto en WhatsApp</span>
              </a>
            )}
            <Button type="button" onClick={copiar}>
              {copiado ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              <span>{copiado ? 'Copiado' : 'Copiar enlace'}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
