'use client';

import { useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';
import type { Medicamento } from '@/lib/clinica';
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

const MAX_MEDICAMENTOS = 20;

const CAMPOS = [
  { clave: 'nombre', label: 'Medicamento', max: 120, requerido: true },
  { clave: 'dosis', label: 'Dosis', max: 100, requerido: true },
  { clave: 'frecuencia', label: 'Frecuencia', max: 100, requerido: true },
  { clave: 'duracion', label: 'Duración', max: 100, requerido: true },
  { clave: 'indicaciones', label: 'Indicaciones del medicamento', max: 300, requerido: false },
] as const;

type Fila = Required<Medicamento> & { key: number };

const filaVacia = (key: number): Fila => ({
  key,
  nombre: '',
  dosis: '',
  frecuencia: '',
  duracion: '',
  indicaciones: '',
});

interface RecetaDialogProps {
  pacienteId: string;
  pacienteNombre: string;
  notaId?: string;
  onClose: () => void;
  onCreated: (recetaId: string) => void;
}

/** Nueva receta. Se monta al abrir. */
export function RecetaDialog({
  pacienteId,
  pacienteNombre,
  notaId,
  onClose,
  onCreated,
}: RecetaDialogProps) {
  const [filas, setFilas] = useState<Fila[]>(() => [filaVacia(0)]);
  const siguienteKey = useRef(1);
  const [indicaciones, setIndicaciones] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    const incompleta = filas.some((f) => CAMPOS.some((c) => c.requerido && !f[c.clave].trim()));
    if (incompleta) {
      setError('Completa medicamento, dosis, frecuencia y duración.');
      return;
    }
    setGuardando(true);
    setError('');
    try {
      const creada = await fetchApi<{ id: string }>('/recetas', {
        method: 'POST',
        body: JSON.stringify({
          pacienteId,
          notaId,
          indicaciones,
          medicamentos: filas.map((f) =>
            Object.fromEntries(CAMPOS.map((c) => [c.clave, f[c.clave]])),
          ),
        }),
      });
      onClose();
      onCreated(creada.id);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo guardar la receta.'));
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
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Receta para {pacienteNombre}</DialogTitle>
          <DialogDescription>No se edita: si hay un error, anúlala y haz otra.</DialogDescription>
        </DialogHeader>
        <form onSubmit={guardar} className="flex flex-1 min-h-0 flex-col">
          <DialogBody className="space-y-4">
            {filas.map((fila, i) => (
              <fieldset key={fila.key} className="rounded-xl border border-border p-3 space-y-3">
                <legend className="px-1 text-xs font-semibold text-muted-foreground">
                  Medicamento {i + 1}
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {CAMPOS.map((c) => (
                    <Field
                      key={c.clave}
                      label={c.label}
                      required={c.requerido}
                      className={c.clave === 'indicaciones' ? 'sm:col-span-2' : undefined}
                    >
                      <Input
                        value={fila[c.clave]}
                        maxLength={c.max}
                        required={c.requerido}
                        onChange={(e) => {
                          const valor = e.target.value;
                          setFilas((prev) =>
                            prev.map((f) => (f.key === fila.key ? { ...f, [c.clave]: valor } : f)),
                          );
                        }}
                      />
                    </Field>
                  ))}
                </div>
                {filas.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setFilas((prev) => prev.filter((f) => f.key !== fila.key))}
                  >
                    <Trash2 aria-hidden="true" />
                    <span>Quitar</span>
                  </Button>
                )}
              </fieldset>
            ))}

            {filas.length < MAX_MEDICAMENTOS && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFilas((prev) => [...prev, filaVacia(siguienteKey.current++)])}
              >
                <Plus aria-hidden="true" />
                <span>Agregar medicamento</span>
              </Button>
            )}

            <Field label="Indicaciones generales">
              <Textarea
                rows={3}
                maxLength={2000}
                value={indicaciones}
                onChange={(e) => setIndicaciones(e.target.value)}
              />
            </Field>
            {error && <Alert variant="destructive">{error}</Alert>}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={guardando}>
              Cancelar
            </Button>
            <Button type="submit" loading={guardando}>
              Guardar receta
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
