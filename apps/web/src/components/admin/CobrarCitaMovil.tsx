'use client';

import React, { useState } from 'react';
import { ArrowLeft, Minus, Plus, Users } from 'lucide-react';
import { useTenant } from '@/lib/tenant-context';
import { cn } from '@/lib/utils';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { CitaAgenda } from './CitaCard';
import { formatCentavos, useCobroCita, type MetodoPago } from './useCobroCita';

interface CobrarCitaMovilProps {
  cita: CitaAgenda;
  citasDelGrupo?: CitaAgenda[];
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

type PropinaModo = '0' | '1' | '2' | '5' | 'otra';
type RecibidoModo = 'exacto' | '30' | '40' | 'otro';

const PROPINA_CHIPS: { value: PropinaModo; label: string }[] = [
  { value: '0', label: 'Sin' },
  { value: '1', label: '$1' },
  { value: '2', label: '$2' },
  { value: '5', label: '$5' },
  { value: 'otra', label: 'Otra' },
];

const METODO_OPTIONS: { value: MetodoPago; label: string }[] = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'yappy', label: 'Yappy' },
  { value: 'mixto', label: 'Mixto' },
];

const METODO_LABEL: Record<MetodoPago, string> = {
  efectivo: 'Efectivo',
  yappy: 'Yappy',
  mixto: 'Mixto',
};

export function CobrarCitaMovil({
  cita,
  citasDelGrupo,
  isOpen,
  onClose,
  onSuccess,
}: CobrarCitaMovilProps) {
  const { terminologiaServicio } = useTenant();
  const [propinaModo, setPropinaModo] = useState<PropinaModo>('0');
  const [recibidoModo, setRecibidoModo] = useState<RecibidoModo>('exacto');

  const cobro = useCobroCita({
    cita,
    citasDelGrupo,
    isOpen,
    onClose,
    onSuccess,
    exactoEfectivo: recibidoModo === 'exacto',
  });

  const {
    metodoPago,
    setMetodoPago,
    setMontoEfectivo,
    montoEfectivo,
    propinaEmpleado,
    setPropinaEmpleado,
    rucCliente,
    setRucCliente,
    nombreFiscalCliente,
    setNombreFiscalCliente,
    diagnostico,
    setDiagnostico,
    tratamiento,
    setTratamiento,
    proximaRevisionEn,
    setProximaRevisionEn,
    catalogProductos,
    productosSeleccionados,
    isLoading,
    error,
    errorNota,
    mostrarNotaClinica,
    esGrupal,
    citasParaCobrar,
    propinaCentavos,
    totalCentavos,
    efectivoCentavos,
    subtotalCobroStr,
    propinaStr,
    totalCobroStr,
    vuelto,
    restanteMixto,
    handleAddProducto,
    handleRemoveProducto,
    handleClose,
    reintentarNota,
    handleSubmit,
  } = cobro;

  const cerrarYReiniciar = () => {
    setPropinaModo('0');
    setRecibidoModo('exacto');
    handleClose();
  };

  const seleccionarPropina = (modo: PropinaModo) => {
    setPropinaModo(modo);
    if (modo === '0') {
      setPropinaEmpleado('');
    } else if (modo !== 'otra') {
      setPropinaEmpleado(modo);
    }
  };

  const seleccionarMetodo = (metodo: MetodoPago) => {
    setMetodoPago(metodo);
    if (metodo === 'mixto' && recibidoModo === 'exacto') {
      setRecibidoModo('otro');
      setMontoEfectivo('');
    } else if (metodo === 'efectivo' && montoEfectivo === '') {
      setRecibidoModo('exacto');
    }
  };

  const seleccionarRecibido = (modo: RecibidoModo) => {
    setRecibidoModo(modo);
    if (modo === 'exacto') {
      setMontoEfectivo('');
    } else if (modo === '30' || modo === '40') {
      setMontoEfectivo(modo);
    } else if (montoEfectivo === '30' || montoEfectivo === '40') {
      setMontoEfectivo('');
    }
  };

  const efectivoInsuficiente = metodoPago === 'efectivo' && efectivoCentavos < totalCentavos;
  const mixtoSinEfectivo = metodoPago === 'mixto' && efectivoCentavos <= 0;
  const mixtoCubreTodo = metodoPago === 'mixto' && efectivoCentavos >= totalCentavos;
  const puedeConfirmar = !efectivoInsuficiente && !mixtoSinEfectivo && !mixtoCubreTodo;

  const totalProductosCount = productosSeleccionados.reduce((sum, p) => sum + p.cantidad, 0);

  const subtitulo = esGrupal
    ? `Cobro grupal · ${citasParaCobrar.length} citas`
    : `${cita.pacienteNombre ? `${cita.pacienteNombre} · ` : ''}${cita.clienteNombre} · ${cita.comboNombre || cita.servicioNombre || terminologiaServicio}`;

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
    <div
      role="dialog"
      aria-modal="true"
      aria-label={errorNota ? 'Cobro registrado' : 'Cobrar'}
      className="fixed inset-0 z-50 flex flex-col bg-background text-foreground"
    >
      <header className="flex items-center gap-2.5 px-4 py-2.5 min-h-[60px] border-b border-border shrink-0">
        {!errorNota && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={cerrarYReiniciar}
            disabled={isLoading}
            aria-label="Volver"
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold tracking-tight leading-tight">
            {errorNota ? 'Cobro registrado' : 'Cobrar'}
          </h1>
          <p className="text-xs text-muted-foreground truncate">{subtitulo}</p>
        </div>
      </header>

      {errorNota ? (
        <form onSubmit={reintentarNota} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-4">
            <Alert variant="destructive">
              El cobro quedó hecho, pero la nota clínica no se guardó: {errorNota}
            </Alert>
            {camposNota}
          </div>
          <div className="border-t border-border bg-background px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex flex-col gap-2 shrink-0">
            <Button type="submit" size="lg" className="w-full" loading={isLoading}>
              Reintentar guardar la nota
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full"
              onClick={cerrarYReiniciar}
              disabled={isLoading}
            >
              Cerrar sin guardar la nota
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-4">
            {error && <Alert variant="destructive">{error}</Alert>}

            {/* Total hero */}
            <div className="text-center py-1 space-y-0.5">
              <span className="text-xs text-muted-foreground block">Total a cobrar</span>
              <b className="block text-[40px] font-semibold text-primary tracking-tight leading-tight tabular">
                ${totalCobroStr}
              </b>
              <span className="text-xs text-muted-foreground tabular block">
                {esGrupal
                  ? `${citasParaCobrar.length} citas $${subtotalCobroStr}`
                  : productosSeleccionados.length > 0
                    ? `${terminologiaServicio} y productos $${subtotalCobroStr}`
                    : `${terminologiaServicio} $${subtotalCobroStr}`}
                {propinaCentavos > 0 ? ` + propina $${propinaStr}` : ''}
              </span>
            </div>

            {esGrupal && (
              <div className="rounded-xl border border-border bg-surface p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Users className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                  <span>Cobro grupal · {citasParaCobrar.length} citas</span>
                </div>
                {citasParaCobrar.map((c) => (
                  <div
                    key={c.id}
                    className="flex justify-between items-center gap-2 text-xs border-t border-border pt-2 first:border-t-0 first:pt-0"
                  >
                    <span className="truncate font-medium">
                      {c.pacienteNombre || c.clienteNombre} · {c.comboNombre || c.servicioNombre}
                    </span>
                    <span className="font-semibold tabular shrink-0">
                      ${Number(c.comboPrecio ?? c.servicioPrecio ?? 0).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Propina */}
            <section className="space-y-2" aria-label="Propina">
              <h2 className="text-sm font-semibold text-foreground">Propina</h2>
              <div className="flex gap-2" role="group" aria-label="Seleccionar propina">
                {PROPINA_CHIPS.map((chip) => {
                  const pressed = propinaModo === chip.value;
                  return (
                    <button
                      key={chip.value}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => seleccionarPropina(chip.value)}
                      className={cn(
                        'flex-1 min-h-11 rounded-[10px] border text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                        pressed
                          ? 'border-primary bg-primary-soft text-primary font-bold'
                          : 'border-border bg-card text-foreground font-medium hover:bg-surface-hover',
                      )}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
              {propinaModo === 'otra' && (
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="Propina en $"
                  aria-label="Otra propina"
                  value={propinaEmpleado}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '' || Number(val) >= 0) setPropinaEmpleado(val);
                  }}
                  className="tabular"
                />
              )}
            </section>

            {/* Método */}
            <section className="space-y-2" aria-label="Método de pago">
              <h2 className="text-sm font-semibold text-foreground">Método</h2>
              <div
                className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1"
                role="group"
                aria-label="Método de pago"
              >
                {METODO_OPTIONS.map((opt) => {
                  const pressed = metodoPago === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => seleccionarMetodo(opt.value)}
                      className={cn(
                        'min-h-11 rounded-[9px] text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                        pressed
                          ? 'bg-card text-foreground font-semibold shadow-xs'
                          : 'text-muted-foreground font-medium hover:text-foreground',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Efectivo / Parte en efectivo */}
            {(metodoPago === 'efectivo' || metodoPago === 'mixto') && (
              <div className="rounded-xl border border-border bg-card p-3.5 space-y-2.5">
                <h2 className="text-sm font-semibold text-foreground">
                  {metodoPago === 'mixto' ? 'Parte en efectivo' : 'Recibido'}
                </h2>
                <div className="flex gap-2" role="group" aria-label="Monto en efectivo">
                  {metodoPago === 'efectivo' && (
                    <button
                      type="button"
                      aria-pressed={recibidoModo === 'exacto'}
                      onClick={() => seleccionarRecibido('exacto')}
                      className={cn(
                        'flex-1 min-h-11 rounded-[10px] border text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                        recibidoModo === 'exacto'
                          ? 'border-primary bg-primary-soft text-primary font-bold'
                          : 'border-border bg-card text-foreground font-medium hover:bg-surface-hover',
                      )}
                    >
                      Exacto
                    </button>
                  )}
                  {(['30', '40'] as const).map((monto) => {
                    const pressed = recibidoModo === monto;
                    return (
                      <button
                        key={monto}
                        type="button"
                        aria-pressed={pressed}
                        onClick={() => seleccionarRecibido(monto)}
                        className={cn(
                          'flex-1 min-h-11 rounded-[10px] border text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                          pressed
                            ? 'border-primary bg-primary-soft text-primary font-bold'
                            : 'border-border bg-card text-foreground font-medium hover:bg-surface-hover',
                        )}
                      >
                        ${monto}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    aria-pressed={recibidoModo === 'otro'}
                    onClick={() => seleccionarRecibido('otro')}
                    className={cn(
                      'flex-1 min-h-11 rounded-[10px] border text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30',
                      recibidoModo === 'otro'
                        ? 'border-primary bg-primary-soft text-primary font-bold'
                        : 'border-border bg-card text-foreground font-medium hover:bg-surface-hover',
                    )}
                  >
                    Otro
                  </button>
                </div>

                {recibidoModo === 'otro' && (
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder={
                      metodoPago === 'mixto'
                        ? `Menor a $${totalCobroStr}`
                        : 'Monto en efectivo'
                    }
                    aria-label={
                      metodoPago === 'mixto'
                        ? 'Parte pagada en efectivo'
                        : 'Monto recibido'
                    }
                    value={montoEfectivo}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '' || Number(val) >= 0) setMontoEfectivo(val);
                    }}
                    className="tabular"
                  />
                )}

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-xs text-muted-foreground">
                    {metodoPago === 'mixto' ? 'Resto por Yappy u otro medio' : 'Vuelto'}
                  </span>
                  <span className="text-[22px] font-semibold tracking-tight tabular text-foreground">
                    ${metodoPago === 'mixto' ? restanteMixto : vuelto}
                  </span>
                </div>

                {mixtoCubreTodo && (
                  <Alert variant="warning">
                    La parte en efectivo (${formatCentavos(efectivoCentavos)}) ya cubre todo el
                    total (${totalCobroStr}). Cambia el método a Efectivo o ingresa un monto menor
                    a ${totalCobroStr} para cobrar en Mixto.
                  </Alert>
                )}

                {mixtoSinEfectivo && !mixtoCubreTodo && (
                  <p className="text-xs text-muted-foreground">
                    Indica la parte pagada en efectivo (mayor a $0.00 y menor a ${totalCobroStr}).
                  </p>
                )}

                {efectivoInsuficiente && (
                  <Alert variant="warning">
                    Faltan ${formatCentavos(totalCentavos - efectivoCentavos)} para cubrir el
                    total.
                  </Alert>
                )}
              </div>
            )}

            {metodoPago === 'yappy' && (
              <p className="text-xs text-muted-foreground">
                Comprueba en tu Yappy que el pago llegó antes de confirmar.
              </p>
            )}

            {/* Secciones plegables */}
            {!esGrupal && (
              <details className="rounded-xl border border-border bg-card group">
                <summary className="min-h-12 flex items-center justify-between px-3.5 font-medium cursor-pointer list-none select-none">
                  <span>
                    Añadir producto{totalProductosCount > 0 ? ` (${totalProductosCount})` : ''}
                  </span>
                  <span aria-hidden="true" className="text-lg text-outline group-open:hidden">
                    +
                  </span>
                  <span aria-hidden="true" className="text-lg text-outline hidden group-open:inline">
                    −
                  </span>
                </summary>
                <div className="px-3.5 pb-3.5 space-y-2.5">
                  {catalogProductos.length > 0 ? (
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
                      <option value="">+ Elegir producto...</option>
                      {catalogProductos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre} (${p.precioVenta.toFixed(2)}) · Stock: {p.stockActual}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      No hay productos con stock disponible.
                    </p>
                  )}

                  {productosSeleccionados.length > 0 && (
                    <div className="rounded-xl border border-border bg-surface p-2.5 space-y-2">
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
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </details>
            )}

            <details className="rounded-xl border border-border bg-card group">
              <summary className="min-h-12 flex items-center justify-between px-3.5 font-medium cursor-pointer list-none select-none">
                <span>Factura con RUC o cédula</span>
                <span aria-hidden="true" className="text-lg text-outline group-open:hidden">
                  +
                </span>
                <span aria-hidden="true" className="text-lg text-outline hidden group-open:inline">
                  −
                </span>
              </summary>
              <div className="px-3.5 pb-3.5 space-y-2">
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
                  placeholder="Nombre o razón social"
                  value={nombreFiscalCliente}
                  onChange={(e) => setNombreFiscalCliente(e.target.value)}
                />
              </div>
            </details>

            {mostrarNotaClinica && (
              <details className="rounded-xl border border-border bg-card group">
                <summary className="min-h-12 flex items-center justify-between px-3.5 font-medium cursor-pointer list-none select-none">
                  <span>Nota clínica (opcional)</span>
                  <span aria-hidden="true" className="text-lg text-outline group-open:hidden">
                    +
                  </span>
                  <span aria-hidden="true" className="text-lg text-outline hidden group-open:inline">
                    −
                  </span>
                </summary>
                <div className="px-3.5 pb-3.5 space-y-2.5">{camposNota}</div>
              </details>
            )}
          </div>

          <div className="border-t border-border bg-background px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shrink-0">
            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={isLoading}
              disabled={!puedeConfirmar || isLoading}
            >
              {isLoading ? 'Procesando...' : `Cobrar $${totalCobroStr} · ${METODO_LABEL[metodoPago]}`}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
