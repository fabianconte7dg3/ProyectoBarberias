'use client';

import React from 'react';
import {
  esFechaCalendarioValida,
  formatFechaCorta,
  formatNumeroLimpio,
  lbAKg,
} from '@/lib/carnet-salud';

export interface PesoPunto {
  fecha: string;
  pesoLb: number;
}

interface PesoChartProps {
  /** Puntos de peso (se ordenan cronológicamente si llegan desordenados). */
  puntos: PesoPunto[];
  className?: string;
}

function parseFechaMs(fecha: string): number | null {
  const limpia = fecha.trim();
  if (esFechaCalendarioValida(limpia)) {
    const [y, m, d] = limpia.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  }
  const parsed = Date.parse(limpia);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatFechaEje(fecha: string, incluirAnio: boolean): string {
  if (incluirAnio) {
    return formatFechaCorta(fecha);
  }
  const ms = parseFechaMs(fecha);
  if (ms === null) return fecha;
  return new Date(ms)
    .toLocaleDateString('es-PA', {
      timeZone: 'UTC',
      day: '2-digit',
      month: 'short',
    })
    .replace(/-/g, ' ');
}

export function PesoChart({ puntos, className }: PesoChartProps) {
  const validos = puntos
    .map((p) => ({ ...p, ts: parseFechaMs(p.fecha) }))
    .filter((p): p is PesoPunto & { ts: number } => p.ts !== null && Number.isFinite(p.pesoLb));

  if (validos.length < 2) {
    return null;
  }

  // Orden estable ascendente por fecha real: mediciones del mismo día conservan su orden relativo.
  const ordenados = [...validos].sort((a, b) => a.ts - b.ts);

  const width = 320;
  const height = 144;
  const padLeft = 56;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const pesos = ordenados.map((p) => p.pesoLb);
  const minVal = Math.min(...pesos);
  const maxVal = Math.max(...pesos);
  const rawRange = maxVal - minVal;
  const padding = rawRange > 0 ? rawRange * 0.15 : Math.max(1, minVal * 0.1);
  const yMin = Math.max(0, minVal - padding);
  const yMax = maxVal + padding;
  const yRange = yMax - yMin || 1;

  const minT = ordenados[0].ts;
  const maxT = ordenados[ordenados.length - 1].ts;
  const tSpan = maxT - minT;

  const coords = ordenados.map((p) => {
    const x =
      tSpan === 0
        ? padLeft + plotW / 2
        : padLeft + ((p.ts - minT) / tSpan) * plotW;
    const y = padTop + plotH - ((p.pesoLb - yMin) / yRange) * plotH;
    return { x, y, ...p };
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const first = ordenados[0];
  const last = ordenados[ordenados.length - 1];
  const cruzaAnios =
    new Date(minT).getUTCFullYear() !== new Date(maxT).getUTCFullYear();

  return (
    <div className={className}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Gráfica de evolución de peso (${ordenados.length} mediciones)`}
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
                y={y + 3.5}
                textAnchor="end"
                fontSize="12"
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

        {/* Etiquetas de fecha del rango */}
        {tSpan === 0 ? (
          <text
            x={padLeft + plotW / 2}
            y={height - 6}
            textAnchor="middle"
            fontSize="12"
            fill="var(--muted-foreground)"
          >
            {formatFechaCorta(first.fecha)}
          </text>
        ) : (
          <>
            <text
              x={padLeft}
              y={height - 6}
              textAnchor="start"
              fontSize="12"
              fill="var(--muted-foreground)"
            >
              {formatFechaEje(first.fecha, cruzaAnios)}
            </text>
            <text
              x={width - padRight}
              y={height - 6}
              textAnchor="end"
              fontSize="12"
              fill="var(--muted-foreground)"
            >
              {formatFechaEje(last.fecha, cruzaAnios)}
            </text>
          </>
        )}
      </svg>
    </div>
  );
}
