import { parsePhoneNumberWithError } from 'libphonenumber-js';

export const MAX_TELEFONO_CLIENTE = 30;
const FORMATO_TELEFONO_PERMITIDO = /^\+?[0-9\s().-]+$/;

/**
 * Valida y normaliza un número WhatsApp a formato E.164 (`+50761234567`).
 * Usa `libphonenumber-js` (metadatos `min`, idénticos al backend):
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
 * a dígitos con código de país para enlaces `wa.me`.
 */
export function normalizarTelefonoWhatsApp(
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

export function construirUrlWhatsApp(
  telefono: string | null | undefined,
  mensaje?: string,
): string | null {
  const normalizado = normalizarTelefonoWhatsApp(telefono);
  if (!normalizado) return null;
  if (!mensaje) return `https://wa.me/${normalizado}`;
  return `https://wa.me/${normalizado}?text=${encodeURIComponent(mensaje)}`;
}

export function digitosCandidatosTelefono(telefono: string): string[] {
  const e164 = normalizarTelefonoE164(telefono);
  const baseDigitos = (e164 ?? telefono).replace(/\D/g, '');
  if (!baseDigitos) return [];

  const sinCeros = baseDigitos.replace(/^00/, '');
  const candidatos = new Set<string>([baseDigitos, sinCeros]);

  if (sinCeros.startsWith('507') && (sinCeros.length === 10 || sinCeros.length === 11)) {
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

export function coincideTelefonoExactoPorDigitos(telA: string, telB: string): boolean {
  const candA = new Set(digitosCandidatosTelefono(telA));
  if (candA.size === 0) return false;
  return digitosCandidatosTelefono(telB).some((d) => candA.has(d));
}

export function coincideBusquedaTelefono(telefono: string, searchTerm: string): boolean {
  const search = searchTerm.trim().toLowerCase();
  if (!search) return true;
  if (telefono.toLowerCase().includes(search)) return true;

  const searchDigitos = searchTerm.replace(/\D/g, '').replace(/^00/, '');
  if (!searchDigitos) return false;

  const telDigitos = telefono.replace(/\D/g, '').replace(/^00/, '');
  if (telDigitos.includes(searchDigitos)) return true;

  if (
    searchDigitos.startsWith('507') &&
    searchDigitos.length > 3 &&
    (searchDigitos.length >= 10 || searchTerm.trim().startsWith('+507'))
  ) {
    if (telDigitos.includes(searchDigitos.slice(3))) return true;
  }

  if (
    (telDigitos.length === 7 || telDigitos.length === 8) &&
    searchDigitos.startsWith('507') &&
    searchDigitos.length > 3
  ) {
    if (`507${telDigitos}`.includes(searchDigitos)) return true;
  }

  return false;
}
