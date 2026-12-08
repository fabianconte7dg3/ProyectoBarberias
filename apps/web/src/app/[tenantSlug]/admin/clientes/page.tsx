'use client';

import React, { useState, useEffect } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams, useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import {
  Search,
  Plus,
  UserCheck,
  MessageSquare,
  Edit,
  Eye,
  Ban,
  Users,
  ShieldCheck,
  Award,
  AlertTriangle,
  X,
} from 'lucide-react';
import { reservaClienteSchema } from '@/lib/types';
import { coincideBusquedaTelefono, construirUrlWhatsApp } from '@/lib/telefono';
import { normalizarTextoBusqueda } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field } from '@/components/ui/field';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { StatCard } from '@/components/ui/stat-card';
import { Avatar } from '@/components/ui/avatar';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from '@/components/ui/dialog';
import { ToastProvider, useToast } from '@/components/ui/toast';

const CLIENTES_PAGE_SIZE = 25;

interface Cliente {
  id: string;
  telefonoWhatsapp: string;
  nombreCompleto: string | null;
  emailFacturacion: string | null;
  notasPreferencia: string | null;
  totalAsistencias: number;
  ausenciasStrikes: number;
  totalGastado: string | number;
  bloqueado: boolean;
  aceptaMarketing: boolean;
  createdAt: string;
}

function AdminClientesContent() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.tenantSlug as string;
  const toast = useToast();

  const [clientesList, setClientesList] = useState<Cliente[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filtros y paginación por tramos
  const [searchTerm, setSearchTerm] = useState('');
  const [filtroMkt, setFiltroMkt] = useState<'todos' | 'ley81' | 'strikes' | 'bloqueados'>('todos');
  const [visibleCount, setVisibleCount] = useState(CLIENTES_PAGE_SIZE);

  // Modal Crear Cliente
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formNombre, setFormNombre] = useState('');
  const [formTelefono, setFormTelefono] = useState('');
  const [formNotas, setFormNotas] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Fechas de inasistencia por cliente
  const [inasistenciasPorCliente, setInasistenciasPorCliente] = useState<Record<string, { fecha: string }[]>>({});
  const [inasistenciasAbiertoParaCliente, setInasistenciasAbiertoParaCliente] = useState<string | null>(null);

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({ tenantSlug });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));
  const puedeModificarCliente =
    currentUser?.rol === 'admin' || currentUser?.rol === 'recepcion';

  useEffect(() => {
    if (!canRender) return;
    loadClientes();
  }, [canRender]);

  async function loadClientes() {
    setLoading(true);
    setError('');
    try {
      const res = await fetchApi<Cliente[]>('/clientes');
      setClientesList(res);
    } catch (err) {
      console.error('Error cargando clientes:', err);
      setError(mensajeDeError(err) || 'Error cargando la lista de clientes.');
    } finally {
      setLoading(false);
    }
  }

  const handleOpenCreateModal = () => {
    if (!puedeModificarCliente) return;
    setFormNombre('');
    setFormTelefono('');
    setFormNotas('');
    setFormError('');
    setIsModalOpen(true);
  };

  const handleVerInasistencias = async (clienteId: string) => {
    if (inasistenciasAbiertoParaCliente === clienteId) {
      setInasistenciasAbiertoParaCliente(null);
      return;
    }
    setInasistenciasAbiertoParaCliente(clienteId);
    if (!inasistenciasPorCliente[clienteId]) {
      try {
        const res = await fetchApi<{ fecha: string }[]>(`/clientes/${clienteId}/inasistencias`);
        setInasistenciasPorCliente((prev) => ({ ...prev, [clienteId]: res || [] }));
      } catch (err) {
        console.error('Error cargando fechas de inasistencia:', err);
      }
    }
  };

  const handleSaveCliente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeModificarCliente) return;
    const telefonoResult = reservaClienteSchema.shape.telefono.safeParse(formTelefono);
    if (!telefonoResult.success) {
      setFormError(telefonoResult.error.issues[0]?.message || 'Verifica el número ingresado');
      return;
    }

    setSaving(true);
    setFormError('');

    try {
      await fetchApi('/clientes', {
        method: 'POST',
        body: JSON.stringify({
          nombreCompleto: formNombre.trim() || 'Cliente Registrado',
          telefonoWhatsapp: telefonoResult.data,
          notasPreferencia: formNotas.trim() || undefined,
        }),
      });

      setIsModalOpen(false);
      toast.success('Cliente registrado', 'El cliente fue agregado al directorio.');
      loadClientes();
    } catch (err) {
      console.error('Error guardando cliente:', err);
      setFormError(mensajeDeError(err) || 'Error guardando datos del cliente.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBloqueo = async (c: Cliente) => {
    if (!puedeModificarCliente) return;
    try {
      await fetchApi(`/clientes/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ bloqueado: !c.bloqueado }),
      });
      toast.success(
        c.bloqueado ? 'Cliente desbloqueado' : 'Cliente bloqueado',
        c.nombreCompleto || c.telefonoWhatsapp,
      );
      loadClientes();
    } catch (err) {
      toast.error('No se pudo cambiar el estado', mensajeDeError(err) || 'Error al cambiar estado de bloqueo.');
    }
  };

  const handleToggleMarketingDirect = async (c: Cliente) => {
    if (!puedeModificarCliente) return;
    try {
      await fetchApi(`/clientes/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ aceptaMarketing: !c.aceptaMarketing }),
      });
      toast.success(
        'Preferencia Ley 81 actualizada',
        !c.aceptaMarketing ? 'Opt-In autorizado.' : 'Opt-In revocado.',
      );
      loadClientes();
    } catch (err) {
      toast.error('Error al actualizar Ley 81', mensajeDeError(err) || 'Error al actualizar preferencia Ley 81.');
    }
  };

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    setVisibleCount(CLIENTES_PAGE_SIZE);
  };

  const handleFiltroChange = (filtro: 'todos' | 'ley81' | 'strikes' | 'bloqueados') => {
    setFiltroMkt(filtro);
    setVisibleCount(CLIENTES_PAGE_SIZE);
  };

  const filteredClientes = clientesList.filter((c) => {
    const search = normalizarTextoBusqueda(searchTerm).trim();
    const matchesSearch =
      normalizarTextoBusqueda(c.nombreCompleto || '').includes(search) ||
      coincideBusquedaTelefono(c.telefonoWhatsapp, searchTerm) ||
      normalizarTextoBusqueda(c.emailFacturacion || '').includes(search);

    if (!matchesSearch) return false;

    if (filtroMkt === 'ley81') return c.aceptaMarketing;
    if (filtroMkt === 'strikes') return c.ausenciasStrikes > 0;
    if (filtroMkt === 'bloqueados') return c.bloqueado;

    return true;
  });

  const visibleClientes = filteredClientes.slice(0, visibleCount);
  const hayMasClientes = visibleClientes.length < filteredClientes.length;

  const totalClientes = clientesList.length;
  const optInMktCount = clientesList.filter((c) => c.aceptaMarketing).length;
  const clientesFielesCount = clientesList.filter((c) => Number(c.totalGastado || 0) >= 50).length;
  const clientesStrikesCount = clientesList.filter((c) => c.ausenciasStrikes > 0).length;

  if (!canRender) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 text-sm font-medium text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  const initialSkeleton = loading && clientesList.length === 0;

  return (
    <div className="min-h-screen min-w-0 bg-background text-foreground flex flex-col font-sans">
      <AdminPageHeader
        title="Clientes"
        description="Directorio de clientes, historial de consumo (LTV), ausencias y consentimientos Ley 81"
      >
        {puedeModificarCliente && (
          <Button type="button" size="sm" onClick={handleOpenCreateModal}>
            <Plus />
            <span>Registrar nuevo cliente</span>
          </Button>
        )}
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {error && (
          <Alert variant="destructive" title="No se pudo cargar el directorio">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{error}</span>
              <Button type="button" variant="outline" size="sm" onClick={loadClientes}>
                Reintentar
              </Button>
            </div>
          </Alert>
        )}

        {initialSkeleton ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
            </div>
            <Skeleton className="h-16 w-full rounded-xl" />
            <div className="space-y-3">
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>
          </div>
        ) : (
          <>
            {/* KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <StatCard
                variant="card"
                label="Total clientes"
                value={totalClientes}
                hint="Registrados en sistema"
                icon={<Users />}
              />

              <StatCard
                variant="card"
                label="Clientes VIP (LTV > $50)"
                value={clientesFielesCount}
                hint="Alto valor de consumo"
                icon={<Award />}
              />

              <StatCard
                variant="card"
                label="Opt-In Ley 81"
                value={optInMktCount}
                hint="Autorizan mensajería"
                icon={<ShieldCheck />}
              />

              <StatCard
                variant="card"
                label="Con ausencias"
                value={
                  <span className={clientesStrikesCount > 0 ? 'text-warning' : undefined}>
                    {clientesStrikesCount}
                  </span>
                }
                hint="Con strikes registrados"
                icon={<AlertTriangle className={clientesStrikesCount > 0 ? 'text-warning' : undefined} />}
              />
            </div>

            {/* Buscador y filtros */}
            <Card>
              <CardContent className="p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                <div className="w-full md:w-80">
                  <Input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    placeholder="Buscar por nombre, WhatsApp o email..."
                    aria-label="Buscar clientes"
                    leadingIcon={<Search />}
                    trailingIcon={
                      searchTerm ? (
                        <button
                          type="button"
                          onClick={() => handleSearchChange('')}
                          aria-label="Limpiar búsqueda"
                          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-hover hover:text-foreground cursor-pointer"
                        >
                          <X className="size-3.5" />
                        </button>
                      ) : undefined
                    }
                  />
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-0.5 md:pb-0">
                  <Button
                    type="button"
                    size="sm"
                    variant={filtroMkt === 'todos' ? 'default' : 'outline'}
                    onClick={() => handleFiltroChange('todos')}
                  >
                    Todos ({totalClientes})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={filtroMkt === 'ley81' ? 'default' : 'outline'}
                    onClick={() => handleFiltroChange('ley81')}
                  >
                    Opt-In Ley 81 ({optInMktCount})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={filtroMkt === 'strikes' ? 'default' : 'outline'}
                    onClick={() => handleFiltroChange('strikes')}
                  >
                    Con ausencias ({clientesStrikesCount})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={filtroMkt === 'bloqueados' ? 'default' : 'outline'}
                    onClick={() => handleFiltroChange('bloqueados')}
                  >
                    Bloqueados
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Lista de Clientes: tabla en escritorio, tarjetas en móvil */}
            {filteredClientes.length === 0 ? (
              <EmptyState
                icon={<Users />}
                title={
                  clientesList.length === 0
                    ? 'Aún no hay clientes registrados'
                    : 'No se encontraron clientes con este filtro'
                }
                description={
                  clientesList.length === 0
                    ? 'Registra tu primer cliente para llevar historial de citas, consumo y consentimiento Ley 81.'
                    : 'Prueba modificando el término de búsqueda o seleccionando "Todos".'
                }
                action={
                  clientesList.length === 0 ? (
                    puedeModificarCliente ? (
                      <Button type="button" size="sm" onClick={handleOpenCreateModal}>
                        <Plus />
                        <span>Registrar nuevo cliente</span>
                      </Button>
                    ) : undefined
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSearchTerm('');
                        setFiltroMkt('todos');
                        setVisibleCount(CLIENTES_PAGE_SIZE);
                      }}
                    >
                      Limpiar filtros
                    </Button>
                  )
                }
              />
            ) : (
              <>
              <Table mobileCards>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cliente</TableHead>
                    <TableHead>WhatsApp y contacto</TableHead>
                    <TableHead className="text-center">Asistencias</TableHead>
                    <TableHead className="text-right">Consumo (LTV)</TableHead>
                    <TableHead className="text-center">Strikes</TableHead>
                    <TableHead className="text-center">Ley 81 Opt-In</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {visibleClientes.map((c) => {
                    const waUrl = construirUrlWhatsApp(c.telefonoWhatsapp);
                    const displayName = c.nombreCompleto || 'Cliente Registrado';

                    return (
                      <TableRow
                        key={c.id}
                        onClick={(e) => {
                          const target = e.target as HTMLElement | null;
                          if (
                            target?.closest(
                              'a, button, input, select, textarea, [role="button"], [role="link"], [data-no-row-nav]',
                            )
                          ) {
                            return;
                          }
                          router.push(`/${tenantSlug}/admin/clientes/${c.id}`);
                        }}
                        className="cursor-pointer md:cursor-default"
                      >
                        <TableCell label="Cliente">
                          <div className="flex items-center justify-end md:justify-start gap-3 min-w-0">
                            <Avatar name={displayName} size="md" className="hidden md:inline-flex" />
                            <div className="min-w-0 text-right md:text-left">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  router.push(`/${tenantSlug}/admin/clientes/${c.id}`);
                                }}
                                className="font-semibold text-foreground hover:text-primary transition-colors text-left truncate max-w-full cursor-pointer"
                              >
                                {displayName}
                              </button>
                              {c.notasPreferencia && (
                                <span className="text-xs text-muted-foreground truncate max-w-[220px] md:max-w-xs block">
                                  &ldquo;{c.notasPreferencia}&rdquo;
                                </span>
                              )}
                            </div>
                          </div>
                        </TableCell>

                        <TableCell label="WhatsApp">
                          <div className="space-y-0.5">
                            {waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline tabular"
                              >
                                <MessageSquare className="size-3.5 shrink-0" />
                                <span>{c.telefonoWhatsapp}</span>
                              </a>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground tabular">
                                <MessageSquare className="size-3.5 shrink-0" />
                                <span>{c.telefonoWhatsapp}</span>
                              </span>
                            )}
                            {c.emailFacturacion && (
                              <span className="text-xs text-muted-foreground block truncate max-w-[200px] md:max-w-none">
                                {c.emailFacturacion}
                              </span>
                            )}
                          </div>
                        </TableCell>

                        <TableCell label="Asistencias" className="md:text-center font-semibold tabular">
                          {c.totalAsistencias}
                        </TableCell>

                        <TableCell label="Consumo (LTV)" className="md:text-right font-semibold text-success tabular">
                          ${Number(c.totalGastado || 0).toFixed(2)}
                        </TableCell>

                        <TableCell label="Strikes" className="md:text-center relative">
                          {c.ausenciasStrikes > 0 ? (
                            <div className="inline-block relative">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleVerInasistencias(c.id);
                                }}
                                title="Ver fechas de inasistencia"
                                className="cursor-pointer"
                              >
                                <Badge
                                  variant={c.ausenciasStrikes >= 3 ? 'destructive' : 'warning'}
                                  dot
                                  className="tabular"
                                >
                                  {c.ausenciasStrikes} {c.ausenciasStrikes === 1 ? 'strike' : 'strikes'}
                                </Badge>
                              </button>

                              {inasistenciasAbiertoParaCliente === c.id && (
                                <div
                                  data-no-row-nav="true"
                                  className="absolute z-20 right-0 mt-1.5 w-52 max-w-[calc(100vw-3rem)] bg-popover border border-border rounded-xl shadow-lg p-3 text-left"
                                >
                                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                                    Fechas de inasistencia
                                  </p>
                                  {!inasistenciasPorCliente[c.id] ? (
                                    <p className="text-xs text-muted-foreground">Cargando...</p>
                                  ) : inasistenciasPorCliente[c.id].length === 0 ? (
                                    <p className="text-xs text-muted-foreground">Sin registros.</p>
                                  ) : (
                                    <ul className="space-y-1">
                                      {inasistenciasPorCliente[c.id].map((i, idx) => (
                                        <li key={idx} className="text-xs text-foreground tabular">
                                          {new Date(i.fecha).toLocaleDateString('es-PA', {
                                            day: '2-digit',
                                            month: 'short',
                                            year: 'numeric',
                                          })}
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground tabular">0</span>
                          )}
                        </TableCell>

                        <TableCell label="Ley 81 Opt-In" className="md:text-center">
                          {puedeModificarCliente ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleToggleMarketingDirect(c);
                              }}
                              title="Haz clic para cambiar permiso Ley 81"
                              className="cursor-pointer"
                            >
                              <Badge variant={c.aceptaMarketing ? 'primary' : 'neutral'}>
                                {c.aceptaMarketing ? 'AUTORIZADO' : 'NO OPT-IN'}
                              </Badge>
                            </button>
                          ) : (
                            <Badge variant={c.aceptaMarketing ? 'primary' : 'neutral'}>
                              {c.aceptaMarketing ? 'AUTORIZADO' : 'NO OPT-IN'}
                            </Badge>
                          )}
                        </TableCell>

                        <TableCell label="Acciones" className="md:text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                router.push(`/${tenantSlug}/admin/clientes/${c.id}`);
                              }}
                              title={puedeModificarCliente ? 'Ver perfil' : 'Ver ficha'}
                              aria-label={
                                puedeModificarCliente
                                  ? `Ver perfil de ${displayName}`
                                  : `Ver ficha de ${displayName}`
                              }
                            >
                              {puedeModificarCliente ? <Edit /> : <Eye />}
                            </Button>
                            {puedeModificarCliente && (
                              <Button
                                type="button"
                                variant={c.bloqueado ? 'destructive' : 'outline'}
                                size="icon-sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleToggleBloqueo(c);
                                }}
                                title={c.bloqueado ? 'Desbloquear cliente' : 'Bloquear cliente'}
                                aria-label={
                                  c.bloqueado
                                    ? `Desbloquear a ${displayName}`
                                    : `Bloquear a ${displayName}`
                                }
                              >
                                <Ban />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
                <p className="text-xs text-muted-foreground tabular">
                  Mostrando {visibleClientes.length} de {filteredClientes.length}{' '}
                  {filteredClientes.length === 1 ? 'cliente' : 'clientes'}
                </p>
                {hayMasClientes && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setVisibleCount((prev) => prev + CLIENTES_PAGE_SIZE)}
                  >
                    Mostrar más (
                    {Math.min(
                      CLIENTES_PAGE_SIZE,
                      filteredClientes.length - visibleClientes.length,
                    )}
                    )
                  </Button>
                )}
              </div>
              </>
            )}
          </>
        )}
      </main>

      <Dialog open={puedeModificarCliente && isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserCheck className="size-4 text-primary" />
              <span>Registrar nuevo cliente</span>
            </DialogTitle>
            <DialogDescription>
              Agrega un cliente al directorio para llevar su historial de consumo y citas.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveCliente}>
            <DialogBody className="space-y-4">
              <Field label="Nombre completo">
                <Input
                  type="text"
                  value={formNombre}
                  onChange={(e) => setFormNombre(e.target.value)}
                  placeholder="Ej. Juan Pérez"
                />
              </Field>

              <Field label="WhatsApp / Teléfono" required>
                <Input
                  type="text"
                  required
                  value={formTelefono}
                  onChange={(e) => setFormTelefono(e.target.value)}
                  placeholder="+50766001122"
                  className="tabular"
                />
              </Field>

              <Field label="Notas / Preferencias">
                <Textarea
                  rows={3}
                  value={formNotas}
                  onChange={(e) => setFormNotas(e.target.value)}
                  placeholder="Ej. Preferencias de atención, horarios habituales, indicaciones..."
                />
              </Field>

              {formError && <Alert variant="destructive">{formError}</Alert>}
            </DialogBody>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => setIsModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" loading={saving}>
                {saving ? 'Guardando...' : 'Guardar cliente'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function AdminClientesPage() {
  return (
    <ToastProvider>
      <AdminClientesContent />
    </ToastProvider>
  );
}
