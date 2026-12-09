'use client';

import { useState } from 'react';
import { fetchApi } from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import { Textarea } from '@/components/ui/textarea';

interface ConsultaDialogProps {
  pacienteId: string;
  pacienteNombre: string;
  citaId?: string;
  /** La cita ya tiene una consulta: avisar para no duplicarla sin querer. */
  yaRegistrada?: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const VACIA = { motivo: '', diagnostico: '', tratamiento: '', proximaRevisionEn: '' };

/** Registrar una consulta sin cobrar. Se monta al abrir. */
export function ConsultaDialog({
  pacienteId,
  pacienteNombre,
  citaId,
  yaRegistrada,
  onClose,
  onCreated,
}: ConsultaDialogProps) {
  const [form, setForm] = useState(VACIA);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const campo = (clave: keyof typeof VACIA) => ({
    value: form[clave],
    onChange: (e: { target: { value: string } }) => {
      const valor = e.target.value;
      setForm((prev) => ({ ...prev, [clave]: valor }));
    },
  });

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    if (!Object.values(form).some((v) => v.trim())) {
      setError('Escribe al menos un dato de la consulta.');
      return;
    }
    setGuardando(true);
    setError('');
    try {
      await fetchApi('/notas-clinicas', {
        method: 'POST',
        body: JSON.stringify({ pacienteId, citaId, ...form }),
      });
      onCreated();
      onClose();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo guardar la consulta.'));
      setGuardando(false);
    }
  };

  return (
    <Dialog
      open
      protegerDatos
      disablePointerDismissal={guardando}
      onOpenChange={(open) => {
        if (!open && !guardando) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Consulta de {pacienteNombre}</DialogTitle>
          <DialogDescription>
            La ven los veterinarios y la dirección. No se edita: para corregir, registra otra.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={guardar} className="flex flex-1 min-h-0 flex-col">
          <DialogBody className="space-y-3">
            {yaRegistrada && (
              <Alert variant="warning">
                Esta cita ya tiene una consulta registrada. Lo que guardes se añade como otra nota.
              </Alert>
            )}
            {error && <Alert variant="destructive">{error}</Alert>}
            <Field
              label="Motivo"
              hint={citaId ? 'Si lo dejas vacío se usa el de la cita.' : undefined}
            >
              <Input maxLength={500} {...campo('motivo')} />
            </Field>
            <Field label="Diagnóstico">
              <Textarea rows={3} maxLength={5000} {...campo('diagnostico')} />
            </Field>
            <Field label="Tratamiento">
              <Textarea rows={3} maxLength={5000} {...campo('tratamiento')} />
            </Field>
            <Field label="Próxima revisión">
              <Input type="date" {...campo('proximaRevisionEn')} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={guardando}>
              Cancelar
            </Button>
            <Button type="submit" loading={guardando}>
              Guardar consulta
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
