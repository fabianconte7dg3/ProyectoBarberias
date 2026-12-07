'use client';

import { useState } from 'react';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  MAX_NOMBRE_CLIENTE,
  MAX_TELEFONO_CLIENTE,
  reservaClienteSchema,
} from '@/lib/types';

interface Props {
  nombre: string;
  telefono: string;
  onChange: (field: 'nombre' | 'telefono', value: string) => void;
}

export function ClientForm({ nombre, telefono, onChange }: Props) {
  const [nombreTouched, setNombreTouched] = useState(false);
  const [telefonoTouched, setTelefonoTouched] = useState(false);

  const nombreResult = reservaClienteSchema.shape.nombre.safeParse(nombre);
  const nombreError =
    (nombre.length > 0 || nombreTouched) && !nombreResult.success
      ? nombreResult.error.issues[0]?.message
      : undefined;

  const telefonoResult = reservaClienteSchema.shape.telefono.safeParse(telefono);
  const telefonoError =
    (telefono.length > 0 || telefonoTouched) && !telefonoResult.success
      ? telefonoResult.error.issues[0]?.message
      : undefined;

  return (
    <section aria-labelledby="booking-client-form-title" className="space-y-4">
      <h3
        id="booking-client-form-title"
        className="text-base font-semibold tracking-tight text-foreground"
      >
        Tus datos
      </h3>

      <div className="space-y-4">
        <Field id="nombre" label="Nombre y apellido" error={nombreError} required>
          <Input
            type="text"
            value={nombre}
            onChange={(e) => onChange('nombre', e.target.value)}
            onBlur={() => setNombreTouched(true)}
            maxLength={MAX_NOMBRE_CLIENTE}
            placeholder="Ej. Juan Pérez"
            autoComplete="name"
            className="capitalize"
          />
        </Field>

        <Field
          id="telefono"
          label="WhatsApp"
          hint="Te enviaremos el recordatorio de tu cita por este medio"
          error={telefonoError}
          required
        >
          <Input
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            value={telefono}
            onChange={(e) => onChange('telefono', e.target.value)}
            onBlur={() => setTelefonoTouched(true)}
            maxLength={MAX_TELEFONO_CLIENTE}
            placeholder="6123 4567"
            leadingIcon={<span className="text-xs font-semibold text-muted-foreground">+507</span>}
            className="pl-14 tabular"
          />
        </Field>
      </div>
    </section>
  );
}
