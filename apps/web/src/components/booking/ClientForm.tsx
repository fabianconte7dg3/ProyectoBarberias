'use client';

import { parsePhoneNumberWithError } from 'libphonenumber-js';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

interface Props {
  nombre: string;
  telefono: string;
  onChange: (field: 'nombre' | 'telefono', value: string) => void;
}

export function ClientForm({ nombre, telefono, onChange }: Props) {
  let isPhoneValid = true;
  if (telefono.length > 0) {
    try {
      isPhoneValid = parsePhoneNumberWithError(telefono, 'PA').isValid();
    } catch {
      isPhoneValid = false;
    }
  }

  return (
    <section aria-labelledby="booking-client-form-title" className="space-y-4">
      <h3
        id="booking-client-form-title"
        className="text-base font-semibold tracking-tight text-foreground"
      >
        Tus datos
      </h3>

      <div className="space-y-4">
        <Field id="nombre" label="Nombre y apellido" required>
          <Input
            type="text"
            value={nombre}
            onChange={(e) => onChange('nombre', e.target.value)}
            placeholder="Ej. Juan Pérez"
            autoComplete="name"
            className="capitalize"
          />
        </Field>

        <Field
          id="telefono"
          label="WhatsApp"
          hint="Te enviaremos el recordatorio de tu cita por este medio"
          error={telefono.length > 0 && !isPhoneValid ? 'Verifica el número ingresado' : undefined}
          required
        >
          <Input
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            value={telefono}
            onChange={(e) => onChange('telefono', e.target.value)}
            placeholder="6123 4567"
            leadingIcon={<span className="text-xs font-semibold text-muted-foreground">+507</span>}
            className="pl-14 tabular"
          />
        </Field>
      </div>
    </section>
  );
}
