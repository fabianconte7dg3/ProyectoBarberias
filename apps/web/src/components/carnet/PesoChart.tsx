'use client';

import React from 'react';
import { formatFechaCorta, formatNumeroLimpio, lbAKg } from '@/lib/carnet-salud';

export interface PesoPunto {
  fecha: string;
  pesoLb: number;
}

interface PesoChartProps {
  /** Puntos ordenados cronológicamente (del más antiguo al más reciente). */
  puntos: PesoPunto[];
  className?: string;
}

export function PesoChart({ puntos, className }: PesoChartProps) {
  if (puntos.length < 2) {
    return null;
  }

  const width = 360;
  const height = 140;
  const padLeft = 42;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const pesos = puntos.map((p) => p.pesoLb);
  const minVal = Math.min(...pesos);
  const maxVal = Math.max(...pesos);
  const rawRange = maxVal - minVal;
  const padding = rawRange > 0 ? rawRange * 0.15 : Math.max(1, minVal * 0.1);
  const yMin = Math.max(0, minVal - padding);
  const yMax = maxVal + padding;
  const yRange = yMax - yMin || 1;

  const coords = puntos.map((p, idx) => {
    const x =
      puntos.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (puntos.length - 1)) * plotW;
    const y = padTop + plotH - ((p.pesoLb - yMin) / yRange) * plotH;
    return { x, y, ...p };
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const first = puntos[0];
  const last = puntos[puntos.length - 1];

  return (
    <div className={className}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Gráfica de evolución de peso (${puntos.length} mediciones)`}
        className="w-full h-auto text-primary overflow-visible"
      >
        {/* Líneas guía horizontales */}
        {[0, 0.5, 1].map((ratio) => {
          const y = padTop + plotH * (1 - ratio);
          const labelVal = yMin + yRange * ratio;
          return (
            <g key={ratio}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="var(--border)"
                strokeWidth="1"
                strokeDasharray={ratio === 0 ? undefined : '3 3'}
              />
              <text
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="10"
                fill="var(--muted-foreground)"
              >
                {formatNumeroLimpio(labelVal, 1)} lb
              </text>
            </g>
          );
        })}

        {/* Línea de tendencia */}
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polylinePoints}
        />

        {/* Puntos de medición */}
        {coords.map((c, idx) => (
          <circle
            key={`${c.fecha}-${idx}`}
            cx={c.x}
            cy={c.y}
            r="4"
            fill="var(--card)"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <title>
              {formatFechaCorta(c.fecha)}: {formatNumeroLimpio(c.pesoLb, 1)} lb (
              {formatNumeroLimpio(lbAKg(c.pesoLb), 1)} kg)
            </title>
          </circle>
        ))}

        {/* Etiquetas de fecha inicial y final */}
        <text
          x={padLeft}
          y={height - 6}
          textAnchor="start"
          fontSize="10"
          fill="var(--muted-foreground)"
        >
          {formatFechaCorta(first.fecha)}
        </text>
        <text
          x={width - padRight}
          y={height - 6}
          textAnchor="end"
          fontSize="10"
          fill="var(--muted-foreground)"
        >
          {formatFechaCorta(last.fecha)}
        </text>
      </svg>
    </div>
  );
}
