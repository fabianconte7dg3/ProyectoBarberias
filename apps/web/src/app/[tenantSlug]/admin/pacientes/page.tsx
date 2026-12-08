'use client';

import { PacienteAvatarAuth } from '@/components/pacientes/PacienteAvatar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  BellRing,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  MessageCircle,
  PawPrint,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';
import { tieneCarnetSalud } from '@/lib/industrias';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { useTenant } from '@/lib/tenant-context';
import { buildTenantPublicUrl } from '@/lib/tenant-url';
import {
  construirMensajeProximaDosis,
  construirUrlWhatsApp,
  formatFechaCorta,
  formatFechaHoraCorta,
  formatNumeroExpediente,
  type PacienteBusquedaItem,
  type PacienteBusquedaResponse,
  type ProximaDosisItem,
  type RegistroSaludItem,
} from '@/lib/carnet-salud';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToastProvider, useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 300;

function PacientesPageContent() {
  const params = useParams<{ tenantSlug: string }>();
  const tenantSlug = params.tenantSlug;
  const toast = useToast();

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({ tenantSlug });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));
  const { industria, nombreComercial } = useTenant();
  const esVeterinaria = tieneCarnetSalud(industria);

  const [tab, setTab] = useState<'pacientes' | 'proximas'>('pacientes');

  // Estado pestaña Pacientes
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [pacientes, setPacientes] = useState<PacienteBusquedaItem[]>([]);
  const [totalPacientes, setTotalPacientes] = useState(0);
  const [loadingPacientes, setLoadingPacientes] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorPacientes, setErrorPacientes] = useState<string | null>(null);
  const searchSeqRef = useRef(0);

  // Estado pestaña Próximas dosis
  const [proximas, setProximas] = useState<ProximaDosisItem[]>([]);
  const [loadingProximas, setLoadingProximas] = useState(true);
  const [errorProximas, setErrorProximas] = useState<string | null>(null);
  const [marcandoAvisoId, setMarcandoAvisoId] = useState<string | null>(null);

  // Debounce del buscador
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const cargarPacientes = useCallback(
    async (query: string, desde = 0, append = false) => {
      const seq = ++searchSeqRef.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoadingPacientes(true);
      }
      setErrorPacientes(null);

      try {
        const qs = new URLSearchParams({
          limite: String(PAGE_SIZE),
          desde: String(desde),
        });
        if (query) {
          qs.set('q', query);
        }
        const res = await fetchApi<PacienteBusquedaResponse>(
          `/pacientes/buscar?${qs.toString()}`,
        );
        if (seq !== searchSeqRef.current) return;

        setTotalPacientes(res.total);
        setPacientes((prev) => (append ? [...prev, ...res.items] : res.items));
      } catch (err) {
        if (seq !== searchSeqRef.current) return;
        setErrorPacientes(mensajeDeError(err, 'No se pudieron cargar los pacientes.'));
      } finally {
        if (seq === searchSeqRef.current) {
          setLoadingPacientes(false);
          setLoadingMore(false);
        }
      }
    },
    [],
  );

  const cargarProximas = useCallback(async () => {
    setLoadingProximas(true);
    setErrorProximas(null);
    try {
      const res = await fetchApi<ProximaDosisItem[]>('/registros-salud/proximas?dias=30');
      setProximas(res || []);
    } catch (err) {
      setErrorProximas(mensajeDeError(err, 'No se pudieron cargar las próximas dosis.'));
    } finally {
      setLoadingProximas(false);
    }
  }, []);

  useEffect(() => {
    if (!canRender || !esVeterinaria) return;
    void Promise.resolve().then(() => cargarPacientes(debouncedQuery, 0, false));
  }, [canRender, esVeterinaria, debouncedQuery, cargarPacientes]);

  useEffect(() => {
    if (!canRender || !esVeterinaria) return;
    void Promise.resolve().then(() => cargarProximas());
  }, [canRender, esVeterinaria, cargarProximas]);

  const handleMostrarMas = () => {
    if (loadingMore || pacientes.length >= totalPacientes) return;
    void cargarPacientes(debouncedQuery, pacientes.length, true);
  };

  const handleMarcarAviso = async (item: ProximaDosisItem) => {
    setMarcandoAvisoId(item.registroId);
    try {
      const actualizado = await fetchApi<RegistroSaludItem>(
        `/registros-salud/${item.registroId}/aviso`,
        { method: 'PATCH' },
      );
      const fechaAviso = actualizado.avisoEnviadoAt ?? new Date().toISOString();
      setProximas((prev) =>
        prev.map((p) =>
          p.registroId === item.registroId ? { ...p, avisoEnviadoAt: fechaAviso } : p,
        ),
      );
      toast.success('Aviso registrado', `Se marcó como avisado para ${item.pacienteNombre}.`);
    } catch (err) {
      toast.error('No se pudo registrar el aviso', mensajeDeError(err));
    } finally {
      setMarcandoAvisoId(null);
    }
  };

  if (!canRender) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 text-sm font-medium text-muted-foreground">
        Verificando sesión...
      </div>
    );
  }

  if (!esVeterinaria) {
    return (
      <div className="flex-1 min-w-0 flex flex-col bg-background text-foreground">
        <AdminPageHeader
          title="Pacientes"
          description="Carnet de salud y seguimiento veterinario"
        />
        <main className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6">
          <EmptyState
            icon={<PawPrint />}
            title="Disponible solo para veterinarias"
            description="El directorio de pacientes y carnet de salud está habilitado únicamente para negocios de industria veterinaria."
          />
        </main>
      </div>
    );
  }

  const vencidasCount = proximas.filter((p) => p.vencida).length;

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-background text-foreground">
      <AdminPageHeader
        eyebrow={
          <>
            <span aria-hidden="true" className="size-2 rounded-full bg-primary shrink-0" />
            <span className="truncate">{nombreComercial}</span>
          </>
        }
        title="Pacientes"
        description="Busca la mascota para abrir su ficha o revisa las próximas dosis."
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            void cargarPacientes(debouncedQuery, 0, false);
            void cargarProximas();
          }}
          disabled={loadingPacientes || loadingProximas}
        >
          <RefreshCw
            className={loadingPacientes || loadingProximas ? 'animate-spin' : ''}
            aria-hidden="true"
          />
          <span>Actualizar</span>
        </Button>
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-4xl w-full mx-auto p-4 sm:p-6 space-y-5">
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as 'pacientes' | 'proximas')}
        >
          <TabsList variant="segmented" className="w-full sm:w-auto">
            <TabsTrigger value="pacientes">
              <PawPrint className="size-4" aria-hidden="true" />
              <span>Pacientes</span>
              {totalPacientes > 0 && (
                <Badge variant="neutral" className="tabular ml-0.5">
                  {totalPacientes}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="proximas">
              <BellRing className="size-4" aria-hidden="true" />
              <span>Próximas dosis</span>
              <Badge
                variant={vencidasCount > 0 ? 'destructive' : 'neutral'}
                className="tabular ml-0.5"
              >
                {proximas.length}
              </Badge>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="pacientes" className="space-y-4 pt-1">
            <div className="relative">
              <Input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Mascota, dueño, EXP o chip"
                aria-label="Buscar pacientes"
                leadingIcon={<Search className="size-4" aria-hidden="true" />}
                trailingIcon={
                  searchInput ? (
                    <button
                      type="button"
                      onClick={() => setSearchInput('')}
                      aria-label="Limpiar búsqueda"
                      className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  ) : undefined
                }
              />
            </div>

            {errorPacientes && (
              <Alert variant="destructive" title="No se pudieron cargar los pacientes">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{errorPacientes}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void cargarPacientes(debouncedQuery, 0, false)}
                  >
                    Reintentar
                  </Button>
                </div>
              </Alert>
            )}

            {loadingPacientes ? (
              <div className="space-y-3">
                <Skeleton className="h-20 w-full rounded-xl" />
                <Skeleton className="h-20 w-full rounded-xl" />
                <Skeleton className="h-20 w-full rounded-xl" />
              </div>
            ) : pacientes.length === 0 && !errorPacientes ? (
              <EmptyState
                icon={<PawPrint />}
                title={
                  debouncedQuery
                    ? 'Sin coincidencias para esa búsqueda'
                    : 'Aún no hay mascotas registradas'
                }
                description={
                  debouncedQuery
                    ? 'Prueba buscando con otro expediente, microchip, nombre de mascota, dueño o teléfono.'
                    : 'Las mascotas aparecen aquí al registrarlas desde Clientes o al agendar una consulta.'
                }
              />
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs text-muted-foreground tabular">
                  Mostrando {pacientes.length} de {totalPacientes}{' '}
                  {totalPacientes === 1 ? 'mascota' : 'mascotas'}
                </p>

                {pacientes.map((p) => {
                  const expedienteLabel = formatNumeroExpediente(p.numeroExpediente);
                  return (
                    <Link
                      key={p.id}
                      href={`/${tenantSlug}/admin/pacientes/${p.id}`}
                      className="block group focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 rounded-xl"
                    >
                      <Card
                        variant="interactive"
                        className="p-4 flex items-center justify-between gap-3 min-h-[76px]"
                      >
                        <PacienteAvatarAuth
                          pacienteId={p.id}
                          tieneFoto={Boolean(p.tieneFoto)}
                          nombre={p.nombre}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="min-w-0 text-base font-semibold text-foreground break-words">
                              {p.nombre}
                            </span>
                            {expedienteLabel && (
                              <Badge variant="neutral" className="tabular font-mono">
                                {expedienteLabel}
                              </Badge>
                            )}
                            {(p.especie || p.raza) && (
                              <Badge variant="neutral">
                                {[p.especie, p.raza].filter(Boolean).join(' · ')}
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs sm:text-[13px] text-muted-foreground break-words">
                            Dueño: {p.clienteNombre || 'Sin nombre'} ·{' '}
                            <span className="tabular">{p.clienteTelefono}</span>
                          </p>
                          <p className="text-xs text-muted-foreground tabular">
                            {p.ultimaVisita
                              ? `Última visita: ${formatFechaCorta(p.ultimaVisita)}`
                              : 'Sin visitas previas'}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 text-primary shrink-0">
                          <span className="text-xs font-semibold hidden sm:inline">Abrir ficha</span>
                          <ChevronRight
                            className="size-5 transition-transform group-hover:translate-x-0.5"
                            aria-hidden="true"
                          />
                        </div>
                      </Card>
                    </Link>
                  );
                })}

                {pacientes.length < totalPacientes && (
                  <div className="pt-2 flex justify-center">
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      className="w-full sm:w-auto"
                      loading={loadingMore}
                      onClick={handleMostrarMas}
                    >
                      {loadingMore ? 'Cargando...' : 'Mostrar más'}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </TabsContent>

          <TabsContent value="proximas" className="space-y-4 pt-1">
            {errorProximas && (
              <Alert variant="destructive" title="Error cargando próximas dosis">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{errorProximas}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void cargarProximas()}
                  >
                    Reintentar
                  </Button>
                </div>
              </Alert>
            )}

            {loadingProximas ? (
              <div className="space-y-3">
                <Skeleton className="h-28 w-full rounded-xl" />
                <Skeleton className="h-28 w-full rounded-xl" />
              </div>
            ) : proximas.length === 0 && !errorProximas ? (
              <EmptyState
                icon={<CalendarClock />}
                title="Sin dosis próximas en los siguientes 30 días"
                description="Cuando registres una vacuna o desparasitación con fecha de próxima dosis, aparecerá aquí para recordar al dueño."
              />
            ) : (
              <div className="space-y-3">
                {vencidasCount > 0 && (
                  <Alert variant="warning" title={`${vencidasCount} ${vencidasCount === 1 ? 'dosis vencida' : 'dosis vencidas'}`}>
                    Prioriza contactar a los dueños de las dosis marcadas en rojo.
                  </Alert>
                )}

                {proximas.map((item) => {
                  const tipoLabel =
                    item.tipo === 'vacuna'
                      ? 'Vacuna'
                      : item.tipo === 'desparasitacion'
                        ? 'Desparasitación'
                        : 'Control';
                  const tituloDosis = item.nombre ? `${tipoLabel}: ${item.nombre}` : tipoLabel;
                  const urlReserva =
                    typeof window !== 'undefined'
                      ? buildTenantPublicUrl(tenantSlug, '/reservar')
                      : `/${tenantSlug}/reservar`;
                  const mensaje = construirMensajeProximaDosis({
                    clienteNombre: item.clienteNombre,
                    nombreNegocio: nombreComercial,
                    pacienteNombre: item.pacienteNombre,
                    tipo: item.tipo,
                    nombreRegistro: item.nombre,
                    proximaDosis: item.proximaDosis,
                    vencida: item.vencida,
                    urlReserva,
                  });
                  const waUrl = construirUrlWhatsApp(item.clienteTelefono, mensaje);

                  return (
                    <Card
                      key={item.registroId}
                      className={cn(
                        'overflow-hidden',
                        item.vencida && 'border-destructive-border bg-destructive-soft/30',
                      )}
                    >
                      <CardContent className="p-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/${tenantSlug}/admin/pacientes/${item.pacienteId}`}
                                className="text-base font-semibold text-foreground hover:text-primary transition-colors underline-offset-2 hover:underline"
                              >
                                {item.pacienteNombre}
                              </Link>
                              {formatNumeroExpediente(item.pacienteNumeroExpediente) && (
                                <Badge variant="neutral" className="tabular font-mono">
                                  {formatNumeroExpediente(item.pacienteNumeroExpediente)}
                                </Badge>
                              )}
                              {item.especie && <Badge variant="neutral">{item.especie}</Badge>}
                              <Badge variant={item.vencida ? 'destructive' : 'warning'} dot>
                                {item.vencida ? 'Vencida' : 'Próxima'}
                              </Badge>
                            </div>
                            <p className="text-sm font-medium text-foreground">{tituloDosis}</p>
                            <p className="text-xs text-muted-foreground tabular">
                              {item.vencida ? 'Tocaba el ' : 'Toca el '}
                              <strong className="text-foreground">
                                {formatFechaCorta(item.proximaDosis)}
                              </strong>{' '}
                              · Aplicada el {formatFechaCorta(item.fecha)}
                            </p>
                          </div>

                          <Link
                            href={`/${tenantSlug}/admin/pacientes/${item.pacienteId}`}
                            className={buttonVariants({ variant: 'outline', size: 'sm' })}
                          >
                            Ver ficha
                          </Link>
                        </div>

                        <div className="pt-2 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs sm:text-[13px] text-foreground break-words">
                              Dueño: <strong>{item.clienteNombre || 'Sin nombre'}</strong> ·{' '}
                              <span className="tabular text-muted-foreground">
                                {item.clienteTelefono}
                              </span>
                            </p>
                            {item.avisoEnviadoAt && (
                              <p className="inline-flex items-center gap-1 text-xs font-medium text-success">
                                <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                                <span>
                                  Avisado el {formatFechaHoraCorta(item.avisoEnviadoAt)}
                                </span>
                              </p>
                            )}
                          </div>

                          {waUrl ? (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                void handleMarcarAviso(item);
                              }}
                              className={cn(
                                buttonVariants({
                                  size: 'lg',
                                  variant: item.avisoEnviadoAt ? 'outline' : 'default',
                                }),
                                'w-full sm:w-auto shrink-0',
                                marcandoAvisoId === item.registroId && 'pointer-events-none opacity-60',
                              )}
                            >
                              <MessageCircle aria-hidden="true" />
                              <span>
                                {item.avisoEnviadoAt ? 'Volver a avisar por WhatsApp' : 'Avisar por WhatsApp'}
                              </span>
                            </a>
                          ) : (
                            <Button
                              type="button"
                              size="lg"
                              variant="outline"
                              disabled
                              className="w-full sm:w-auto shrink-0"
                            >
                              <MessageCircle aria-hidden="true" />
                              <span>Teléfono no válido</span>
                            </Button>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

export default function AdminPacientesPage() {
  return (
    <ToastProvider>
      <PacientesPageContent />
    </ToastProvider>
  );
}
