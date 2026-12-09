'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { useAdminStore } from '@/lib/adminStore';
import { UserPlus, Clock, Edit2, RefreshCw, KeyRound, Users, BadgeCheck } from 'lucide-react';
import { HorariosModal } from '@/components/admin/HorariosModal';
import { InviteEmpleadoModal } from '@/components/admin/InviteEmpleadoModal';
import { ResetPinModal } from '@/components/admin/ResetPinModal';
import { useTenant } from '@/lib/tenant-context';
import { tieneCarnetSalud } from '@/lib/industrias';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar } from '@/components/ui/avatar';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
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

interface UsuarioStaff {
  id: string;
  nombreCompleto: string;
  email?: string;
  rol: 'admin' | 'empleado' | 'recepcion';
  porcentajeComision?: string;
  porcentajeComisionProducto?: string;
  activo: boolean;
  recibeReservas?: boolean;
  tieneHorarioEfectivo?: boolean;
  tokenActivacion?: string;
  registroProfesional?: string | null;
}

export default function AdminEmpleadosPage() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;
  const { nombreComercial, terminologiaEmpleado, terminologiaServicio, industria } = useTenant();
  const usaIdoneidad = tieneCarnetSalud(industria);
  const esSoporte = useAdminStore((s) => Boolean(s.impersonation?.active));

  const [staff, setStaff] = useState<UsuarioStaff[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Modales
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [horariosModalEmpleado, setHorariosModalEmpleado] = useState<{
    id: string;
    nombre: string;
  } | null>(null);
  const [resetPinUsuario, setResetPinUsuario] = useState<{
    id: string;
    nombreCompleto: string;
  } | null>(null);

  // Número de idoneidad (sale en las recetas)
  const [idoneidadUser, setIdoneidadUser] = useState<UsuarioStaff | null>(null);
  const [idoneidadInput, setIdoneidadInput] = useState('');
  const [savingIdoneidad, setSavingIdoneidad] = useState(false);
  const [idoneidadError, setIdoneidadError] = useState('');

  // Modal de edición de comisiones
  const [editingComisionUser, setEditingComisionUser] = useState<UsuarioStaff | null>(null);
  const [comisionServicioInput, setComisionServicioInput] = useState<string>('60');
  const [comisionProductoInput, setComisionProductoInput] = useState<string>('0');
  const [savingComision, setSavingComision] = useState(false);
  const [comisionModalError, setComisionModalError] = useState('');
  const [savingDisponibilidadIds, setSavingDisponibilidadIds] = useState<Set<string>>(
    () => new Set(),
  );

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({
    tenantSlug,
    requiredRole: 'admin',
  });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchApi<UsuarioStaff[]>('/usuarios');
      setStaff(res || []);
    } catch (err) {
      console.error('Error cargando lista de staff:', err);
      setError(mensajeDeError(err) || 'Error al obtener integrantes del equipo.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!canRender) return;
    let cancelado = false;
    (async () => {
      try {
        const res = await fetchApi<UsuarioStaff[]>('/usuarios');
        if (cancelado) return;
        setStaff(res || []);
      } catch (err) {
        if (cancelado) return;
        console.error('Error cargando lista de staff:', err);
        setError(mensajeDeError(err) || 'Error al obtener integrantes del equipo.');
      } finally {
        if (!cancelado) setLoading(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [canRender]);

  const openComisionModal = (u: UsuarioStaff) => {
    setComisionModalError('');
    setEditingComisionUser(u);
    setComisionServicioInput(u.porcentajeComision || '0');
    setComisionProductoInput(u.porcentajeComisionProducto || '0');
  };

  const handleSaveComision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingComisionUser || savingComision) return;

    const valServicio = parseFloat(comisionServicioInput);
    const valProducto = parseFloat(comisionProductoInput || '0');

    if (isNaN(valServicio) || valServicio < 0 || valServicio > 100) {
      setComisionModalError(
        `La comisión de ${terminologiaServicio.toLowerCase()}s debe estar entre 0% y 100%.`,
      );
      return;
    }

    if (isNaN(valProducto) || valProducto < 0 || valProducto > 100) {
      setComisionModalError('La comisión de productos debe estar entre 0% y 100%.');
      return;
    }

    setSavingComision(true);
    setComisionModalError('');
    setError('');
    setSuccessMsg('');

    try {
      await fetchApi(`/usuarios/${editingComisionUser.id}/comision`, {
        method: 'PATCH',
        body: JSON.stringify({
          porcentajeComision: valServicio,
          porcentajeComisionProducto: valProducto,
        }),
      });

      setSuccessMsg('Porcentajes de comisión actualizados correctamente.');
      setEditingComisionUser(null);
      loadStaff();
    } catch (err) {
      setComisionModalError(mensajeDeError(err) || 'Error al actualizar comisiones.');
    } finally {
      setSavingComision(false);
    }
  };

  const handleSaveIdoneidad = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idoneidadUser || savingIdoneidad) return;
    setSavingIdoneidad(true);
    setIdoneidadError('');
    try {
      await fetchApi(`/usuarios/${idoneidadUser.id}/registro-profesional`, {
        method: 'PATCH',
        body: JSON.stringify({ registroProfesional: idoneidadInput.trim() }),
      });
      setSuccessMsg('Número de idoneidad guardado.');
      setIdoneidadUser(null);
      loadStaff();
    } catch (err) {
      setIdoneidadError(mensajeDeError(err) || 'No se pudo guardar el número de idoneidad.');
    } finally {
      setSavingIdoneidad(false);
    }
  };

  const handleToggleDisponibilidad = async (usuario: UsuarioStaff, nuevoValor: boolean) => {
    if (savingDisponibilidadIds.has(usuario.id) || currentUser?.rol !== 'admin') {
      return;
    }

    const valorAnterior = usuario.recibeReservas ?? true;

    setError('');
    setSuccessMsg('');
    setStaff((prev) =>
      prev.map((item) =>
        item.id === usuario.id ? { ...item, recibeReservas: nuevoValor } : item,
      ),
    );
    setSavingDisponibilidadIds((prev) => {
      const next = new Set(prev);
      next.add(usuario.id);
      return next;
    });

    try {
      await fetchApi(`/usuarios/${usuario.id}/disponibilidad`, {
        method: 'PATCH',
        body: JSON.stringify({ recibeReservas: nuevoValor }),
      });
    } catch (err) {
      setStaff((prev) =>
        prev.map((item) =>
          item.id === usuario.id ? { ...item, recibeReservas: valorAnterior } : item,
        ),
      );
      setError(mensajeDeError(err) || 'No se pudo actualizar si recibe reservas en línea.');
    } finally {
      setSavingDisponibilidadIds((prev) => {
        const next = new Set(prev);
        next.delete(usuario.id);
        return next;
      });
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
        title={`${terminologiaEmpleado}s`}
        description={`Administra el equipo de ${nombreComercial}, comisiones por venta y horarios laborales.`}
      >
        <Button variant="outline" size="sm" onClick={loadStaff} disabled={loading}>
          <RefreshCw className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          <span>Actualizar</span>
        </Button>
        <Button size="sm" onClick={() => setIsInviteModalOpen(true)} disabled={esSoporte}>
          <UserPlus aria-hidden="true" />
          <span>Invitar {terminologiaEmpleado}</span>
        </Button>
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-6xl w-full mx-auto p-4 pb-24 sm:p-6 space-y-6">
        {esSoporte && (
          <Alert variant="info">
            En modo soporte no se puede invitar personal ni resetear PIN: eso lo hace el dueño
            desde su cuenta.
          </Alert>
        )}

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

        {loading && staff.length === 0 ? (
          <div className="space-y-2.5">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : staff.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title="Aún no hay integrantes en el equipo"
            description={`Invita al primer integrante (${terminologiaEmpleado.toLowerCase()}) para asignar horarios y comisiones.`}
            action={
              <Button size="sm" onClick={() => setIsInviteModalOpen(true)} disabled={esSoporte}>
                <UserPlus aria-hidden="true" />
                <span>Invitar {terminologiaEmpleado}</span>
              </Button>
            }
          />
        ) : (
          <Table mobileCards>
            <TableHeader>
              <TableRow>
                <TableHead>Integrante</TableHead>
                <TableHead>Rol</TableHead>
                <TableHead>Acceso</TableHead>
                <TableHead>Reservas</TableHead>
                <TableHead>Comisiones</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {staff.map((u) => (
                <TableRow key={u.id}>
                  <TableCell label="Integrante">
                    <div className="flex items-center justify-end md:justify-start gap-3 min-w-0">
                      <Avatar name={u.nombreCompleto} size="md" className="hidden sm:inline-flex" />
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">
                          {u.nombreCompleto}
                        </div>
                        <div className="text-xs text-muted-foreground truncate">
                          {u.email || 'Acceso por PIN'}
                        </div>
                        {usaIdoneidad && u.registroProfesional && (
                          <div className="text-xs text-muted-foreground truncate">
                            Idoneidad: {u.registroProfesional}
                          </div>
                        )}
                      </div>
                    </div>
                  </TableCell>

                  <TableCell label="Rol">
                    <Badge variant="neutral" className="uppercase">
                      {u.rol}
                    </Badge>
                  </TableCell>

                  <TableCell label="Acceso">
                    <Badge variant={u.activo ? 'success' : 'warning'} dot>
                      {u.rol === 'admin'
                        ? u.activo
                          ? 'Activo'
                          : 'Pendiente de activación'
                        : u.activo
                          ? 'Activo (Con PIN)'
                          : 'Pendiente de PIN'}
                    </Badge>
                  </TableCell>

                  <TableCell label="Reservas">
                    {u.rol === 'empleado' || u.rol === 'admin' ? (
                      <div className="flex flex-col items-end md:items-start gap-1">
                        <div className="inline-flex items-center justify-end md:justify-start gap-2.5">
                          <Switch
                            checked={u.recibeReservas ?? true}
                            onCheckedChange={(checked) => handleToggleDisponibilidad(u, checked)}
                            disabled={
                              savingDisponibilidadIds.has(u.id) || currentUser?.rol !== 'admin'
                            }
                            aria-label={`Recibe reservas: ${u.nombreCompleto}`}
                          />
                          <span
                            className={cn(
                              'text-xs font-medium',
                              (u.recibeReservas ?? true)
                                ? 'text-foreground'
                                : 'text-muted-foreground',
                            )}
                          >
                            {(u.recibeReservas ?? true) ? 'Activado' : 'Apagado'}
                          </span>
                        </div>
                        {u.activo && (u.recibeReservas ?? true) && u.tieneHorarioEfectivo === false && (
                          <p className="text-xs font-medium text-warning">
                            Sin horario: no recibe reservas en línea
                          </p>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>

                  <TableCell label="Comisiones">
                    {u.rol === 'empleado' ? (
                      <div className="inline-flex items-center gap-2 flex-wrap justify-end md:justify-start">
                        <span className="text-xs font-medium text-foreground tabular">
                          {u.porcentajeComision || '0'}% {terminologiaServicio}s ·{' '}
                          {u.porcentajeComisionProducto || '0'}% Prod.
                        </span>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => openComisionModal(u)}
                          aria-label={`Editar comisiones de ${u.nombreCompleto}`}
                          title="Editar comisiones"
                        >
                          <Edit2 aria-hidden="true" />
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>

                  <TableCell label="Acciones">
                    <div className="flex items-center justify-end gap-2 flex-wrap">
                      {(u.rol === 'empleado' || u.rol === 'admin') && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setHorariosModalEmpleado({ id: u.id, nombre: u.nombreCompleto })
                          }
                        >
                          <Clock aria-hidden="true" />
                          <span>Horarios</span>
                        </Button>
                      )}
                      {usaIdoneidad && (u.rol === 'empleado' || u.rol === 'admin') && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setIdoneidadError('');
                            setIdoneidadInput(u.registroProfesional || '');
                            setIdoneidadUser(u);
                          }}
                          aria-label={`Número de idoneidad de ${u.nombreCompleto}`}
                        >
                          <BadgeCheck aria-hidden="true" />
                          <span>Idoneidad</span>
                        </Button>
                      )}
                      {u.rol !== 'admin' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setResetPinUsuario({ id: u.id, nombreCompleto: u.nombreCompleto })
                          }
                          disabled={esSoporte}
                          title="Resetear PIN de acceso"
                        >
                          <KeyRound aria-hidden="true" />
                          <span>Resetear PIN</span>
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </main>

      {/* Modal Editar Comisiones */}
      <Dialog
        open={Boolean(editingComisionUser)}
        onOpenChange={(open) => {
          if (!open) setEditingComisionUser(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              Comisiones de {editingComisionUser?.nombreCompleto}
            </DialogTitle>
            <DialogDescription>
              Configura el porcentaje de comisión por {terminologiaServicio.toLowerCase()} y por
              venta de productos.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveComision} className="flex flex-col flex-1 min-h-0">
            <DialogBody className="space-y-4">
              {comisionModalError && (
                <Alert variant="destructive" onDismiss={() => setComisionModalError('')}>
                  {comisionModalError}
                </Alert>
              )}

              <Field label={`Comisión ${terminologiaServicio}s (%)`} required>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  required
                  value={comisionServicioInput}
                  onChange={(e) => setComisionServicioInput(e.target.value)}
                  className="font-mono font-semibold tabular"
                />
              </Field>

              <Field label="Comisión productos (%)" required>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  required
                  value={comisionProductoInput}
                  onChange={(e) => setComisionProductoInput(e.target.value)}
                  className="font-mono font-semibold tabular"
                />
              </Field>
            </DialogBody>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingComisionUser(null)}
              >
                Cancelar
              </Button>
              <Button type="submit" loading={savingComision}>
                {savingComision ? 'Guardando...' : 'Guardar comisiones'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(idoneidadUser)}
        protegerDatos
        onOpenChange={(open) => {
          if (!open) setIdoneidadUser(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Idoneidad de {idoneidadUser?.nombreCompleto}</DialogTitle>
            <DialogDescription>
              Opcional. Aparece en las recetas junto a su nombre.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveIdoneidad} className="flex flex-col flex-1 min-h-0">
            <DialogBody className="space-y-4">
              {idoneidadError && <Alert variant="destructive">{idoneidadError}</Alert>}
              <Field label="Número de idoneidad">
                <Input
                  maxLength={60}
                  value={idoneidadInput}
                  onChange={(e) => setIdoneidadInput(e.target.value)}
                />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIdoneidadUser(null)}>
                Cancelar
              </Button>
              <Button type="submit" loading={savingIdoneidad}>
                Guardar idoneidad
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Invitar Empleado */}
      <InviteEmpleadoModal
        isOpen={isInviteModalOpen}
        tenantSlug={tenantSlug}
        onClose={() => setIsInviteModalOpen(false)}
        onSuccess={loadStaff}
      />

      {/* Modal Configuración Horario Empleado */}
      {horariosModalEmpleado && (
        <HorariosModal
          isOpen={!!horariosModalEmpleado}
          empleadoId={horariosModalEmpleado.id}
          empleadoNombre={horariosModalEmpleado.nombre}
          onClose={() => {
            setHorariosModalEmpleado(null);
            void loadStaff();
          }}
        />
      )}

      {/* Modal Resetear PIN */}
      <ResetPinModal
        isOpen={!!resetPinUsuario}
        usuario={resetPinUsuario}
        onClose={() => setResetPinUsuario(null)}
        onSuccess={loadStaff}
      />
    </div>
  );
}
