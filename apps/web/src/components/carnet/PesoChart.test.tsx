import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { PesoChart } from './PesoChart';

describe('PesoChart', () => {
  afterEach(() => {
    cleanup();
  });

  it('no renderiza cuando hay menos de 2 puntos válidos', () => {
    const { container, rerender } = render(<PesoChart puntos={[{ fecha: '2026-01-01', pesoLb: 10 }]} />);
    expect(container.firstChild).toBeNull();

    rerender(
      <PesoChart
        puntos={[
          { fecha: 'fecha-invalida', pesoLb: 10 },
          { fecha: '2026-01-01', pesoLb: 12 },
        ]}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('ubica cada medición en X de forma proporcional a la fecha real y ordena puntos desordenados', () => {
    const { container } = render(
      <PesoChart
        puntos={[
          { fecha: '2026-04-01', pesoLb: 20 },
          { fecha: '2026-01-01', pesoLb: 10 },
          { fecha: '2026-01-11', pesoLb: 12 },
        ]}
      />,
    );

    const svg = screen.getByRole('img', { name: /Gráfica de evolución de peso \(3 mediciones\)/i });
    expect(svg.getAttribute('viewBox')).toBe('0 0 320 144');

    const circles = Array.from(container.querySelectorAll('circle'));
    expect(circles).toHaveLength(3);

    const xs = circles.map((c) => Number(c.getAttribute('cx')));
    expect(xs.every((x) => Number.isFinite(x))).toBe(true);

    // 10 días de 90 días totales -> ~11.1% del recorrido (lejos del punto medio 50%)
    const spanTotal = xs[2] - xs[0];
    const fraccionMedio = (xs[1] - xs[0]) / spanTotal;
    expect(fraccionMedio).toBeGreaterThan(0.08);
    expect(fraccionMedio).toBeLessThan(0.15);
  });

  it('evita división por cero cuando todas las mediciones tienen la misma fecha o el mismo peso', () => {
    const { container } = render(
      <PesoChart
        puntos={[
          { fecha: '2026-06-15', pesoLb: 15 },
          { fecha: '2026-06-15', pesoLb: 15 },
        ]}
      />,
    );

    const circles = Array.from(container.querySelectorAll('circle'));
    expect(circles).toHaveLength(2);
    for (const c of circles) {
      const cx = c.getAttribute('cx');
      const cy = c.getAttribute('cy');
      expect(Number.isFinite(Number(cx))).toBe(true);
      expect(Number.isFinite(Number(cy))).toBe(true);
    }
    expect(circles[0].getAttribute('cx')).toBe(circles[1].getAttribute('cx'));

    const polyline = container.querySelector('polyline');
    expect(polyline?.getAttribute('points')).not.toContain('NaN');

    // Con una sola fecha muestra una única etiqueta centrada (sin duplicar inicio/fin)
    const texts = Array.from(container.querySelectorAll('text')).map((t) => t.textContent ?? '');
    expect(texts.filter((t) => /2026/.test(t))).toHaveLength(1);
  });

  it('mantiene etiquetas legibles para 360px e incluye año solo cuando el rango cruza años', () => {
    const { container, rerender } = render(
      <PesoChart
        puntos={[
          { fecha: '2026-02-01', pesoLb: 10 },
          { fecha: '2026-09-15', pesoLb: 14 },
        ]}
      />,
    );

    const textsMismoAnio = Array.from(container.querySelectorAll('text'));
    for (const t of textsMismoAnio) {
      expect(Number(t.getAttribute('font-size'))).toBeGreaterThanOrEqual(11);
    }
    const ejeMismoAnio = textsMismoAnio.slice(-2).map((t) => t.textContent ?? '');
    expect(ejeMismoAnio.every((txt) => !txt.includes('2026'))).toBe(true);

    rerender(
      <PesoChart
        puntos={[
          { fecha: '2025-11-01', pesoLb: 10 },
          { fecha: '2026-02-15', pesoLb: 14 },
        ]}
      />,
    );

    const ejeCruzaAnios = Array.from(container.querySelectorAll('text'))
      .slice(-2)
      .map((t) => t.textContent ?? '');
    expect(ejeCruzaAnios[0]).toContain('2025');
    expect(ejeCruzaAnios[1]).toContain('2026');
  });
});
