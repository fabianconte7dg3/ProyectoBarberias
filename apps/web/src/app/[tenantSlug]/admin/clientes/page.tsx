'use client';

import React, { useState, useEffect } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams, useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import {
  Search, Plus, UserCheck, MessageSquare, Edit, Ban, RefreshCw, X,
} from 'lucide-react';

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

export default function AdminClientesPage() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.tenantSlug as string;

  const [clientesList, setClientesList] = useState<Cliente[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filtros
  const [searchTerm, setSearchTerm] = useState('');
  const [filtroMkt, setFiltroMkt] = useState<'todos' | 'ley81' | 'strikes' | 'bloqueados'>('todos');

  // Modal Crear Cliente (la edición y el resto del perfil viven en su propia
  // página — ver admin/clientes/[clienteId]/page.tsx, Fase 6-D)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formNombre, setFormNombre] = useState('');
  const [formTelefono, setFormTelefono] = useState('');
  const [formNotas, setFormNotas] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Fase 2.3: fechas de inasistencia por cliente (respalda el badge de strikes) —
  // ver Plan_Sistema_Agenda_AntiAbuso_Confirmacion.md §5
  const [inasistenciasPorCliente, setInasistenciasPorCliente] = useState<Record<string, { fecha: string }[]>>({});
  const [inasistenciasAbiertoParaCliente, setInasistenciasAbiertoParaCliente] = useState<string | null>(null);

  // 1. Guard de autenticación — usa hook centralizado para validar tenantSlug y evitar
  //    cierre de sesión por storage events o errores de red.
  const { currentUser, isChecking, isAuthorized } = useAdminAuth({ tenantSlug });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  // Cargar datos al montar una vez verificada la sesión del tenant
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
    setFormNombre('');
    setFormTelefono('+507');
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
    if (!formTelefono.trim()) {
      setFormError('El teléfono de WhatsApp es obligatorio.');
      return;
    }

    setSaving(true);
    setFormError('');

    try {
      await fetchApi('/clientes', {
        method: 'POST',
        body: JSON.stringify({
          nombreCompleto: formNombre.trim() || 'Cliente Registrado',
          telefonoWhatsapp: formTelefono.trim(),
          notasPreferencia: formNotas.trim() || undefined,
        }),
      });

      setIsModalOpen(false);
      loadClientes();
    } catch (err) {
      console.error('Error guardando cliente:', err);
      setFormError(mensajeDeError(err) || 'Error guardando datos del cliente.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBloqueo = async (c: Cliente) => {
    try {
      await fetchApi(`/clientes/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ bloqueado: !c.bloqueado }),
      });
      loadClientes();
    } catch (err) {
      alert(mensajeDeError(err) || 'Error al cambiar estado de bloqueo.');
    }
  };

  const handleToggleMarketingDirect = async (c: Cliente) => {
    try {
      await fetchApi(`/clientes/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ aceptaMarketing: !c.aceptaMarketing }),
      });
      loadClientes();
    } catch (err) {
      alert(mensajeDeError(err) || 'Error al actualizar preferencia Ley 81.');
    }
  };

  // Filtrado de Lista
  const filteredClientes = clientesList.filter((c) => {
    const search = searchTerm.toLowerCase();
    const matchesSearch = 
      (c.nombreCompleto || '').toLowerCase().includes(search) ||
      c.telefonoWhatsapp.includes(search) ||
      (c.emailFacturacion || '').toLowerCase().includes(search);

    if (!matchesSearch) return false;

    if (filtroMkt === 'ley81') return c.aceptaMarketing;
    if (filtroMkt === 'strikes') return c.ausenciasStrikes > 0;
    if (filtroMkt === 'bloqueados') return c.bloqueado;

    return true;
  });

  // Métricas Rápidas
  const totalClientes = clientesList.length;
  const optInMktCount = clientesList.filter((c) => c.aceptaMarketing).length;
  const clientesFielesCount = clientesList.filter((c) => Number(c.totalGastado || 0) >= 50).length;
  const clientesStrikesCount = clientesList.filter((c) => c.ausenciasStrikes > 0).length;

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
        title="Clientes"
        description="Directorio de clientes, historial de consumo (LTV), ausencias y consentimientos Ley 81"
      >
        <button
          onClick={handleOpenCreateModal}
          className="px-4 py-2 bg-primary text-primary-foreground font-bold rounded-xl text-xs flex items-center justify-center gap-2 hover:opacity-90 transition-opacity shadow-xs"
        >
          <Plus size={16} />
          <span>Registrar Nuevo Cliente</span>
        </button>
      </AdminPageHeader>

      {/* Main Content */}
      <main className="flex-1 min-w-0 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
        
        {/* El error de carga se seteaba pero no se mostraba en ninguna parte: si
            /clientes fallaba, el admin veía un directorio vacío sin explicación. */}
        {error && (
          <div className="p-3 bg-destructive/10 border border-destructive/30 rounded-xl text-destructive text-xs font-medium flex items-center justify-between gap-3">
            <span>{error}</span>
            <button
              onClick={() => void (async () => { await loadClientes(); })()}
              className="px-3 py-1.5 rounded-lg bg-destructive/10 hover:bg-destructive/20 font-bold shrink-0"
            >
              Reintentar
            </button>
          </div>
        )}

        {loading && clientesList.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-muted-foreground">
            <RefreshCw className="animate-spin text-primary" size={24} />
            <span className="font-semibold text-xs">Cargando directorio de clientes...</span>
          </div>
        ) : (
          <>
            {/* TARJETAS KPI TOP */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-card border border-border p-4 rounded-2xl shadow-xs space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">Total Clientes</span>
                <div className="text-2xl font-extrabold text-foreground font-mono">{totalClientes}</div>
                <span className="text-[10px] text-muted-foreground block">Registrados en sistema</span>
              </div>

              <div className="bg-card border border-border p-4 rounded-2xl shadow-xs space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">Clientes VIP (LTV &gt; $50)</span>
                <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 font-mono">{clientesFielesCount}</div>
                <span className="text-[10px] text-muted-foreground block">Alto valor de consumo</span>
              </div>

              <div className="bg-card border border-border p-4 rounded-2xl shadow-xs space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">Opt-In Ley 81</span>
                <div className="text-2xl font-extrabold text-secondary dark:text-secondary font-mono">{optInMktCount}</div>
                <span className="text-[10px] text-muted-foreground block">Autorizan mensajería</span>
              </div>

              <div className="bg-card border border-border p-4 rounded-2xl shadow-xs space-y-1">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">Con Ausencias</span>
                <div className="text-2xl font-extrabold text-rose-500 font-mono">{clientesStrikesCount}</div>
                <span className="text-[10px] text-muted-foreground block">Con strikes registrados</span>
              </div>
            </div>

            {/* BUSCADOR Y FILTROS */}
            <div className="bg-card border border-border p-4 rounded-2xl shadow-xs flex flex-col md:flex-row items-center justify-between gap-4">
              
              {/* Buscador */}
              <div className="relative w-full md:w-80">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar por nombre, WhatsApp o email..."
                  className="w-full pl-9 pr-4 py-2 bg-secondary/50 border border-border rounded-xl text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>

              {/* Filtros de Píldoras */}
              <div className="flex items-center gap-2 overflow-x-auto w-full md:w-auto text-xs font-bold">
                <button
                  onClick={() => setFiltroMkt('todos')}
                  className={`px-3 py-1.5 rounded-xl transition-all whitespace-nowrap ${
                    filtroMkt === 'todos' ? 'bg-primary text-primary-foreground' : 'bg-secondary/60 text-foreground hover:bg-secondary hover:text-secondary-foreground'
                  }`}
                >
                  Todos ({totalClientes})
                </button>
                <button
                  onClick={() => setFiltroMkt('ley81')}
                  className={`px-3 py-1.5 rounded-xl transition-all whitespace-nowrap ${
                    filtroMkt === 'ley81' ? 'bg-secondary text-secondary-foreground' : 'bg-secondary/60 text-foreground hover:bg-secondary hover:text-secondary-foreground'
                  }`}
                >
                  Opt-In Ley 81 ({optInMktCount})
                </button>
                <button
                  onClick={() => setFiltroMkt('strikes')}
                  className={`px-3 py-1.5 rounded-xl transition-all whitespace-nowrap ${
                    filtroMkt === 'strikes' ? 'bg-amber-500 text-white' : 'bg-secondary/60 text-foreground hover:bg-secondary hover:text-secondary-foreground'
                  }`}
                >
                  Con Ausencias ({clientesStrikesCount})
                </button>
                <button
                  onClick={() => setFiltroMkt('bloqueados')}
                  className={`px-3 py-1.5 rounded-xl transition-all whitespace-nowrap ${
                    filtroMkt === 'bloqueados' ? 'bg-rose-600 text-white' : 'bg-secondary/60 text-foreground hover:bg-secondary hover:text-secondary-foreground'
                  }`}
                >
                  Bloqueados
                </button>
              </div>

            </div>

            {/* TABLA EJECUTIVA DE CLIENTES */}
            <div className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-secondary/30 text-xs uppercase text-muted-foreground font-semibold">
                      <th className="py-3 px-4">Cliente</th>
                      <th className="py-3 px-4">WhatsApp & Contacto</th>
                      <th className="py-3 px-4 text-center">Asistencias</th>
                      <th className="py-3 px-4 text-right">Consumo (LTV)</th>
                      <th className="py-3 px-4 text-center">Strikes</th>
                      <th className="py-3 px-4 text-center">Ley 81 Opt-In</th>
                      <th className="py-3 px-4 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredClientes.map((c) => {
                      const initial = (c.nombreCompleto || 'C').charAt(0).toUpperCase();
                      const cleanPhone = c.telefonoWhatsapp.replace(/[^0-9]/g, '');

                      return (
                        <tr key={c.id} className="hover:bg-secondary/30 transition-colors">
                          
                          {/* Cliente Name & Avatar */}
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-full bg-primary/10 border border-primary/20 text-primary font-bold flex items-center justify-center text-sm shrink-0">
                                {initial}
                              </div>
                              <div>
                                <span className="font-bold text-foreground block">{c.nombreCompleto || 'Cliente Registrado'}</span>
                                {c.notasPreferencia && (
                                  <span className="text-[11px] text-muted-foreground italic truncate max-w-xs block">
                                    &ldquo;{c.notasPreferencia}&rdquo;
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* WhatsApp & Email */}
                          <td className="py-3.5 px-4">
                            <div className="space-y-0.5">
                              <a
                                href={`https://wa.me/${cleanPhone}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1.5"
                              >
                                <MessageSquare size={13} />
                                <span>{c.telefonoWhatsapp}</span>
                              </a>
                              {c.emailFacturacion && (
                                <span className="text-[11px] text-muted-foreground block font-mono">
                                  {c.emailFacturacion}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Asistencias */}
                          <td className="py-3.5 px-4 text-center font-mono font-bold text-foreground">
                            {c.totalAsistencias}
                          </td>

                          {/* Consumo (LTV) */}
                          <td className="py-3.5 px-4 text-right font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                            ${Number(c.totalGastado || 0).toFixed(2)}
                          </td>

                          {/* Strikes */}
                          <td className="py-3.5 px-4 text-center relative">
                            {c.ausenciasStrikes > 0 ? (
                              <button
                                type="button"
                                onClick={() => handleVerInasistencias(c.id)}
                                title="Ver fechas de inasistencia"
                                className={`px-2 py-0.5 rounded-full text-xs font-extrabold border cursor-pointer hover:opacity-80 ${
                                  c.ausenciasStrikes >= 3
                                    ? 'bg-rose-500/10 text-rose-500 border-rose-500/20'
                                    : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                                }`}
                              >
                                {c.ausenciasStrikes} {c.ausenciasStrikes === 1 ? 'strike' : 'strikes'}
                              </button>
                            ) : (
                              <span className="text-xs text-muted-foreground font-mono">0</span>
                            )}

                            {inasistenciasAbiertoParaCliente === c.id && (
                              <div className="absolute z-20 right-0 mt-1 w-56 bg-card border border-border rounded-xl shadow-xl p-3 text-left animate-in fade-in zoom-in-95">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">Fechas de inasistencia</p>
                                {!inasistenciasPorCliente[c.id] ? (
                                  <p className="text-xs text-muted-foreground">Cargando...</p>
                                ) : inasistenciasPorCliente[c.id].length === 0 ? (
                                  <p className="text-xs text-muted-foreground">Sin registros.</p>
                                ) : (
                                  <ul className="space-y-1">
                                    {inasistenciasPorCliente[c.id].map((i, idx) => (
                                      <li key={idx} className="text-xs font-mono text-foreground">
                                        {new Date(i.fecha).toLocaleDateString('es-PA', { day: '2-digit', month: 'short', year: 'numeric' })}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Toggle Ley 81 */}
                          <td className="py-3.5 px-4 text-center">
                            <button
                              onClick={() => handleToggleMarketingDirect(c)}
                              className={`px-2.5 py-1 rounded-xl text-xs font-extrabold border transition-colors ${
                                c.aceptaMarketing
                                  ? 'bg-secondary/10 text-secondary dark:text-secondary border-secondary/20 hover:bg-secondary/20'
                                  : 'bg-secondary text-secondary-foreground border-border hover:bg-secondary/80'
                              }`}
                              title="Haz clic para cambiar permiso Ley 81"
                            >
                              {c.aceptaMarketing ? 'AUTORIZADO' : 'NO OPT-IN'}
                            </button>
                          </td>

                          {/* Acciones */}
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => router.push(`/${tenantSlug}/admin/clientes/${c.id}`)}
                                className="p-1.5 rounded-lg bg-secondary hover:bg-secondary/80 border border-border text-secondary-foreground transition-colors"
                                title="Ver Perfil"
                              >
                                <Edit size={14} />
                              </button>
                              <button
                                onClick={() => handleToggleBloqueo(c)}
                                className={`p-1.5 rounded-lg border transition-colors ${
                                  c.bloqueado
                                    ? 'bg-rose-500 text-white border-rose-600 hover:opacity-90'
                                    : 'bg-secondary hover:bg-rose-500/10 text-secondary-foreground hover:text-rose-500 border-border'
                                }`}
                                title={c.bloqueado ? 'Desbloquear Cliente' : 'Bloquear Cliente'}
                              >
                                <Ban size={14} />
                              </button>
                            </div>
                          </td>

                        </tr>
                      );
                    })}

                    {filteredClientes.length === 0 && !loading && (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-xs text-muted-foreground space-y-1">
                          <p className="font-semibold text-sm text-foreground">No se encontraron clientes con este filtro.</p>
                          <p className="text-muted-foreground">Prueba modificando el término de búsqueda o seleccionando &ldquo;Todos&rdquo;.</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

      </main>

      {/* MODAL CREAR CLIENTE — la edición y el resto del perfil viven en su
          propia página (admin/clientes/[clienteId]/page.tsx, Fase 6-D) */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border w-full max-w-md rounded-2xl shadow-xl p-6 space-y-4 animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-bold flex items-center gap-2">
                <UserCheck size={18} className="text-primary" />
                <span>Registrar Nuevo Cliente</span>
              </h2>
              <button onClick={() => setIsModalOpen(false)} className="p-1 rounded-lg hover:bg-secondary hover:text-secondary-foreground text-muted-foreground">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveCliente} className="space-y-4">
              <div>
                <label className="text-xs font-bold uppercase text-muted-foreground block mb-1">Nombre Completo</label>
                <input
                  type="text"
                  value={formNombre}
                  onChange={(e) => setFormNombre(e.target.value)}
                  placeholder="Ej. Juan Pérez"
                  className="w-full px-3 py-2 bg-secondary/50 border border-border rounded-xl text-xs font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase text-muted-foreground block mb-1">WhatsApp / Teléfono *</label>
                <input
                  type="text"
                  required
                  value={formTelefono}
                  onChange={(e) => setFormTelefono(e.target.value)}
                  placeholder="+50766001122"
                  className="w-full px-3 py-2 bg-secondary/50 border border-border rounded-xl text-xs font-mono font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase text-muted-foreground block mb-1">Notas / Preferencias</label>
                <textarea
                  rows={3}
                  value={formNotas}
                  onChange={(e) => setFormNotas(e.target.value)}
                  placeholder="Ej. Preferencias de atención, horarios habituales, indicaciones..."
                  className="w-full p-3 bg-secondary/50 border border-border rounded-xl text-xs font-semibold"
                />
              </div>

              {formError && (
                <div className="p-3 bg-destructive/10 border border-destructive/30 rounded-xl text-destructive text-xs font-medium">
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 bg-secondary hover:bg-secondary/80 text-secondary-foreground text-xs font-bold rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-primary text-primary-foreground text-xs font-bold rounded-xl hover:opacity-90 transition-opacity"
                >
                  {saving ? 'Guardando...' : 'Guardar Cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
