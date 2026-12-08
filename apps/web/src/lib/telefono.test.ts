import { describe, it, expect } from 'vitest';
import {
  normalizarTelefonoE164,
  esTelefonoWhatsappValido,
  normalizarTelefonoWhatsApp,
  construirUrlWhatsApp,
  coincideTelefonoExactoPorDigitos,
  coincideBusquedaTelefono,
} from './telefono';

describe('telefono helpers', () => {
  it('valida y normaliza a E.164 local PA, +507, 507 sin + e internacionales con +', () => {
    expect(normalizarTelefonoE164('61234567')).toBe('+50761234567');
    expect(normalizarTelefonoE164(' 6123-4567 ')).toBe('+50761234567');
    expect(normalizarTelefonoE164('6123 4567')).toBe('+50761234567');
    expect(normalizarTelefonoE164('+50761234567')).toBe('+50761234567');
    expect(normalizarTelefonoE164('50761234567')).toBe('+50761234567');
    expect(normalizarTelefonoE164('507 6123-4567')).toBe('+50761234567');
    expect(normalizarTelefonoE164('264-1234')).toBe('+5072641234');
    expect(normalizarTelefonoE164('+1 305 555 0199')).toBe('+13055550199');

    expect(esTelefonoWhatsappValido('61234567')).toBe(true);
    expect(esTelefonoWhatsappValido('123')).toBe(false);
    expect(esTelefonoWhatsappValido('61234567abc')).toBe(false);
    expect(esTelefonoWhatsappValido('13055550199')).toBe(false);
    expect(esTelefonoWhatsappValido('00000000')).toBe(false);
  });

  it('construye enlaces wa.me con código de país incluso para datos antiguos locales', () => {
    expect(normalizarTelefonoWhatsApp('6123-4567')).toBe('50761234567');
    expect(normalizarTelefonoWhatsApp('264-1234')).toBe('5072641234');
    expect(construirUrlWhatsApp('61234567')).toBe('https://wa.me/50761234567');
    expect(construirUrlWhatsApp('+13055550199')).toBe('https://wa.me/13055550199');
  });

  it('compara coincidencias exactas y de búsqueda por dígitos tratando 507XXXXXXXX y local como iguales', () => {
    expect(coincideTelefonoExactoPorDigitos('+50761234567', '6123-4567')).toBe(true);
    expect(coincideTelefonoExactoPorDigitos('6123-4567', '50761234567')).toBe(true);
    expect(coincideTelefonoExactoPorDigitos('1234', '1234')).toBe(true);
    expect(coincideTelefonoExactoPorDigitos('+50761234567', '6123')).toBe(false);

    expect(coincideBusquedaTelefono('6123-4567', '61234567')).toBe(true);
    expect(coincideBusquedaTelefono('6123-4567', '+507 6123-4567')).toBe(true);
    expect(coincideBusquedaTelefono('+50761234567', '6123-4567')).toBe(true);
    expect(coincideBusquedaTelefono('6123-4567', '9999')).toBe(false);
  });
});
