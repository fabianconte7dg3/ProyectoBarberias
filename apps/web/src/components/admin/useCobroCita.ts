'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { fetchApi } from '@/lib/api';
import { idAleatorio } from '@/lib/id-aleatorio';
import { mensajeDeError } from '@/lib/errores';
import { requierePaciente } from '@/lib/industrias';
import { useTenant } from '@/lib/tenant-context';
import { useAdminStore } from '@/lib/adminStore';
import type { CitaAgenda } from './CitaCard';

export interface ProductoCatalog {
  id: string;
  nombre: string;
  precioVenta: number;
  stockActual: number;
  activo: boolean;
}

export interface ItemProductoSeleccionado {
  productoId: string;
  nombre: string;
  precioVenta: number;
  cantidad: number;
  stockActual: number;
}

export type MetodoPago = 'efectivo' | 'yappy' | 'mixto';

export function parseCentavos(raw: string): number {
  const n = Number(raw);
  if (!raw.trim() || !Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100);
}

export function formatCentavos(centavos: number): string {
  return (centavos / 100).toFixed(2);
}

interface UseCobroCitaParams {
  cita: CitaAgenda | null;
  citasDelGrupo?: CitaAgenda[];
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** En móvil, cuando está seleccionado el chip "Exacto", el efectivo iguala al total calculado. */
  exactoEfectivo?: boolean;
}

/**
 * Encapsula el estado, validaciones y cálculos en centavos del cobro de una cita
 * (individual o grupal), productos adicionales, factura DGI y nota clínica.
 */
export function useCobroCita({
  cita,
  citasDelGrupo,
  isOpen,
  onClose,
  onSuccess,
  exactoEfectivo = false,
}: UseCobroCitaParams) {
  const { industria, slug: tenantSlug } = useTenant();
  const currentUser = useAdminStore((state) =>
    !state.tenantSlug || state.tenantSlug === tenantSlug ? state.user : null,
  );
  const esSoporte = useAdminStore((state) => Boolean(state.impersonation?.active));

  const [metodoPago, setMetodoPago] = useState<MetodoPago>('efectivo');
  const [montoEfectivo, setMontoEfectivo] = useState<string>('');
  const [propinaEmpleado, setPropinaEmpleado] = useState<string>('');
  const [rucCliente, setRucCliente] = useState('');
  const [nombreFiscalCliente, setNombreFiscalCliente] = useState('');

  const [diagnostico, setDiagnostico] = useState('');
  const [tratamiento, setTratamiento] = useState('');
  const [proximaRevisionEn, setProximaRevisionEn] = useState('');

  const [catalogProductos, setCatalogProductos] = useState<ProductoCatalog[]>([]);
  const [productosSeleccionados, setProductosSeleccionados] = useState<ItemProductoSeleccionado[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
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

  const mostrarNotaClinica = Boolean(
    cita &&
      requierePaciente(industria) &&
      cita.pacienteId &&
      currentUser?.id === cita.empleadoId &&
      !cita.tieneConsulta &&
      !esSoporte,
  );

  const esGrupal = Boolean(citasDelGrupo && citasDelGrupo.length > 1);
  const citasParaCobrar = cita ? (esGrupal ? citasDelGrupo! : [cita]) : [];

  const totalServicioCentavos = cita
    ? Math.round(Number(cita.comboPrecio ?? cita.servicioPrecio ?? 0) * 100)
    : 0;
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

  const propinaCentavos = parseCentavos(propinaEmpleado);
  const totalCentavos = subtotalCobroCentavos + propinaCentavos;
  const efectivoIngresadoCentavos = parseCentavos(montoEfectivo);
  const efectivoCentavos =
    metodoPago === 'efectivo' && exactoEfectivo ? totalCentavos : efectivoIngresadoCentavos;
  const vueltoCentavos = Math.max(0, efectivoCentavos - totalCentavos);
  const restanteMixtoCentavos = Math.max(0, totalCentavos - efectivoCentavos);

  const subtotalCobroStr = formatCentavos(subtotalCobroCentavos);
  const propinaStr = formatCentavos(propinaCentavos);
  const totalCobroStr = formatCentavos(totalCentavos);
  const vuelto = formatCentavos(vueltoCentavos);
  const restanteMixto = formatCentavos(restanteMixtoCentavos);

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
    if (!cita) return false;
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

  const reintentarNota = async (e: FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setIsLoading(true);
    if (await guardarNota()) terminar();
    setIsLoading(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isLoading || !cita) return;

    const efectivoNum = parseFloat(montoEfectivo);
    if (
      (metodoPago === 'efectivo' || metodoPago === 'mixto') &&
      !exactoEfectivo &&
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

  return {
    metodoPago,
    setMetodoPago,
    montoEfectivo,
    setMontoEfectivo,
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
    setError,
    errorNota,
    mostrarNotaClinica,
    esGrupal,
    citasParaCobrar,
    totalServicio,
    totalServiciosCentavos,
    totalProductosCentavos,
    subtotalCobroCentavos,
    propinaCentavos,
    totalCentavos,
    efectivoCentavos,
    vueltoCentavos,
    restanteMixtoCentavos,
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
  };
}
