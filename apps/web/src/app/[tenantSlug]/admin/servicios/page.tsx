'use client';

import React, { useEffect, useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { useTenant } from '@/lib/tenant-context';
import { Plus, RefreshCw, Edit, Layers, Trash2, Sparkles } from 'lucide-react';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface Servicio {
  id: string;
  nombre: string;
  duracionMinutos: number;
  precioBase: string;
  activo: boolean;
}

interface Combo {
  id: string;
  nombre: string;
  precioTotal: string;
  duracionAjustadaMinutos: number | null;
  activo: boolean;
  servicios: { servicioId: string; orden: number; precioAsignado: string; servicio: Servicio }[];
}

type SortKey = 'nombre' | 'precioDesc' | 'precioAsc' | 'duracion';

export default function AdminServiciosPage() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const { terminologiaServicio, industria } = useTenant();

  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [saving, setSaving] = useState(false);

  // Filtro de visibilidad (real: basado en el campo activo)
  const [mostrarActivos, setMostrarActivos] = useState(true);
  const [mostrarInactivos, setMostrarInactivos] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('nombre');

  // Modal Crear/Editar Servicio
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formNombre, setFormNombre] = useState('');
  const [formDuracion, setFormDuracion] = useState('30');
  const [formPrecio, setFormPrecio] = useState('15.00');
  const [modalError, setModalError] = useState('');

  // Modal Crear / Editar Combo
  const [isComboModalOpen, setIsComboModalOpen] = useState(false);
  const [editingComboId, setEditingComboId] = useState<string | null>(null);
  const [comboNombre, setComboNombre] = useState('');
  const [comboPrecioTotal, setComboPrecioTotal] = useState('');
  const [comboDuracion, setComboDuracion] = useState('');
  const [comboServiciosSel, setComboServiciosSel] = useState<Record<string, string>>({});
  const [comboError, setComboError] = useState('');

  // Confirmación de desactivación de combo
  const [comboToDelete, setComboToDelete] = useState<Combo | null>(null);
  const [deletingCombo, setDeletingCombo] = useState(false);

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({
    tenantSlug,
    requiredRole: 'admin',
  });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  useEffect(() => {
    if (!canRender) return;
    loadData();
  }, [canRender]);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [resServicios, resCombos] = await Promise.all([
        fetchApi<Servicio[]>('/servicios'),
        fetchApi<Combo[]>('/combos'),
      ]);
      setServicios(resServicios || []);
      setCombos(resCombos || []);
    } catch (err) {
      console.error('Error cargando catálogo de servicios:', err);
      setError(mensajeDeError(err) || 'Error al conectar con la API de servicios.');
    } finally {
      setLoading(false);
    }
  }

  const handleOpenModal = (servicio?: Servicio) => {
    setModalError('');
    if (servicio) {
      setEditingId(servicio.id);
      setFormNombre(servicio.nombre);
      setFormDuracion(servicio.duracionMinutos.toString());
      setFormPrecio(Number(servicio.precioBase).toFixed(2));
    } else {
      setEditingId(null);
      setFormNombre('');
      setFormDuracion('30');
      setFormPrecio('15.00');
    }
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    setSaving(true);
    setModalError('');
    setError('');
    setSuccessMsg('');
    try {
      const body = {
        nombre: formNombre,
        duracionMinutos: parseInt(formDuracion, 10),
        precioBase: parseFloat(formPrecio),
      };

      if (editingId) {
        await fetchApi(`/servicios/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
        setSuccessMsg(`${terminologiaServicio} actualizado con éxito.`);
      } else {
        await fetchApi('/servicios', { method: 'POST', body: JSON.stringify(body) });
        setSuccessMsg(`${terminologiaServicio} creado con éxito.`);
      }

      setIsModalOpen(false);
      loadData();
    } catch (err) {
      setModalError(mensajeDeError(err) || `Error al guardar el ${terminologiaServicio.toLowerCase()}.`);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActivo = async (servicio: Servicio) => {
    setError('');
    setSuccessMsg('');
    try {
      await fetchApi(`/servicios/${servicio.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ activo: !servicio.activo }),
      });
      loadData();
    } catch (err) {
      setError(mensajeDeError(err) || 'Error al cambiar el estado.');
    }
  };

  const handleOpenComboModal = (combo?: Combo) => {
    setComboError('');
    if (combo) {
      setEditingComboId(combo.id);
      setComboNombre(combo.nombre);
      setComboPrecioTotal(Number(combo.precioTotal).toFixed(2));
      setComboDuracion(
        combo.duracionAjustadaMinutos != null ? String(combo.duracionAjustadaMinutos) : '',
      );
      const seleccion: Record<string, string> = {};
      [...combo.servicios]
        .sort((a, b) => a.orden - b.orden)
        .forEach((cs) => {
          seleccion[cs.servicioId] = Number(cs.precioAsignado).toFixed(2);
        });
      setComboServiciosSel(seleccion);
    } else {
      setEditingComboId(null);
      setComboNombre('');
      setComboPrecioTotal('');
      setComboDuracion('');
      setComboServiciosSel({});
    }
    setIsComboModalOpen(true);
  };

  const toggleComboServicio = (servicioId: string, precioBase: string) => {
    setComboServiciosSel((prev) => {
      const next = { ...prev };
      if (servicioId in next) {
        delete next[servicioId];
      } else {
        next[servicioId] = precioBase;
      }
      return next;
    });
  };

  const handleGuardarCombo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const nombreTrim = comboNombre.trim();
    if (!nombreTrim) {
      setComboError('El nombre del combo es obligatorio.');
      return;
    }

    const precioTotalNum = parseFloat(comboPrecioTotal);
    if (!Number.isFinite(precioTotalNum) || precioTotalNum < 0) {
      setComboError('El precio total del combo debe ser mayor o igual a 0.');
      return;
    }

    const duracionTrim = comboDuracion.trim();
    const duracionNum = duracionTrim ? parseInt(duracionTrim, 10) : null;
    if (duracionTrim && (duracionNum === null || !Number.isFinite(duracionNum) || duracionNum < 1)) {
      setComboError('La duración ajustada debe ser de al menos 1 minuto.');
      return;
    }

    const serviciosSeleccionados = Object.entries(comboServiciosSel);
    if (serviciosSeleccionados.length < 2) {
      setComboError(`Un combo necesita al menos 2 ${terminologiaServicio.toLowerCase()}s.`);
      return;
    }

    const serviciosPayload: { servicioId: string; orden: number; precioAsignado: number }[] = [];
    for (let idx = 0; idx < serviciosSeleccionados.length; idx += 1) {
      const [servicioId, precioAsignadoStr] = serviciosSeleccionados[idx];
      const precioAsignado = parseFloat(precioAsignadoStr);
      if (!Number.isFinite(precioAsignado) || precioAsignado < 0) {
        setComboError(
          `Cada ${terminologiaServicio.toLowerCase()} del combo debe tener un precio asignado válido.`,
        );
        return;
      }
      serviciosPayload.push({
        servicioId,
        orden: idx,
        precioAsignado,
      });
    }

    setSaving(true);
    setComboError('');
    setError('');
    setSuccessMsg('');

    try {
      if (editingComboId) {
        await fetchApi(`/combos/${editingComboId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            nombre: nombreTrim,
            precioTotal: precioTotalNum,
            duracionAjustadaMinutos: duracionNum,
            servicios: serviciosPayload,
          }),
        });
        setSuccessMsg('Combo actualizado con éxito.');
      } else {
        await fetchApi('/combos', {
          method: 'POST',
          body: JSON.stringify({
            nombre: nombreTrim,
            precioTotal: precioTotalNum,
            ...(duracionNum !== null && { duracionAjustadaMinutos: duracionNum }),
            servicios: serviciosPayload,
          }),
        });
        setSuccessMsg('Combo creado con éxito.');
      }

      setIsComboModalOpen(false);
      setEditingComboId(null);
      setComboNombre('');
      setComboPrecioTotal('');
      setComboDuracion('');
      setComboServiciosSel({});
      loadData();
    } catch (err) {
      console.error('Error guardando combo:', err);
      setComboError(mensajeDeError(err) || 'Error al guardar el combo.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteCombo = async () => {
    if (!comboToDelete || deletingCombo) return;
    setDeletingCombo(true);
    setError('');
    setSuccessMsg('');
    try {
      await fetchApi(`/combos/${comboToDelete.id}`, { method: 'DELETE' });
      setSuccessMsg('Combo desactivado.');
      setComboToDelete(null);
      loadData();
    } catch (err) {
      setError(mensajeDeError(err) || 'Error al desactivar el combo.');
      setComboToDelete(null);
    } finally {
      setDeletingCombo(false);
    }
  };

  const serviciosActivos = servicios.filter((s) => s.activo);
  const serviciosInactivos = servicios.filter((s) => !s.activo);
  const serviciosParaCombo = servicios.filter((s) => s.activo || s.id in comboServiciosSel);

  const serviciosVisibles = servicios
    .filter((s) => (s.activo ? mostrarActivos : mostrarInactivos))
    .sort((a, b) => {
      switch (sortKey) {
        case 'precioDesc':
          return Number(b.precioBase) - Number(a.precioBase);
        case 'precioAsc':
          return Number(a.precioBase) - Number(b.precioBase);
        case 'duracion':
          return b.duracionMinutos - a.duracionMinutos;
        default:
          return a.nombre.localeCompare(b.nombre);
      }
    });

  if (!canRender) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 text-sm font-semibold text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  return (
    <div className="min-h-screen min-w-0 bg-background text-foreground flex flex-col font-sans">
      <AdminPageHeader
        title="Catálogo de Servicios"
        description={`Gestiona tu oferta de ${terminologiaServicio.toLowerCase()}s y combos.`}
      >
        <Button variant="outline" size="sm" onClick={loadData} disabled={loading}>
          <RefreshCw className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          <span>Actualizar</span>
        </Button>
        <Button size="sm" onClick={() => handleOpenModal()}>
          <Plus aria-hidden="true" />
          <span>Nuevo {terminologiaServicio}</span>
        </Button>
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-6xl w-full mx-auto p-4 pb-24 sm:p-6 space-y-6">
        {error && (
          <Alert variant="destructive" onDismiss={() => setError('')}>
            {error}
          </Alert>
        )}

        {successMsg && (
          <Alert variant="success" onDismiss={() => setSuccessMsg('')}>
            {successMsg}
          </Alert>
        )}

        {/* Listado de Servicios */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3.5">
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-xs font-medium text-muted-foreground">Mostrar:</span>
              <label className="inline-flex min-h-11 sm:min-h-8 items-center gap-2 text-sm cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={mostrarActivos}
                  onChange={(e) => setMostrarActivos(e.target.checked)}
                  className="size-4 rounded border-input text-primary focus:ring-ring"
                />
                <span>Activos ({serviciosActivos.length})</span>
              </label>
              <label className="inline-flex min-h-11 sm:min-h-8 items-center gap-2 text-sm cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={mostrarInactivos}
                  onChange={(e) => setMostrarInactivos(e.target.checked)}
                  className="size-4 rounded border-input text-primary focus:ring-ring"
                />
                <span>Inactivos ({serviciosInactivos.length})</span>
              </label>
            </div>

            <div className="w-full sm:w-56">
              <Select
                aria-label="Ordenar servicios"
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
              >
                <option value="nombre">Nombre (A-Z)</option>
                <option value="precioDesc">Precio: Mayor a Menor</option>
                <option value="precioAsc">Precio: Menor a Mayor</option>
                <option value="duracion">Mayor duración</option>
              </Select>
            </div>
          </div>

          {loading && servicios.length === 0 ? (
            <div className="space-y-2.5">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : servicios.length === 0 ? (
            <EmptyState
              icon={<Sparkles />}
              title={`Sin ${terminologiaServicio.toLowerCase()}s registrados`}
              description={`Agrega tu primer ${terminologiaServicio.toLowerCase()} para habilitar reservas y cobros.`}
              action={
                <Button size="sm" onClick={() => handleOpenModal()}>
                  <Plus aria-hidden="true" />
                  <span>Nuevo {terminologiaServicio}</span>
                </Button>
              }
            />
          ) : serviciosVisibles.length === 0 ? (
            <EmptyState
              icon={<Sparkles />}
              title="Sin coincidencias"
              description={`No hay ${terminologiaServicio.toLowerCase()}s que coincidan con el filtro de visibilidad.`}
            />
          ) : (
            <Table mobileCards>
              <TableHeader>
                <TableRow>
                  <TableHead>{terminologiaServicio}</TableHead>
                  <TableHead>Duración</TableHead>
                  <TableHead className="text-right">Precio</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {serviciosVisibles.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell label={terminologiaServicio} className="font-semibold">
                      {s.nombre}
                    </TableCell>
                    <TableCell label="Duración" className="text-muted-foreground tabular">
                      {s.duracionMinutos} min
                    </TableCell>
                    <TableCell label="Precio" className="md:text-right font-semibold tabular">
                      ${Number(s.precioBase).toFixed(2)}
                    </TableCell>
                    <TableCell label="Estado">
                      <Badge variant={s.activo ? 'success' : 'neutral'} dot>
                        {s.activo ? 'Activo' : 'Inactivo'}
                      </Badge>
                    </TableCell>
                    <TableCell label="Acciones">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenModal(s)}
                        >
                          <Edit aria-hidden="true" />
                          <span>Editar</span>
                        </Button>
                        <Button
                          variant={s.activo ? 'destructive-soft' : 'outline'}
                          size="sm"
                          onClick={() => handleToggleActivo(s)}
                        >
                          {s.activo ? 'Desactivar' : 'Activar'}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>

        {/* Combos de Servicios */}
        <Card>
          <CardHeader className="flex-col sm:flex-row sm:items-center border-b border-border pb-4">
            <div className="space-y-1 min-w-0">
              <CardTitle className="flex items-center gap-2">
                <Layers className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>Combos de {terminologiaServicio}s</span>
              </CardTitle>
              <CardDescription>
                Agrupa {terminologiaServicio.toLowerCase()}s en un bloque con precio propio — cada uno
                se sigue contabilizando por separado para reportes y comisión.
              </CardDescription>
            </div>
            <CardAction>
              <Button size="sm" onClick={() => handleOpenComboModal()}>
                <Plus aria-hidden="true" />
                <span>Nuevo Combo</span>
              </Button>
            </CardAction>
          </CardHeader>

          <CardContent>
            {combos.length === 0 ? (
              <EmptyState
                icon={<Layers />}
                title="Todavía no hay combos configurados"
                description={`Combina 2 o más ${terminologiaServicio.toLowerCase()}s para ofrecer paquetes con tarifa especial.`}
              />
            ) : (
              <Table mobileCards>
                <TableHeader>
                  <TableRow>
                    <TableHead>Combo</TableHead>
                    <TableHead>{terminologiaServicio}s incluidos</TableHead>
                    <TableHead>Duración</TableHead>
                    <TableHead className="text-right">Precio</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {combos.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell label="Combo" className="font-semibold">
                        {c.nombre}
                      </TableCell>
                      <TableCell label={`${terminologiaServicio}s`} className="text-muted-foreground">
                        {c.servicios.map((cs) => cs.servicio.nombre).join(' + ')}
                      </TableCell>
                      <TableCell label="Duración" className="text-muted-foreground tabular">
                        {c.duracionAjustadaMinutos ? `${c.duracionAjustadaMinutos} min` : 'Automática'}
                      </TableCell>
                      <TableCell label="Precio" className="md:text-right font-semibold tabular">
                        ${Number(c.precioTotal).toFixed(2)}
                      </TableCell>
                      <TableCell label="Acciones">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`Editar combo ${c.nombre}`}
                            onClick={() => handleOpenComboModal(c)}
                          >
                            <Edit aria-hidden="true" />
                            <span>Editar</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Desactivar combo ${c.nombre}`}
                            title="Desactivar combo"
                            className="text-muted-foreground hover:text-destructive hover:bg-destructive-soft"
                            onClick={() => setComboToDelete(c)}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </main>

      {/* Modal Crear / Editar Servicio */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              {editingId ? `Editar ${terminologiaServicio}` : `Agregar ${terminologiaServicio}`}
            </DialogTitle>
            <DialogDescription>
              Define el nombre, duración y precio base del {terminologiaServicio.toLowerCase()}.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
            <DialogBody className="space-y-4">
              {modalError && (
                <Alert variant="destructive" onDismiss={() => setModalError('')}>
                  {modalError}
                </Alert>
              )}

              <Field label="Nombre" required>
                <Input
                  type="text"
                  required
                  placeholder={`ej. ${terminologiaServicio} estándar`}
                  value={formNombre}
                  onChange={(e) => setFormNombre(e.target.value)}
                />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Duración (min)" required>
                  <Input
                    type="number"
                    min={5}
                    required
                    value={formDuracion}
                    onChange={(e) => setFormDuracion(e.target.value)}
                    className="font-mono tabular"
                  />
                </Field>
                <Field label="Precio base ($)" required>
                  <Input
                    type="number"
                    step="0.50"
                    min={0}
                    required
                    value={formPrecio}
                    onChange={(e) => setFormPrecio(e.target.value)}
                    className="font-mono font-semibold tabular"
                  />
                </Field>
              </div>
            </DialogBody>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" loading={saving}>
                {saving ? 'Guardando...' : `Guardar ${terminologiaServicio}`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Crear / Editar Combo */}
      <Dialog
        open={isComboModalOpen}
        onOpenChange={(open) => {
          setIsComboModalOpen(open);
          if (!open) {
            setEditingComboId(null);
            setComboError('');
            setComboServiciosSel({});
          }
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>
              {editingComboId
                ? `Editar Combo de ${terminologiaServicio}s`
                : `Nuevo Combo de ${terminologiaServicio}s`}
            </DialogTitle>
            <DialogDescription>
              Selecciona al menos 2 {terminologiaServicio.toLowerCase()}s y ajusta el precio
              asignado a cada uno.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleGuardarCombo} className="flex flex-col flex-1 min-h-0">
            <DialogBody className="space-y-4">
              {comboError && (
                <Alert variant="destructive" onDismiss={() => setComboError('')}>
                  {comboError}
                </Alert>
              )}

              <Field label="Nombre del combo o paquete" required>
                <Input
                  type="text"
                  required
                  placeholder={
                    industria === 'barberia'
                      ? 'ej. Corte + Barba completo'
                      : `ej. Paquete de ${terminologiaServicio.toLowerCase()}`
                  }
                  value={comboNombre}
                  onChange={(e) => setComboNombre(e.target.value)}
                />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Precio total del combo ($)" required>
                  <Input
                    type="number"
                    step="0.50"
                    min={0}
                    required
                    placeholder="25.00"
                    value={comboPrecioTotal}
                    onChange={(e) => setComboPrecioTotal(e.target.value)}
                    className="font-mono font-semibold tabular"
                  />
                </Field>
                <Field label="Duración ajustada (min, opcional)">
                  <Input
                    type="number"
                    min={1}
                    placeholder="Ej. 45"
                    value={comboDuracion}
                    onChange={(e) => setComboDuracion(e.target.value)}
                    className="font-mono tabular"
                  />
                </Field>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  {terminologiaServicio}s incluidos (mínimo 2):
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {serviciosParaCombo.map((s) => {
                    const seleccionado = s.id in comboServiciosSel;
                    return (
                      <div
                        key={s.id}
                        className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-sm transition-colors ${
                          seleccionado
                            ? 'border-primary bg-primary-soft'
                            : 'border-border bg-card'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={seleccionado}
                          onChange={() => toggleComboServicio(s.id, s.precioBase)}
                          aria-label={s.nombre}
                          className="size-4 shrink-0 rounded border-input text-primary"
                        />
                        <span className="flex-1 min-w-0 truncate text-xs font-medium">
                          {s.nombre}
                          {!s.activo && (
                            <span className="ml-1 text-[11px] text-muted-foreground">
                              (Inactivo)
                            </span>
                          )}
                        </span>
                        {seleccionado && (
                          <input
                            type="number"
                            step="0.50"
                            min={0}
                            aria-label={`Precio asignado para ${s.nombre}`}
                            value={comboServiciosSel[s.id]}
                            onChange={(e) =>
                              setComboServiciosSel((prev) => ({
                                ...prev,
                                [s.id]: e.target.value,
                              }))
                            }
                            className="w-20 h-8 px-2 bg-card border border-input rounded-md text-xs font-mono text-right tabular"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </DialogBody>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsComboModalOpen(false);
                  setEditingComboId(null);
                  setComboServiciosSel({});
                }}
              >
                Cancelar
              </Button>
              <Button type="submit" loading={saving}>
                {editingComboId ? 'Guardar cambios' : 'Guardar Combo'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmación de desactivación de combo */}
      <ConfirmDialog
        open={Boolean(comboToDelete)}
        onOpenChange={(open) => {
          if (!open) setComboToDelete(null);
        }}
        title="¿Desactivar este combo?"
        description={
          comboToDelete
            ? `El combo "${comboToDelete.nombre}" dejará de estar disponible para nuevas reservas.`
            : undefined
        }
        variant="destructive"
        confirmLabel="Desactivar combo"
        loading={deletingCombo}
        onConfirm={handleConfirmDeleteCombo}
      />
    </div>
  );
}
