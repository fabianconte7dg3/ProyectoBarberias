import {
  formatFechaHoraPanama,
  formatFechaPanama,
  inicioDiaPanama,
  parseFechaHoraPanama,
  rangoDiaPanama,
} from './panama-time.util';

describe('panama-time.util', () => {
  it('interpreta fechas sin offset como hora de Panamá (-05:00)', () => {
    const d = parseFechaHoraPanama('2026-12-07T10:30:00');
    expect(d.toISOString()).toBe('2026-12-07T15:30:00.000Z');
  });

  it('respeta fechas que ya traen offset explícito Z o -05:00', () => {
    expect(parseFechaHoraPanama('2026-12-07T10:30:00Z').toISOString()).toBe(
      '2026-12-07T10:30:00.000Z',
    );
    expect(
      parseFechaHoraPanama('2026-12-07T10:30:00-05:00').toISOString(),
    ).toBe('2026-12-07T15:30:00.000Z');
  });

  it('calcula inicio/fin del día y formato en Panamá aunque en UTC ya sea el día siguiente', () => {
    // 2026-12-07 22:30 Panamá == 2026-12-08 03:30 UTC
    const instante = new Date('2026-12-08T03:30:00.000Z');
    expect(formatFechaPanama(instante)).toBe('2026-12-07');
    expect(formatFechaHoraPanama(instante)).toBe('2026-12-07 22:30');
    expect(inicioDiaPanama(instante).toISOString()).toBe(
      '2026-12-07T05:00:00.000Z',
    );
    const { fechaYYYYMMDD, inicioDia, finDia } = rangoDiaPanama(
      undefined,
      instante,
    );
    expect(fechaYYYYMMDD).toBe('2026-12-07');
    expect(inicioDia.toISOString()).toBe('2026-12-07T05:00:00.000Z');
    expect(finDia.toISOString()).toBe('2026-12-08T04:59:59.999Z');
  });
});
