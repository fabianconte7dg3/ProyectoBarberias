'use client';

import React, { useEffect, useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { Award, RefreshCw, Calendar } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { useTenant } from '@/lib/tenant-context';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { StatCard } from '@/components/ui/stat-card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface MiDesempenoData {
  empleadoId: string;
  nombreCompleto: string;
  porcentajeComision: number;
  porcentajeComisionProducto: number;
  rangoFechas: { desde: string; hasta: string };
  totalCitas: number;
  totalFacturado: number;
  comisionServicios: number;
  comisionProductos: number;
  comisionTotal: number;
  propinaTotal: number;
  resumenDiario: Array<{
    fecha: string;
    label: string;
    citas: number;
    facturado: number;
    comision: number;
    propina: number;
  }>;
}

interface MiDesempenoModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function MiDesempenoModal({ isOpen, onClose }: MiDesempenoModalProps) {
  const { terminologiaServicio } = useTenant();
  const [data, setData] = useState<MiDesempenoData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const handleClose = () => {
    setData(null);
    setError('');
    setLoading(true);
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    void (async () => {
      setLoading(true);
      setData(null);
      setError('');
      try {
        const res = await fetchApi<MiDesempenoData>('/reportes/mi-desempeno');
        if (cancelled) return;
        setData(res);
      } catch (err) {
        if (cancelled) return;
        console.error('Error al cargar mi desempeño:', err);
        setError(mensajeDeError(err) || 'Error al obtener tus métricas personales.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) handleClose(); }}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Award size={18} className="text-primary shrink-0" aria-hidden="true" />
            <span>Mi Desempeño &amp; Comisiones Ganadas</span>
          </DialogTitle>
          <DialogDescription>
            Resumen acumulado de tus {terminologiaServicio.toLowerCase()}s, comisiones y propinas en los últimos 30 días.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-5">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <RefreshCw className="animate-spin text-primary" size={24} aria-hidden="true" />
              <span className="text-xs font-medium">
                Cargando tus comisiones y producción...
              </span>
            </div>
          ) : error ? (
            <Alert variant="destructive">{error}</Alert>
          ) : data ? (
            <>
              {/* Saludo & Esquema */}
              <div className="bg-surface border border-border p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-base text-foreground">
                    Hola, {data.nombreCompleto}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Resumen acumulado de tus ingresos y ganancias.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Badge variant="primary" className="tabular">
                    {data.porcentajeComision > 0
                      ? `${data.porcentajeComision}% ${terminologiaServicio}`
                      : '100% Ingresos Directos'}
                  </Badge>
                  {data.porcentajeComisionProducto > 0 && (
                    <Badge variant="neutral" className="tabular">
                      {data.porcentajeComisionProducto}% Prod.
                    </Badge>
                  )}
                </div>
              </div>

              {/* KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard label="Citas Atendidas" value={data.totalCitas} />
                <StatCard
                  label="Facturación Bruta"
                  value={`$${data.totalFacturado.toFixed(2)}`}
                />
                <StatCard
                  label={data.porcentajeComision > 0 ? 'Comisión Total' : 'Ganancia Total'}
                  value={`$${data.comisionTotal.toFixed(2)}`}
                />
                <StatCard
                  label="Propinas"
                  value={`$${data.propinaTotal.toFixed(2)}`}
                />
              </div>

              {/* Desglose diario */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold text-muted-foreground flex items-center gap-2">
                  <Calendar size={14} className="text-primary" aria-hidden="true" />
                  <span>Detalle de Producción Diaria</span>
                </h4>

                {data.resumenDiario.length === 0 ? (
                  <EmptyState
                    icon={<Calendar />}
                    title="Sin actividad registrada en los últimos 30 días"
                    description="Tus citas y ventas cobradas aparecerán automáticamente aquí."
                  />
                ) : (
                  <div className="max-h-64 overflow-y-auto rounded-xl">
                    <Table mobileCards>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Fecha</TableHead>
                          <TableHead className="text-center">Citas</TableHead>
                          <TableHead className="text-right">Facturado</TableHead>
                          <TableHead className="text-right">
                            {data.porcentajeComision > 0 ? 'Comisión' : 'Ganancia'}
                          </TableHead>
                          <TableHead className="text-right">Propinas</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.resumenDiario.map((d) => (
                          <TableRow key={d.fecha}>
                            <TableCell label="Fecha" className="font-medium">
                              {d.label}
                            </TableCell>
                            <TableCell label="Citas" className="md:text-center tabular">
                              {d.citas}
                            </TableCell>
                            <TableCell label="Facturado" className="md:text-right font-semibold tabular">
                              ${d.facturado.toFixed(2)}
                            </TableCell>
                            <TableCell label={data.porcentajeComision > 0 ? 'Comisión' : 'Ganancia'} className="md:text-right font-semibold text-primary tabular">
                              ${d.comision.toFixed(2)}
                            </TableCell>
                            <TableCell label="Propinas" className="md:text-right tabular">
                              ${d.propina.toFixed(2)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </DialogBody>

        <DialogFooter>
          <Button type="button" onClick={handleClose}>
            Entendido
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
