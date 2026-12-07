'use client';

import React, { useEffect, useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { Plus, RefreshCw, Edit, Package } from 'lucide-react';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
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

interface Producto {
  id: string;
  nombre: string;
  descripcion?: string;
  precioVenta: number;
  costoCompra?: number;
  stockActual: number;
  stockMinimo: number;
  activo: boolean;
}

export default function AdminProductosPage() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;

  const [productos, setProductos] = useState<Producto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Modal Crear/Editar
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formNombre, setFormNombre] = useState('');
  const [formDescripcion, setFormDescripcion] = useState('');
  const [formPrecioVenta, setFormPrecioVenta] = useState('');
  const [formCostoCompra, setFormCostoCompra] = useState('');
  const [formStockActual, setFormStockActual] = useState('');
  const [formStockMinimo, setFormStockMinimo] = useState('2');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  // Confirmación al desactivar producto
  const [productoToDeactivate, setProductoToDeactivate] = useState<Producto | null>(null);
  const [togglingEstado, setTogglingEstado] = useState(false);

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({
    tenantSlug,
    requiredRole: 'admin',
  });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  useEffect(() => {
    if (!canRender) return;
    loadProductos();
  }, [canRender]);

  async function loadProductos() {
    setLoading(true);
    setError('');
    try {
      const res = await fetchApi<Producto[]>('/productos');
      setProductos(res);
    } catch (err) {
      console.error('Error cargando productos:', err);
      setError(mensajeDeError(err) || 'Error al conectar con la API de productos.');
    } finally {
      setLoading(false);
    }
  }

  const handleOpenModal = (prod?: Producto) => {
    setModalError('');
    if (prod) {
      setEditingId(prod.id);
      setFormNombre(prod.nombre);
      setFormDescripcion(prod.descripcion || '');
      setFormPrecioVenta(prod.precioVenta.toString());
      setFormCostoCompra(prod.costoCompra !== undefined ? prod.costoCompra.toString() : '');
      setFormStockActual(prod.stockActual.toString());
      setFormStockMinimo(prod.stockMinimo.toString());
    } else {
      setEditingId(null);
      setFormNombre('');
      setFormDescripcion('');
      setFormPrecioVenta('');
      setFormCostoCompra('');
      setFormStockActual('10');
      setFormStockMinimo('2');
    }
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setModalError('');
    setError('');
    setSuccessMsg('');
    try {
      if (editingId) {
        await fetchApi(`/productos/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            nombre: formNombre,
            descripcion: formDescripcion || undefined,
            precioVenta: parseFloat(formPrecioVenta),
            costoCompra: formCostoCompra ? parseFloat(formCostoCompra) : undefined,
            stockActual: parseInt(formStockActual, 10),
            stockMinimo: parseInt(formStockMinimo, 10),
          }),
        });
        setSuccessMsg('Producto actualizado con éxito.');
      } else {
        await fetchApi('/productos', {
          method: 'POST',
          body: JSON.stringify({
            nombre: formNombre,
            descripcion: formDescripcion || undefined,
            precioVenta: parseFloat(formPrecioVenta),
            costoCompra: parseFloat(formCostoCompra) || 0,
            stockActual: parseInt(formStockActual, 10),
            stockMinimo: parseInt(formStockMinimo, 10),
          }),
        });
        setSuccessMsg('Producto creado con éxito.');
      }

      setIsModalOpen(false);
      loadProductos();
    } catch (err) {
      setModalError(mensajeDeError(err) || 'Error al guardar producto.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActivo = async (prod: Producto) => {
    setTogglingEstado(true);
    setError('');
    setSuccessMsg('');
    try {
      await fetchApi(`/productos/${prod.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ activo: !prod.activo }),
      });
      setProductoToDeactivate(null);
      setSuccessMsg(
        prod.activo ? `Producto "${prod.nombre}" desactivado.` : `Producto "${prod.nombre}" activado.`,
      );
      loadProductos();
    } catch (err) {
      setError(mensajeDeError(err) || 'Error al cambiar estado del producto.');
      setProductoToDeactivate(null);
    } finally {
      setTogglingEstado(false);
    }
  };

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
        title="Productos"
        description="Catálogo de productos para mostrador y control de stock"
      >
        <Button variant="outline" size="sm" onClick={loadProductos} disabled={loading}>
          <RefreshCw className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          <span>Actualizar</span>
        </Button>
        <Button size="sm" onClick={() => handleOpenModal()}>
          <Plus aria-hidden="true" />
          <span>Nuevo Producto</span>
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

        <Card>
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="flex items-center gap-2">
              <Package className="size-4 text-primary" aria-hidden="true" />
              <span>Inventario Disponible ({productos.length})</span>
            </CardTitle>
          </CardHeader>

          <CardContent className="pt-4">
            {loading && productos.length === 0 ? (
              <div className="space-y-2.5">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : productos.length === 0 ? (
              <EmptyState
                icon={<Package />}
                title="No hay productos registrados"
                description="Añade artículos al catálogo para venderlos en mostrador y controlar su stock."
                action={
                  <Button size="sm" onClick={() => handleOpenModal()}>
                    <Plus aria-hidden="true" />
                    <span>Nuevo Producto</span>
                  </Button>
                }
              />
            ) : (
              <Table mobileCards>
                <TableHeader>
                  <TableRow>
                    <TableHead>Producto</TableHead>
                    <TableHead className="text-right">Precio venta</TableHead>
                    <TableHead className="text-right">Costo compra</TableHead>
                    <TableHead>Stock actual</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {productos.map((p) => {
                    const isLowStock = p.stockActual <= p.stockMinimo;
                    return (
                      <TableRow key={p.id}>
                        <TableCell label="Producto">
                          <div className="min-w-0">
                            <div className="font-semibold text-foreground">{p.nombre}</div>
                            {p.descripcion && (
                              <div className="text-xs text-muted-foreground">{p.descripcion}</div>
                            )}
                          </div>
                        </TableCell>
                        <TableCell label="Precio venta" className="md:text-right font-semibold tabular">
                          ${Number(p.precioVenta).toFixed(2)}
                        </TableCell>
                        <TableCell label="Costo compra" className="md:text-right text-muted-foreground tabular">
                          {p.costoCompra !== undefined ? `$${Number(p.costoCompra).toFixed(2)}` : '—'}
                        </TableCell>
                        <TableCell label="Stock actual">
                          <Badge variant={isLowStock ? 'warning' : 'neutral'} dot>
                            {p.stockActual} unidades{isLowStock ? ' (Stock bajo)' : ''}
                          </Badge>
                        </TableCell>
                        <TableCell label="Estado">
                          <Badge variant={p.activo ? 'success' : 'neutral'} dot>
                            {p.activo ? 'Activo' : 'Inactivo'}
                          </Badge>
                        </TableCell>
                        <TableCell label="Acciones">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenModal(p)}
                              title="Editar"
                            >
                              <Edit aria-hidden="true" />
                              <span>Editar</span>
                            </Button>
                            <Button
                              variant={p.activo ? 'destructive-soft' : 'outline'}
                              size="sm"
                              onClick={() => {
                                if (p.activo) {
                                  setProductoToDeactivate(p);
                                } else {
                                  void handleToggleActivo(p);
                                }
                              }}
                            >
                              {p.activo ? 'Desactivar' : 'Activar'}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </main>

      {/* Modal Crear / Editar Producto */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{editingId ? 'Editar Producto' : 'Nuevo Producto'}</DialogTitle>
            <DialogDescription>
              Completa el precio, costo y niveles de inventario del producto.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
            <DialogBody className="space-y-4">
              {modalError && (
                <Alert variant="destructive" onDismiss={() => setModalError('')}>
                  {modalError}
                </Alert>
              )}

              <Field label="Nombre del producto" required>
                <Input
                  type="text"
                  required
                  placeholder="ej. Producto o artículo de venta"
                  value={formNombre}
                  onChange={(e) => setFormNombre(e.target.value)}
                />
              </Field>

              <Field label="Descripción opcional">
                <Input
                  type="text"
                  placeholder="Detalles, presentación o uso del producto"
                  value={formDescripcion}
                  onChange={(e) => setFormDescripcion(e.target.value)}
                />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Precio venta ($)" required>
                  <Input
                    type="number"
                    step="0.01"
                    required
                    placeholder="12.00"
                    value={formPrecioVenta}
                    onChange={(e) => setFormPrecioVenta(e.target.value)}
                    className="font-mono font-semibold tabular"
                  />
                </Field>
                <Field label="Costo compra ($)" required>
                  <Input
                    type="number"
                    step="0.01"
                    required
                    placeholder="6.00"
                    value={formCostoCompra}
                    onChange={(e) => setFormCostoCompra(e.target.value)}
                    className="font-mono tabular"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Stock actual" required>
                  <Input
                    type="number"
                    required
                    placeholder="10"
                    value={formStockActual}
                    onChange={(e) => setFormStockActual(e.target.value)}
                    className="font-mono tabular"
                  />
                </Field>
                <Field label="Stock mínimo (alerta)" required>
                  <Input
                    type="number"
                    required
                    placeholder="2"
                    value={formStockMinimo}
                    onChange={(e) => setFormStockMinimo(e.target.value)}
                    className="font-mono tabular"
                  />
                </Field>
              </div>
            </DialogBody>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" loading={submitting}>
                {submitting ? 'Guardando...' : 'Guardar Producto'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmación de desactivación */}
      <ConfirmDialog
        open={Boolean(productoToDeactivate)}
        onOpenChange={(open) => {
          if (!open) setProductoToDeactivate(null);
        }}
        title="¿Desactivar este producto?"
        description={
          productoToDeactivate
            ? `El producto "${productoToDeactivate.nombre}" dejará de aparecer en venta de mostrador.`
            : undefined
        }
        variant="destructive"
        confirmLabel="Desactivar producto"
        loading={togglingEstado}
        onConfirm={() => {
          if (productoToDeactivate) void handleToggleActivo(productoToDeactivate);
        }}
      />
    </div>
  );
}
