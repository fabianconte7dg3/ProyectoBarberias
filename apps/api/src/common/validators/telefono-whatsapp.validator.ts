import { registerDecorator, type ValidationOptions } from 'class-validator';
import { parsePhoneNumberWithError } from 'libphonenumber-js';
import { eq, inArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';

export const MAX_TELEFONO_CLIENTE = 30;
const FORMATO_TELEFONO_PERMITIDO = /^\+?[0-9\s().-]+$/;

/**
 * Valida y normaliza un número WhatsApp a formato E.164 (`+50761234567`).
 * Usa `libphonenumber-js` (metadatos `min`, idénticos al frontend):
 * acepta local panameño (con o sin guion/espacios), `+507...`, `507...` sin `+`
 * y números internacionales con `+`. Devuelve `null` si es inválido.
 */
export function normalizarTelefonoE164(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_TELEFONO_CLIENTE) return null;
  if (!FORMATO_TELEFONO_PERMITIDO.test(trimmed)) return null;

  try {
    const phoneNumber = parsePhoneNumberWithError(trimmed, 'PA');
    if (!phoneNumber.isValid()) return null;
    return phoneNumber.number;
  } catch {
    return null;
  }
}

export function esTelefonoWhatsappValido(value: unknown): boolean {
  return normalizarTelefonoE164(value) !== null;
}

/**
 * Normaliza un teléfono almacenado (incluidos formatos locales antiguos sin `+507`)
 * a dígitos con código de país para enlaces `wa.me` y envíos de WhatsApp.
 */
export function normalizarTelefonoParaWhatsapp(
  telefono: string | null | undefined,
): string | null {
  if (!telefono) return null;
  const e164 = normalizarTelefonoE164(telefono);
  if (e164) {
    return e164.replace(/\D/g, '');
  }
  const digitos = telefono.replace(/\D/g, '').replace(/^00/, '');
  if (digitos.length < 7) return null;
  if (digitos.length === 7 || digitos.length === 8) {
    return `507${digitos}`;
  }
  return digitos;
}

/**
 * Genera las variantes de solo dígitos equivalentes para comparar un teléfono
 * contra registros antiguos sin migrar (ej. `+50761234567` <-> `61234567`).
 */
export function digitosCandidatosTelefono(telefono: string): string[] {
  const e164 = normalizarTelefonoE164(telefono);
  const baseDigitos = (e164 ?? telefono).replace(/\D/g, '');
  if (!baseDigitos) return [];

  const sinCeros = baseDigitos.replace(/^00/, '');
  const candidatos = new Set<string>([baseDigitos, sinCeros]);

  if (
    sinCeros.startsWith('507') &&
    (sinCeros.length === 10 || sinCeros.length === 11)
  ) {
    const local = sinCeros.slice(3);
    candidatos.add(local);
    candidatos.add(`507${local}`);
    candidatos.add(`00507${local}`);
  } else if (sinCeros.length === 7 || sinCeros.length === 8) {
    candidatos.add(`507${sinCeros}`);
    candidatos.add(`00507${sinCeros}`);
  } else if (sinCeros) {
    candidatos.add(`00${sinCeros}`);
  }

  return Array.from(candidatos).filter(Boolean);
}

/**
 * Condición SQL que compara solo los dígitos de `columna` contra las variantes
 * equivalentes de `telefono`, tratando `507XXXXXXXX` y el local panameño como iguales.
 */
export function condicionCoincidenciaTelefonoDigitos(
  columna: AnyColumn,
  telefono: string,
): SQL {
  const candidatos = digitosCandidatosTelefono(telefono);
  if (candidatos.length === 0) {
    return eq(columna, telefono);
  }
  return inArray(
    sql<string>`regexp_replace(${columna}, '[^0-9]', '', 'g')`,
    candidatos,
  );
}

/**
 * Condiciones SQL para búsqueda parcial por dígitos (`GET /clientes?q=`).
 */
export function condicionesBusquedaTelefonoDigitos(
  columna: AnyColumn,
  query: string,
): SQL[] {
  const digitos = query.replace(/\D/g, '').replace(/^00/, '');
  if (!digitos) return [];

  const digitosCol = sql<string>`regexp_replace(${columna}, '[^0-9]', '', 'g')`;
  const condiciones: SQL[] = [sql`${digitosCol} LIKE ${`%${digitos}%`}`];

  if (digitos.startsWith('507') && digitos.length > 3) {
    if (digitos.length >= 10 || query.trim().startsWith('+507')) {
      condiciones.push(sql`${digitosCol} LIKE ${`%${digitos.slice(3)}%`}`);
    }
    condiciones.push(
      sql`(char_length(${digitosCol}) IN (7, 8) AND ('507' || ${digitosCol}) LIKE ${`%${digitos}%`})`,
    );
  }

  return condiciones;
}

export function IsTelefonoWhatsapp(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isTelefonoWhatsapp',
      target: object.constructor,
      propertyName,
      options: {
        message: 'Verifica el número de teléfono WhatsApp ingresado.',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown) {
          return esTelefonoWhatsappValido(value);
        },
      },
    });
  };
}
