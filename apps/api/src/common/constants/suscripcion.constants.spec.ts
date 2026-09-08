import {
  DIAS_TRIAL,
  calcularFinDeTrial,
  diasRestantesDeTrial,
} from './suscripcion.constants';

describe('suscripcion.constants', () => {
  describe('calcularFinDeTrial', () => {
    it('corta la prueba a los 30 días del alta', () => {
      const alta = new Date('2026-09-08T12:00:00Z');
      const fin = calcularFinDeTrial(alta);

      expect(DIAS_TRIAL).toBe(30);
      expect(fin.toISOString().slice(0, 10)).toBe('2026-10-08');
    });

    it('no muta la fecha de alta que recibe', () => {
      const alta = new Date('2026-09-08T12:00:00Z');
      calcularFinDeTrial(alta);

      expect(alta.toISOString()).toBe('2026-09-08T12:00:00.000Z');
    });
  });

  describe('diasRestantesDeTrial', () => {
    it('devuelve null si el negocio ya paga, aunque tenga fecha de trial', () => {
      const enUnaSemana = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      expect(diasRestantesDeTrial(enUnaSemana, true)).toBeNull();
    });

    it('devuelve null si nunca tuvo prueba (tenants anteriores a la migración 0023)', () => {
      expect(diasRestantesDeTrial(null, false)).toBeNull();
      expect(diasRestantesDeTrial(undefined, false)).toBeNull();
    });

    it('cuenta los días que faltan durante la prueba', () => {
      const enTresDias = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

      expect(diasRestantesDeTrial(enTresDias, false)).toBe(3);
    });

    it('devuelve negativo cuando la prueba ya venció — el caso que barre el job diario', () => {
      const hace2Dias = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

      expect(diasRestantesDeTrial(hace2Dias, false)).toBeLessThan(0);
    });

    it('acepta la fecha como string, que es como llega desde el driver de Postgres', () => {
      const enCincoDias = new Date(
        Date.now() + 5 * 24 * 60 * 60 * 1000,
      ).toISOString();

      expect(diasRestantesDeTrial(enCincoDias, false)).toBe(5);
    });
  });
});
