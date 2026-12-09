'use client';

import React, { useState, useEffect } from 'react';
import { mensajeDeError } from '@/lib/errores';
import {
  DollarSign,
  CreditCard,
  QrCode,
  HeartHandshake,
  Plus,
  Minus,
  ShoppingBag,
  Stethoscope,
  Users,
} from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { idAleatorio } from '@/lib/id-aleatorio';
import { CitaAgenda } from './CitaCard';
import { useTenant } from '@/lib/tenant-context';
import { useAdminStore } from '@/lib/adminStore';
import { requierePaciente, tieneCarnetSalud } from '@/lib/industrias';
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
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';

interface CobrarCitaModalProps {
  cita: CitaAgenda | null;
  // Citas grupales: el resto de citas con el mismo grupoReservaId que `cita` (incluida
  // ella misma), si las hay. Cuando tiene 2+ elementos se muestra el resumen combinado y
  // se cobra todo el grupo en una sola transacción (ver
  // docs/02-arquitectura-y-db/Plan_Multi_Industria_Fase4_CombosGruposTemplates.md §3).
  citasDelGrupo?: CitaAgenda[];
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

export function CobrarCitaModal({
  cita,
  citasDelGrupo,
  isOpen,
  onClose,
  onSuccess,
}: CobrarCitaModalProps) {
  const { terminologiaEmpleado, terminologiaServicio, industria, slug: tenantSlug } = useTenant();
  const currentUser = useAdminStore((state) =>
    !state.tenantSlug || state.tenantSlug === tenantSlug ? state.user : null,
  );
  const esSoporte = useAdminStore((state) => Boolean(state.impersonation?.active));
  const [metodoPago, setMetodoPago] = useState<MetodoPago>('efectivo');
  const [montoEfectivo, setMontoEfectivo] = useState<string>('');
  const [propinaEmpleado, setPropinaEmpleado] = useState<string>('');
  const [rucCliente, setRucCliente] = useState('');
  const [nombreFiscalCliente, setNombreFiscalCliente] = useState('');

  // Multi-industria: nota clínica — solo visible/editable por el empleado
  // asignado a la cita (ver docs/.../Plan_Multi_Industria_Fase3_DatosPorVertical.md §4).
  const [diagnostico, setDiagnostico] = useState('');
  const [tratamiento, setTratamiento] = useState('');
  const [proximaRevisionEn, setProximaRevisionEn] = useState('');

  // Productos catálogo e ítems seleccionados
  const [catalogProductos, setCatalogProductos] = useState<ProductoCatalog[]>([]);
  const [productosSeleccionados, setProductosSeleccionados] = useState<ItemProductoSeleccionado[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  // Con valor: el cobro ya se hizo y la nota clínica quedó sin guardar.
  const [errorNota, setErrorNota] = useState('');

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
    setPropinaEmpleado('');
    setRucCliente('');
    setNombreFiscalCliente('');
    setDiagnostico('');
    setTratamiento('');
    setProximaRevisionEn('');
    setProductosSeleccionados([]);
    setError('');
    setErrorNota('');
  };

  const handleClose = () => {
    if (isLoading) return;
    resetForm();
    onClose();
  };

  if (!isOpen || !cita) return null;

  // Si la consulta ya se registró desde la cita o la ficha, no se vuelve a pedir.
  const mostrarNotaClinica =
    requierePaciente(industria) &&
    !!cita.pacienteId &&
    currentUser?.id === cita.empleadoId &&
    !cita.tieneConsulta &&
    !esSoporte;

  // Cobro grupal: 2+ citas del mismo grupoReservaId cobradas en una sola transacción.
  // No admite productos adicionales (ver TransaccionesService.cobrarGrupo) ni captura de
  // nota clínica por ahora (solo la de `cita`, la principal) — alcance de esta primera versión.
  const esGrupal = Boolean(citasDelGrupo && citasDelGrupo.length > 1);
  const citasParaCobrar = esGrupal ? citasDelGrupo! : [cita];

  const totalServicioCentavos = Math.round(Number(cita.comboPrecio ?? cita.servicioPrecio ?? 0) * 100);
  const totalServicio = totalServicioCentavos / 100;
  const totalServiciosCentavos = citasParaCobrar.reduce(
    (acc, c) => acc + Math.round(Number(c.comboPrecio ?? c.servicioPrecio ?? 0) * 100),
    0,
  );
  const totalProductosCentavos = esGrupal
    ? 0
    : productosSeleccionados.reduce(
        (acc, p) => acc + Math.round(p.precioVenta * 100) * p.cantidad,
        0,
      );
  const subtotalCobroCentavos = totalServiciosCentavos + totalProductosCentavos;

  const parseCentavos = (raw: string): number => {
    const n = Number(raw);
    if (!raw.trim() || !Number.isFinite(n) || n <= 0) return 0;
    return Math.round(n * 100);
  };

  // Cálculo exacto en centavos enteros para evitar imprecisiones de coma flotante
  const propinaCentavos = parseCentavos(propinaEmpleado);
  const totalCentavos = subtotalCobroCentavos + propinaCentavos;
  const efectivoCentavos = parseCentavos(montoEfectivo);
  const vueltoCentavos = Math.max(0, efectivoCentavos - totalCentavos);
  const restanteMixtoCentavos = Math.max(0, totalCentavos - efectivoCentavos);

  const subtotalCobroStr = (subtotalCobroCentavos / 100).toFixed(2);
  const propinaStr = (propinaCentavos / 100).toFixed(2);
  const totalCobroStr = (totalCentavos / 100).toFixed(2);
  const vuelto = (vueltoCentavos / 100).toFixed(2);
  const restanteMixto = (restanteMixtoCentavos / 100).toFixed(2);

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

  const guardarNota = async () => {
    try {
      await fetchApi('/notas-clinicas', {
        method: 'POST',
        body: JSON.stringify({
          citaId: cita.id,
          pacienteId: cita.pacienteId,
          diagnostico: diagnostico.trim() || undefined,
          tratamiento: tratamiento.trim() || undefined,
          proximaRevisionEn: proximaRevisionEn || undefined,
        }),
      });
      return true;
    } catch (err) {
      console.error('Error guardando nota clínica:', err);
      setErrorNota(mensajeDeError(err) || 'Error de conexión');
      return false;
    }
  };

  const terminar = () => {
    resetForm();
    onSuccess();
    onClose();
  };

  const reintentarNota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setIsLoading(true);
    if (await guardarNota()) terminar();
    setIsLoading(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    const efectivoNum = parseFloat(montoEfectivo);
    if (
      (metodoPago === 'efectivo' || metodoPago === 'mixto') &&
      Number.isFinite(efectivoNum) &&
      efectivoNum < 0
    ) {
      setError('El efectivo ingresado no puede ser negativo');
      return;
    }

    const propinaNum = parseFloat(propinaEmpleado);
    if (Number.isFinite(propinaNum) && propinaNum < 0) {
      setError('La propina no puede ser negativa');
      return;
    }

    if (metodoPago === 'efectivo' && efectivoCentavos < totalCentavos) {
      setError(
        propinaCentavos > 0
          ? 'El efectivo ingresado es menor al total del cobro (incluyendo propina)'
          : 'El efectivo ingresado es menor al total del cobro',
      );
      return;
    }

    if (metodoPago === 'mixto') {
      if (efectivoCentavos <= 0) {
        setError('En pago mixto, la parte pagada en efectivo debe ser mayor a $0.00');
        return;
      }
      if (efectivoCentavos >= totalCentavos) {
        setError(
          `En pago mixto, la parte pagada en efectivo debe ser menor al total combinado ($${totalCobroStr})`,
        );
        return;
      }
    }

    setIsLoading(true);
    setError('');

    try {
      const idempotencyKey = `tx_cita_${cita.id}_${idAleatorio()}`;

      const endpoint = esGrupal
        ? `/citas/grupo/${cita.grupoReservaId}/cobrar`
        : `/citas/${cita.id}/cobrar`;

      await fetchApi(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey,
          metodoPago,
          montoEfectivoIngresado:
            metodoPago === 'efectivo' || metodoPago === 'mixto'
              ? efectivoCentavos / 100
              : undefined,
          propinaEmpleado: propinaCentavos / 100,
          rucCliente: rucCliente.trim() || undefined,
          nombreFiscalCliente: nombreFiscalCliente.trim() || undefined,
          ...(!esGrupal && {
            productosAdicionales: productosSeleccionados.map((p) => ({
              productoId: p.productoId,
              cantidad: p.cantidad,
            })),
          }),
        }),
      });

      if (mostrarNotaClinica && (diagnostico.trim() || tratamiento.trim() || proximaRevisionEn)) {
        if (!(await guardarNota())) {
          onSuccess(); // el cobro ya está hecho: que la agenda lo refleje
          return;
        }
      }

      terminar();
    } catch (err) {
      console.error('Error procesando cobro:', err);
      setError(mensajeDeError(err) || 'Error al procesar el pago');
    } finally {
      setIsLoading(false);
    }
  };

  const camposNota = (
    <>
      <Field label="Diagnóstico">
        <Textarea
          rows={2}
          maxLength={5000}
          value={diagnostico}
          onChange={(e) => setDiagnostico(e.target.value)}
          className="min-h-16"
        />
      </Field>
      <Field label="Tratamiento">
        <Textarea
          rows={2}
          maxLength={5000}
          value={tratamiento}
          onChange={(e) => setTratamiento(e.target.value)}
          className="min-h-16"
        />
      </Field>
      <Field label="Próxima revisión">
        <Input
          type="date"
          value={proximaRevisionEn}
          onChange={(e) => setProximaRevisionEn(e.target.value)}
        />
      </Field>
    </>
  );

  return (
    <Dialog
      open={isOpen && Boolean(cita)}
      onOpenChange={(open) => {
        // Con la nota sin guardar solo se cierra desde el botón explícito.
        if (!open && !errorNota) handleClose();
      }}
      disablePointerDismissal={isLoading || Boolean(errorNota)}
    >
      <DialogContent size="md" className="overflow-hidden" showCloseButton={!errorNota}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <DollarSign className="size-4 text-primary shrink-0" aria-hidden="true" />
            <span>{errorNota ? 'Cobro registrado' : 'Cobrar cita y productos'}</span>
          </DialogTitle>
          <DialogDescription>
            {esGrupal
              ? `Cobro grupal de ${citasParaCobrar.length} citas en una sola transacción.`
              : `${cita.clienteNombre}${cita.pacienteNombre ? ` · ${cita.pacienteNombre}` : ''} · ${cita.comboNombre || cita.servicioNombre}`}
          </DialogDescription>
        </DialogHeader>

        {errorNota ? (
          <form onSubmit={reintentarNota} className="flex flex-1 min-h-0 flex-col">
            <DialogBody className="space-y-3">
              <Alert variant="destructive">
                El cobro quedó hecho, pero la nota clínica no se guardó: {errorNota}
              </Alert>
              {camposNota}
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleClose} disabled={isLoading}>
                Cerrar sin guardar la nota
              </Button>
              <Button type="submit" loading={isLoading}>
                Reintentar guardar la nota
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-1 min-h-0 flex-col">
            <DialogBody className="space-y-4">
              {error && <Alert variant="destructive">{error}</Alert>}

              {/* Resumen del servicio & profesional (o todas las citas del grupo) */}
              {esGrupal ? (
                <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Users className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                    <span>Cobro grupal · {citasParaCobrar.length} citas</span>
                  </div>
                  {citasParaCobrar.map((c) => (
                    <div
                      key={c.id}
                      className="flex justify-between items-center gap-2 text-sm border-t border-border pt-2 first:border-t-0 first:pt-0"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-foreground truncate">
                          {c.pacienteNombre || c.clienteNombre}
                        </div>
                        <div className="text-xs text-muted-foreground truncate">
                          {c.comboNombre || c.servicioNombre} · {c.empleadoNombre}
                        </div>
                      </div>
                      <span className="font-semibold text-foreground tabular shrink-0">
                        ${Number(c.comboPrecio ?? c.servicioPrecio ?? 0).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-border bg-surface p-3.5 space-y-1.5 text-sm">
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-muted-foreground">Cliente</span>
                    <span className="font-medium text-foreground text-right truncate">
                      {cita.clienteNombre}
                    </span>
                  </div>
                  {cita.pacienteNombre && (
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-muted-foreground">
                        {industria === 'veterinaria' ? 'Mascota' : 'Paciente'}
                      </span>
                      <span className="font-medium text-foreground text-right truncate">
                        {cita.pacienteNombre}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-muted-foreground">{terminologiaEmpleado}</span>
                    <span className="font-medium text-foreground text-right truncate">
                      {cita.empleadoNombre}
                    </span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-muted-foreground">{terminologiaServicio}</span>
                    <span className="font-medium text-foreground text-right tabular">
                      {cita.comboNombre || cita.servicioNombre} (${totalServicio.toFixed(2)})
                    </span>
                  </div>
                </div>
              )}

              {/* Productos adicionales — no disponible en cobro grupal */}
              {!esGrupal && (
                <div className="space-y-2.5 border-t border-border pt-3">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                    <ShoppingBag className="size-3.5 text-outline shrink-0" aria-hidden="true" />
                    <span>Productos adicionales</span>
                  </div>

                  {catalogProductos.length > 0 && (
                    <Select
                      aria-label="Añadir producto adicional"
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          handleAddProducto(e.target.value);
                          e.target.value = '';
                        }
                      }}
                    >
                      <option value="">+ Añadir producto...</option>
                      {catalogProductos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre} (${p.precioVenta.toFixed(2)}) · Stock: {p.stockActual}
                        </option>
                      ))}
                    </Select>
                  )}

                  {productosSeleccionados.length > 0 ? (
                    <div className="rounded-xl border border-border bg-surface p-3 space-y-2">
                      {productosSeleccionados.map((p) => (
                        <div
                          key={p.productoId}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-medium text-foreground truncate min-w-0">
                            {p.nombre} (${p.precioVenta.toFixed(2)})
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
                            <span className="w-6 text-center font-semibold tabular">
                              {p.cantidad}
                            </span>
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
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Sin productos adicionales añadidos.
                    </p>
                  )}
                </div>
              )}

              {/* Propina (antes de Efectivo recibido para sumar al total a cobrar) */}
              <Field
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <HeartHandshake className="size-3.5 text-outline" aria-hidden="true" />
                    <span>
                      {esGrupal
                        ? 'Propina para el grupo, repartida en partes iguales ($)'
                        : `Propina para ${cita.empleadoNombre} ($)`}
                    </span>
                  </span>
                }
              >
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0"
                  value={propinaEmpleado}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '' || Number(val) >= 0) setPropinaEmpleado(val);
                  }}
                  className="tabular"
                />
              </Field>

              {/* Total combinado con desglose */}
              <div className="rounded-xl border border-primary-border bg-primary-soft px-4 py-3 space-y-1.5">
                <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span>
                    {esGrupal
                      ? `${terminologiaServicio}s`
                      : productosSeleccionados.length > 0
                        ? `${terminologiaServicio} y productos`
                        : terminologiaServicio}
                  </span>
                  <span className="font-medium text-foreground tabular">${subtotalCobroStr}</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span>Propina</span>
                  <span className="font-medium text-foreground tabular">${propinaStr}</span>
                </div>
                <div className="border-t border-primary-border/50 pt-1.5 flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-foreground">
                    Total combinado a cobrar
                  </span>
                  <span className="text-xl font-semibold text-primary tabular">
                    ${totalCobroStr}
                  </span>
                </div>
              </div>

              {/* Método de pago */}
              <div className="space-y-2">
                <span className="text-[13px] font-medium text-foreground block">Método de pago</span>
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setMetodoPago('efectivo')}
                    aria-pressed={metodoPago === 'efectivo'}
                    className={cn(
                      'min-h-14 rounded-xl border px-2 py-2.5 flex flex-col items-center justify-center gap-1 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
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
                      'min-h-14 rounded-xl border px-2 py-2.5 flex flex-col items-center justify-center gap-1 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                      metodoPago === 'yappy'
                        ? 'border-primary bg-primary-soft text-primary font-semibold'
                        : 'border-border bg-card text-muted-foreground hover:bg-surface-hover hover:text-foreground',
                    )}
                  >
                    <QrCode className="size-4" aria-hidden="true" />
                    <span>Yappy</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMetodoPago('mixto')}
                    aria-pressed={metodoPago === 'mixto'}
                    className={cn(
                      'min-h-14 rounded-xl border px-2 py-2.5 flex flex-col items-center justify-center gap-1 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                      metodoPago === 'mixto'
                        ? 'border-primary bg-primary-soft text-primary font-semibold'
                        : 'border-border bg-card text-muted-foreground hover:bg-surface-hover hover:text-foreground',
                    )}
                  >
                    <CreditCard className="size-4" aria-hidden="true" />
                    <span>Mixto</span>
                  </button>
                </div>
              </div>

              {/* Efectivo recibido y vuelto (efectivo) o parte en efectivo y restante (mixto) */}
              {(metodoPago === 'efectivo' || metodoPago === 'mixto') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-border bg-surface p-3.5">
                  <Field
                    label={
                      metodoPago === 'mixto'
                        ? 'Parte pagada en efectivo ($)'
                        : 'Efectivo recibido ($)'
                    }
                  >
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder={
                        metodoPago === 'mixto'
                          ? `Menor a $${totalCobroStr}`
                          : `Ej. ${totalCobroStr}`
                      }
                      value={montoEfectivo}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '' || Number(val) >= 0) setMontoEfectivo(val);
                      }}
                      className="tabular font-semibold"
                    />
                  </Field>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-foreground">
                      {metodoPago === 'mixto'
                        ? 'Restante por otro medio ($)'
                        : 'Vuelto / Cambio ($)'}
                    </span>
                    <div className="min-h-11 h-11 rounded-lg border border-border bg-card px-3.5 flex items-center text-sm font-semibold text-success tabular">
                      ${metodoPago === 'mixto' ? restanteMixto : vuelto}
                    </div>
                  </div>
                </div>
              )}

              {/* Datos fiscales opcionales DGI */}
              <div className="border-t border-border pt-3 space-y-2.5">
                <span className="text-[13px] font-medium text-foreground block">
                  Datos para factura electrónica DGI (opcional)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    type="text"
                    aria-label="RUC o Cédula"
                    placeholder="RUC / Cédula"
                    value={rucCliente}
                    onChange={(e) => setRucCliente(e.target.value)}
                  />
                  <Input
                    type="text"
                    aria-label="Nombre fiscal o razón social"
                    placeholder="Nombre fiscal / Razón social"
                    value={nombreFiscalCliente}
                    onChange={(e) => setNombreFiscalCliente(e.target.value)}
                  />
                </div>
              </div>

              {/* Nota clínica (solo profesional asignado, industria con paciente) */}
              {mostrarNotaClinica && (
                <div className="border-t border-border pt-3 space-y-3">
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                    <Stethoscope className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                    <span>
                      Nota clínica — {cita.pacienteNombre || 'Paciente'} (opcional,{' '}
                      {tieneCarnetSalud(industria)
                        ? 'la ven veterinarios y dirección'
                        : 'solo tú la verás'}
                      )
                    </span>
                  </span>
                  {camposNota}
                </div>
              )}
            </DialogBody>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleClose} disabled={isLoading}>
                Cancelar
              </Button>
              <Button type="submit" loading={isLoading}>
                {isLoading ? 'Procesando...' : `Confirmar cobro ($${totalCobroStr})`}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
