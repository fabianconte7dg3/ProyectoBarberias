'use client';

import React, { useState, useEffect } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { DollarSign, QrCode, ShoppingBag, Plus, Minus } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { idAleatorio } from '@/lib/id-aleatorio';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';

interface VentaMostradorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

interface ProductoCatalog {
  id: string;
  nombre: string;
  precioVenta: number;
  stockActual: number;
  activo: boolean;
}

interface ItemProductoSeleccionado {
  productoId: string;
  nombre: string;
  precioVenta: number;
  cantidad: number;
  stockActual: number;
}

type MetodoPago = 'efectivo' | 'yappy' | 'mixto';

export function VentaMostradorModal({ isOpen, onClose, onSuccess }: VentaMostradorModalProps) {
  const [metodoPago, setMetodoPago] = useState<MetodoPago>('efectivo');
  const [montoEfectivo, setMontoEfectivo] = useState<string>('');
  const [catalogProductos, setCatalogProductos] = useState<ProductoCatalog[]>([]);
  const [productosSeleccionados, setProductosSeleccionados] = useState<ItemProductoSeleccionado[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    let cancelado = false;
    (async () => {
      try {
        const res = await fetchApi<ProductoCatalog[]>('/productos');
        if (!cancelado) setCatalogProductos(res.filter((p) => p.activo && p.stockActual > 0));
      } catch (err) {
        console.error('Error cargando catálogo de productos:', err);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [isOpen]);

  const resetForm = () => {
    setMetodoPago('efectivo');
    setMontoEfectivo('');
    setProductosSeleccionados([]);
    setError('');
  };

  const handleClose = () => {
    if (isLoading) return;
    resetForm();
    onClose();
  };

  if (!isOpen) return null;

  const totalVenta = productosSeleccionados.reduce(
    (acc, p) => acc + p.precioVenta * p.cantidad,
    0,
  );

  const efectivoCentavos = Math.round((parseFloat(montoEfectivo) || 0) * 100);
  const totalCentavos = Math.round(totalVenta * 100);
  const vueltoCentavos = Math.max(0, efectivoCentavos - totalCentavos);
  const vuelto = (vueltoCentavos / 100).toFixed(2);

  const handleAddProducto = (prodId: string) => {
    const p = catalogProductos.find((item) => item.id === prodId);
    if (!p) return;

    setProductosSeleccionados((prev) => {
      const exist = prev.find((item) => item.productoId === prodId);
      if (exist) {
        if (exist.cantidad >= p.stockActual) return prev;
        return prev.map((item) =>
          item.productoId === prodId ? { ...item, cantidad: item.cantidad + 1 } : item,
        );
      }
      return [
        ...prev,
        {
          productoId: p.id,
          nombre: p.nombre,
          precioVenta: p.precioVenta,
          cantidad: 1,
          stockActual: p.stockActual,
        },
      ];
    });
  };

  const handleRemoveProducto = (prodId: string) => {
    setProductosSeleccionados((prev) => {
      const exist = prev.find((item) => item.productoId === prodId);
      if (exist && exist.cantidad > 1) {
        return prev.map((item) =>
          item.productoId === prodId ? { ...item, cantidad: item.cantidad - 1 } : item,
        );
      }
      return prev.filter((item) => item.productoId !== prodId);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    if (productosSeleccionados.length === 0) {
      setError('Debes seleccionar al menos un producto para vender');
      return;
    }

    const efectivoNum = parseFloat(montoEfectivo);
    if (metodoPago === 'efectivo' && Number.isFinite(efectivoNum) && efectivoNum < 0) {
      setError('El efectivo ingresado no puede ser negativo');
      return;
    }

    if (metodoPago === 'efectivo' && efectivoCentavos < totalCentavos) {
      setError('El efectivo ingresado es menor al total de la venta');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const idempotencyKey = `tx_mostrador_${idAleatorio()}`;

      await fetchApi('/transacciones/mostrador', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey,
          metodoPago,
          montoEfectivoIngresado: metodoPago === 'efectivo' ? parseFloat(montoEfectivo) : undefined,
          productosAdicionales: productosSeleccionados.map((p) => ({
            productoId: p.productoId,
            cantidad: p.cantidad,
          })),
        }),
      });

      resetForm();
      onSuccess();
      onClose();
    } catch (err) {
      console.error('Error procesando venta de mostrador:', err);
      setError(mensajeDeError(err) || 'Error al procesar la venta');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
      disablePointerDismissal={isLoading}
    >
      <DialogContent size="md" className="overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShoppingBag className="size-4 text-primary shrink-0" aria-hidden="true" />
            <span>Venta directa de mostrador</span>
          </DialogTitle>
          <DialogDescription>
            Registra una venta rápida de productos sin cita asociada.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-1 min-h-0 flex-col">
          <DialogBody className="space-y-4">
            {error && <Alert variant="destructive">{error}</Alert>}

            <Field label="Seleccionar productos a vender">
              {catalogProductos.length > 0 ? (
                <Select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) {
                      handleAddProducto(e.target.value);
                      e.target.value = '';
                    }
                  }}
                >
                  <option value="">+ Seleccionar producto del catálogo...</option>
                  {catalogProductos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} (${p.precioVenta.toFixed(2)}) · Disponibles: {p.stockActual}
                    </option>
                  ))}
                </Select>
              ) : (
                <p className="text-xs text-muted-foreground">No hay productos en inventario.</p>
              )}
            </Field>

            {productosSeleccionados.length > 0 && (
              <div className="rounded-xl border border-border bg-surface p-3 space-y-2">
                {productosSeleccionados.map((p) => (
                  <div
                    key={p.productoId}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-medium text-foreground truncate min-w-0">
                      {p.nombre}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        onClick={() => handleRemoveProducto(p.productoId)}
                        aria-label={`Disminuir ${p.nombre}`}
                      >
                        <Minus className="size-3" aria-hidden="true" />
                      </Button>
                      <span className="w-6 text-center font-semibold tabular">{p.cantidad}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        onClick={() => handleAddProducto(p.productoId)}
                        aria-label={`Aumentar ${p.nombre}`}
                      >
                        <Plus className="size-3" aria-hidden="true" />
                      </Button>
                      <span className="w-16 text-right font-semibold text-foreground tabular">
                        ${(p.precioVenta * p.cantidad).toFixed(2)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Total venta */}
            <div className="rounded-xl border border-primary-border bg-primary-soft px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-foreground">Total venta</span>
              <span className="text-xl font-semibold text-primary tabular">
                ${totalVenta.toFixed(2)}
              </span>
            </div>

            {/* Método de pago */}
            <div className="space-y-2">
              <span className="text-[13px] font-medium text-foreground block">Método de pago</span>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMetodoPago('efectivo')}
                  aria-pressed={metodoPago === 'efectivo'}
                  className={cn(
                    'min-h-14 rounded-xl border px-3 py-2.5 flex flex-col items-center justify-center gap-1 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                    metodoPago === 'efectivo'
                      ? 'border-primary bg-primary-soft text-primary font-semibold'
                      : 'border-border bg-card text-muted-foreground hover:bg-surface-hover hover:text-foreground',
                  )}
                >
                  <DollarSign className="size-4" aria-hidden="true" />
                  <span>Efectivo</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMetodoPago('yappy')}
                  aria-pressed={metodoPago === 'yappy'}
                  className={cn(
                    'min-h-14 rounded-xl border px-3 py-2.5 flex flex-col items-center justify-center gap-1 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                    metodoPago === 'yappy'
                      ? 'border-primary bg-primary-soft text-primary font-semibold'
                      : 'border-border bg-card text-muted-foreground hover:bg-surface-hover hover:text-foreground',
                  )}
                >
                  <QrCode className="size-4" aria-hidden="true" />
                  <span>Yappy</span>
                </button>
              </div>
            </div>

            {/* Pago en efectivo */}
            {metodoPago === 'efectivo' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-border bg-surface p-3.5">
                <Field label="Efectivo recibido">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder={`Ej. ${totalVenta.toFixed(2)}`}
                    value={montoEfectivo}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '' || Number(val) >= 0) setMontoEfectivo(val);
                    }}
                    className="tabular font-semibold"
                  />
                </Field>

                <div className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-foreground">Vuelto / Cambio</span>
                  <div className="min-h-11 h-11 rounded-lg border border-border bg-card px-3.5 flex items-center text-sm font-semibold text-success tabular">
                    ${vuelto}
                  </div>
                </div>
              </div>
            )}
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose} disabled={isLoading}>
              Cancelar
            </Button>
            <Button
              type="submit"
              loading={isLoading}
              disabled={productosSeleccionados.length === 0}
            >
              {isLoading ? 'Procesando...' : `Cobrar ($${totalVenta.toFixed(2)})`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
