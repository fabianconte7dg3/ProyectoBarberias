import { describe, it, expect, afterEach, vi } from 'vitest';
import { calcularSlotsDisponibles, type DisponibilidadDia } from './disponibilidad';

// Fecha fija lejos en el futuro: nunca coincide con "hoy" al correr los tests (evita el filtro de
// isPast) excepto en el test que explícitamente lo prueba con el reloj mockeado.
const FECHA_FUTURA = '2099-06-15';

describe('calcularSlotsDisponibles', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('genera slots cada 30 min que caben en la jornada, sin almuerzo ni ocupados', () => {
    const disp: DisponibilidadDia = {
      disponible: true,
      jornada: { inicio: '09:00:00', fin: '12:00:00' },
      ocupados: [],
      almuerzo: null,
    };
    expect(calcularSlotsDisponibles(FECHA_FUTURA, 30, disp)).toEqual([
      '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
    ]);
  });

  it('excluye únicamente los slots que se solapan con el almuerzo (bordes exactos sí se incluyen)', () => {
    const disp: DisponibilidadDia = {
      disponible: true,
      jornada: { inicio: '09:00:00', fin: '15:00:00' },
      ocupados: [],
      almuerzo: { inicioMinutos: 12 * 60, finMinutos: 13 * 60 }, // 12:00-13:00
    };
    // Servicio de 60 min: 11:00-12:00 termina justo cuando empieza el almuerzo (no se solapa),
    // 13:00-14:00 empieza justo cuando termina (tampoco se solapa) -> ambos deben quedar.
    expect(calcularSlotsDisponibles(FECHA_FUTURA, 60, disp)).toEqual([
      '09:00', '09:30', '10:00', '10:30', '11:00', '13:00', '13:30', '14:00',
    ]);
  });

  it('excluye los slots que se solapan con una cita u otro bloqueo existente', () => {
    const disp: DisponibilidadDia = {
      disponible: true,
      jornada: { inicio: '09:00:00', fin: '11:00:00' },
      ocupados: [
        { tipo: 'cita', id: 'c1', inicio: `${FECHA_FUTURA}T09:30:00`, fin: `${FECHA_FUTURA}T10:00:00` },
      ],
      almuerzo: null,
    };
    expect(calcularSlotsDisponibles(FECHA_FUTURA, 30, disp)).toEqual(['09:00', '10:00', '10:30']);
  });

  it('si el servicio no cabe en la jornada, no devuelve ningún slot', () => {
    const disp: DisponibilidadDia = {
      disponible: true,
      jornada: { inicio: '09:00:00', fin: '10:00:00' },
      ocupados: [],
      almuerzo: null,
    };
    expect(calcularSlotsDisponibles(FECHA_FUTURA, 90, disp)).toEqual([]);
  });

  it('si el día no está disponible o no tiene jornada, devuelve vacío de inmediato', () => {
    const sinJornada: DisponibilidadDia = { disponible: true, jornada: null, ocupados: [], almuerzo: null };
    const noDisponible: DisponibilidadDia = {
      disponible: false,
      jornada: { inicio: '09:00:00', fin: '17:00:00' },
      ocupados: [],
      almuerzo: null,
    };
    expect(calcularSlotsDisponibles(FECHA_FUTURA, 30, sinJornada)).toEqual([]);
    expect(calcularSlotsDisponibles(FECHA_FUTURA, 30, noDisponible)).toEqual([]);
  });

  it('si la fecha elegida es hoy, excluye los horarios que ya pasaron', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2099-06-15T10:15:00-05:00')); // 15 jun 2099, 10:15 hora de Panamá

    const disp: DisponibilidadDia = {
      disponible: true,
      jornada: { inicio: '09:00:00', fin: '12:00:00' },
      ocupados: [],
      almuerzo: null,
    };
    expect(calcularSlotsDisponibles(FECHA_FUTURA, 30, disp)).toEqual(['10:30', '11:00', '11:30']);
  });

  it('interpreta ocupados ISO UTC y "hoy" en America/Panama aunque el navegador tenga otra TZ', () => {
    const tzAnterior = process.env.TZ;
    process.env.TZ = 'Europe/Madrid';
    try {
      vi.useFakeTimers();
      // 2099-06-15 20:15 en Panamá = 2099-06-16 01:15 UTC = 2099-06-16 03:15 en Madrid
      vi.setSystemTime(new Date('2099-06-16T01:15:00.000Z'));

      const disp: DisponibilidadDia = {
        disponible: true,
        jornada: { inicio: '18:00:00', fin: '22:00:00' },
        ocupados: [
          {
            tipo: 'cita',
            id: 'c-utc',
            // 21:00-21:30 hora de Panamá = 02:00-02:30Z del día siguiente
            inicio: '2099-06-16T02:00:00.000Z',
            fin: '2099-06-16T02:30:00.000Z',
          },
        ],
        almuerzo: null,
      };

      expect(calcularSlotsDisponibles('2099-06-15', 30, disp)).toEqual(['20:30', '21:30']);
    } finally {
      if (tzAnterior === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = tzAnterior;
      }
    }
  });

  it('bloquea correctamente todos los días cubiertos por un bloqueo multidía (vacaciones)', () => {
    const dispInicio: DisponibilidadDia = {
      disponible: true,
      jornada: { inicio: '09:00:00', fin: '12:00:00' },
      ocupados: [
        {
          tipo: 'bloqueo',
          id: 'vac-1',
          inicio: '2099-06-15T10:30:00',
          fin: '2099-06-17T10:00:00',
        },
      ],
      almuerzo: null,
    };

    // Primer día: libre hasta 10:30, bloqueado de 10:30 en adelante
    expect(calcularSlotsDisponibles('2099-06-15', 30, dispInicio)).toEqual([
      '09:00',
      '09:30',
      '10:00',
    ]);
    // Día intermedio completo: todo el día bloqueado (antes fallaba si fin tenía hora menor que inicio)
    expect(calcularSlotsDisponibles('2099-06-16', 30, dispInicio)).toEqual([]);
    // Último día: bloqueado hasta las 10:00, libre después
    expect(calcularSlotsDisponibles('2099-06-17', 30, dispInicio)).toEqual([
      '10:00',
      '10:30',
      '11:00',
      '11:30',
    ]);
  });

  it('no ofrece turnos de un día que ya pasó', () => {
    const disp: DisponibilidadDia = {
      disponible: true,
      jornada: { inicio: '09:00:00', fin: '12:00:00' },
      ocupados: [],
      almuerzo: null,
    };
    expect(calcularSlotsDisponibles('2000-01-03', 30, disp)).toEqual([]);
  });
});
