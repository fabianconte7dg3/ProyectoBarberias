import { describe, it, expect } from 'vitest';
import { tieneCarnetSalud } from './industrias';
import {
  calcularEdadMascota,
  combinarSugerenciasNombre,
  construirMensajeProximaDosis,
  extraerDosisPendientesFicha,
  extraerProximasDosisPublico,
  formatPesoLbYKg,
  normalizarTelefonoWhatsApp,
  sumarAtajoProximaDosis,
  sumarDiasFecha,
  VACUNAS_COMUNES,
} from './carnet-salud';

describe('carnet-salud helpers', () => {
  it('tieneCarnetSalud solo habilita veterinaria', () => {
    expect(tieneCarnetSalud('veterinaria')).toBe(true);
    expect(tieneCarnetSalud('barberia')).toBe(false);
    expect(tieneCarnetSalud('clinica_medica')).toBe(false);
    expect(tieneCarnetSalud('salon_belleza')).toBe(false);
  });

  it('calcula edad de la mascota en años, meses o días', () => {
    expect(calcularEdadMascota('2023-05-10', '2026-12-07')).toBe('3 años');
    expect(calcularEdadMascota('2025-09-01', '2026-12-07')).toBe('1 año y 3 meses');
    expect(calcularEdadMascota('2026-07-10', '2026-12-07')).toBe('4 meses');
    expect(calcularEdadMascota('2026-11-25', '2026-12-07')).toBe('12 días');
    expect(calcularEdadMascota('2027-01-01', '2026-12-07')).toBeNull();
    expect(calcularEdadMascota(null, '2026-12-07')).toBeNull();
  });

  it('calcula atajos de próxima dosis respetando calendario y fin de mes', () => {
    expect(sumarAtajoProximaDosis('2026-12-07', '3w')).toBe('2026-12-28');
    expect(sumarAtajoProximaDosis('2026-01-31', '1m')).toBe('2026-02-28');
    expect(sumarAtajoProximaDosis('2024-02-29', '1y')).toBe('2025-02-28');
    expect(sumarAtajoProximaDosis('2026-06-15', '3m')).toBe('2026-09-15');
    expect(sumarDiasFecha('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('formatea peso en lb y kg correctamente', () => {
    expect(formatPesoLbYKg(22)).toBe('22 lb (10 kg)');
    expect(formatPesoLbYKg(25.5)).toBe('25.5 lb (11.6 kg)');
    expect(formatPesoLbYKg(8.25)).toBe('8.25 lb (3.7 kg)');
  });

  it('normaliza teléfonos panameños, quita prefijo 00, rechaza <7 dígitos y construye mensaje de WhatsApp', () => {
    expect(normalizarTelefonoWhatsApp('6123-4567')).toBe('50761234567');
    expect(normalizarTelefonoWhatsApp('+507 6123-4567')).toBe('50761234567');
    expect(normalizarTelefonoWhatsApp('00507 6123-4567')).toBe('50761234567');
    expect(normalizarTelefonoWhatsApp('00 6123-4567')).toBe('50761234567');
    expect(normalizarTelefonoWhatsApp('123456')).toBeNull();
    expect(normalizarTelefonoWhatsApp('0012345')).toBeNull();

    const msgVencida = construirMensajeProximaDosis({
      clienteNombre: 'María Pérez',
      nombreNegocio: 'Vet Patitas',
      pacienteNombre: 'Luna',
      tipo: 'vacuna',
      nombreRegistro: 'Rabia',
      proximaDosis: '2026-12-01',
      vencida: true,
      urlReserva: 'https://vet.volumetrixpa.com/reservar',
    });
    expect(msgVencida).toContain('Hola María Pérez, le escribimos de Vet Patitas.');
    expect(msgVencida).toContain('A Luna le tocaba la vacuna Rabia');
    expect(msgVencida).toContain('Puede reservar aquí: https://vet.volumetrixpa.com/reservar');

    const msgProxima = construirMensajeProximaDosis({
      clienteNombre: 'Carlos',
      nombreNegocio: 'Vet Patitas',
      pacienteNombre: 'Max',
      tipo: 'desparasitacion',
      nombreRegistro: 'NexGard Spectra',
      proximaDosis: '2026-12-20',
      vencida: false,
      urlReserva: 'https://vet.volumetrixpa.com/reservar',
    });
    expect(msgProxima).toContain('A Max le toca la desparasitación NexGard Spectra');
  });

  it('combina sugerencias sin duplicar por tildes o mayúsculas', () => {
    const sugerencias = combinarSugerenciasNombre(['rabia', 'Parvovirus'], VACUNAS_COMUNES);
    expect(sugerencias[0]).toBe('rabia');
    expect(sugerencias[1]).toBe('Parvovirus');
    expect(sugerencias.filter((s) => s.toLowerCase() === 'rabia')).toHaveLength(1);
    expect(sugerencias).toContain('Séxtuple');
  });

  it('extrae próximas dosis públicas tomando solo la más reciente por vacuna/desparasitación', () => {
    const proximas = extraerProximasDosisPublico(
      [
        // Ya ordenada más reciente primero
        {
          tipo: 'vacuna',
          fecha: '2026-11-01',
          nombre: 'Rabia',
          lote: null,
          pesoLb: null,
          temperaturaC: null,
          proximaDosis: '2027-11-01',
          externo: false,
          profesional: 'Dra. Ana',
        },
        {
          tipo: 'vacuna',
          fecha: '2025-11-01',
          nombre: 'rabia',
          lote: null,
          pesoLb: null,
          temperaturaC: null,
          proximaDosis: '2026-11-01', // superada por la dosis 2026-11-01
          externo: false,
          profesional: 'Dra. Ana',
        },
        {
          tipo: 'desparasitacion',
          fecha: '2026-09-01',
          nombre: 'NexGard',
          lote: null,
          pesoLb: null,
          temperaturaC: null,
          proximaDosis: '2026-12-01',
          externo: false,
          profesional: 'Dra. Ana',
        },
      ],
      '2026-12-07',
    );

    expect(proximas).toHaveLength(2);
    expect(proximas[0].nombre).toBe('NexGard');
    expect(proximas[0].vencida).toBe(true);
    expect(proximas[1].nombre).toBe('Rabia');
    expect(proximas[1].proximaDosis).toBe('2027-11-01');
    expect(proximas[1].vencida).toBe(false);
  });

  it('extraerDosisPendientesFicha aplica regla del más reciente y ventana de 30 días', () => {
    const pendientes = extraerDosisPendientesFicha(
      [
        {
          id: 'r-rabia-nueva',
          tipo: 'vacuna',
          fecha: '2026-12-01',
          nombre: '  Rábia ',
          lote: null,
          fechaCaducidad: null,
          pesoLb: null,
          temperaturaC: null,
          proximaDosis: '2027-12-01', // fuera de ventana -> oculta la vieja
          notas: null,
          externo: false,
          empleadoId: 'u1',
          empleadoNombre: null,
          avisoEnviadoAt: null,
          anuladoAt: null,
          createdAt: '2026-12-01T10:00:00Z',
        },
        {
          id: 'r-rabia-vieja',
          tipo: 'vacuna',
          fecha: '2025-12-01',
          nombre: 'rabia',
          lote: null,
          fechaCaducidad: null,
          pesoLb: null,
          temperaturaC: null,
          proximaDosis: '2026-12-01',
          notas: null,
          externo: false,
          empleadoId: 'u1',
          empleadoNombre: null,
          avisoEnviadoAt: null,
          anuladoAt: null,
          createdAt: '2025-12-01T10:00:00Z',
        },
        {
          id: 'r-sextuple-anulada',
          tipo: 'vacuna',
          fecha: '2026-12-05',
          nombre: 'Séxtuple',
          lote: null,
          fechaCaducidad: null,
          pesoLb: null,
          temperaturaC: null,
          proximaDosis: '2026-12-20',
          notas: null,
          externo: false,
          empleadoId: 'u1',
          empleadoNombre: null,
          avisoEnviadoAt: null,
          anuladoAt: '2026-12-06T00:00:00Z',
          createdAt: '2026-12-05T10:00:00Z',
        },
        {
          id: 'r-nexgard',
          tipo: 'desparasitacion',
          fecha: '2026-11-15',
          nombre: 'NexGard',
          lote: null,
          fechaCaducidad: null,
          pesoLb: null,
          temperaturaC: null,
          proximaDosis: '2026-12-15',
          notas: null,
          externo: false,
          empleadoId: 'u1',
          empleadoNombre: null,
          avisoEnviadoAt: null,
          anuladoAt: null,
          createdAt: '2026-11-15T10:00:00Z',
        },
      ],
      30,
      '2026-12-07',
    );

    expect(pendientes).toHaveLength(1);
    expect(pendientes[0]).toMatchObject({
      registroId: 'r-nexgard',
      nombre: 'NexGard',
      proximaDosis: '2026-12-15',
      vencida: false,
    });
  });
});
