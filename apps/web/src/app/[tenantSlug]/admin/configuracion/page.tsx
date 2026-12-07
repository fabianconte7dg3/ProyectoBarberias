'use client';

import React, { useEffect, useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams, useRouter } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import {
  Users, ShieldAlert, Plus, Edit2,
  CheckCircle2, AlertTriangle, RefreshCw, Save, ShoppingBag, X, Clock, History, Calendar,
  Building2, Settings2, Image as ImageIcon
} from 'lucide-react';
import { HorariosModal } from '@/components/admin/HorariosModal';
import { useTenant } from '@/lib/tenant-context';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';

interface UsuarioStaff {
  id: string;
  nombreCompleto: string;
  email?: string;
  rol: 'admin' | 'empleado' | 'recepcion';
  porcentajeComision?: string;
  porcentajeComisionProducto?: string;
  activo: boolean;
}

interface AuditLog {
  id: string;
  accion: string;
  tablaAfectada: string;
  usuario?: {
    nombreCompleto: string;
    rol: string;
  };
  // jsonb del backend: forma libre. Solo se renderiza con JSON.stringify.
  payloadAntes?: unknown;
  payloadDespues?: unknown;
  ipOrigen?: string;
  createdAt: string;
}

interface BloqueoHistorial {
  id: string;
  tipo: string;
  inicio: string;
  fin: string;
  notas?: string;
  empleado?: {
    nombreCompleto: string;
    rol: string;
  };
}

interface IdentidadNegocio {
  nombreComercial: string;
  ruc: string | null;
  telefonoNegocio: string | null;
  colorPrimario: string | null;
  logoUrl: string | null;
}

type ConfigTab = 'operacion' | 'identidad';

export default function AdminConfiguracionPage() {
  const params = useParams();
  const router = useRouter();
  const tenantSlug = params.tenantSlug as string;
  const { terminologiaEmpleado, terminologiaServicio } = useTenant();

  const [staff, setStaff] = useState<UsuarioStaff[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [historialBloqueos, setHistorialBloqueos] = useState<BloqueoHistorial[]>([]);
  const [killSwitchActivo, setKillSwitchActivo] = useState(false);

  const [activeTab, setActiveTab] = useState<ConfigTab>('operacion');
  const [identidadForm, setIdentidadForm] = useState({ nombreComercial: '', ruc: '', telefonoNegocio: '', colorPrimario: '#b0004a', logoUrl: '' });
  const [savingIdentidad, setSavingIdentidad] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Formulario comisiones (Servicios & Productos)
  const [editingComisionUserId, setEditingComisionUserId] = useState<string | null>(null);
  const [comisionInput, setComisionInput] = useState<string>('');
  const [comisionProductoInput, setComisionProductoInput] = useState<string>('0');
  const [horariosModalEmpleado, setHorariosModalEmpleado] = useState<{ id: string; nombre: string } | null>(null);

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({ tenantSlug, requiredRole: 'admin' });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  // Cargar datos al montar una vez verificada la sesión del tenant
  useEffect(() => {
    if (!canRender) return;
    loadData();
  }, [canRender]);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [resStaff, resAudit, resBloqueos, resIdentidad] = await Promise.all([
        fetchApi<UsuarioStaff[]>('/usuarios'),
        fetchApi<AuditLog[]>('/audit?limit=25'),
        fetchApi<BloqueoHistorial[]>('/horarios/bloqueos-historial'),
        fetchApi<IdentidadNegocio>('/usuarios/configuracion/identidad'),
      ]);
      setStaff(resStaff || []);
      setAuditLogs(resAudit || []);
      setHistorialBloqueos(resBloqueos || []);
      setIdentidadForm({
        nombreComercial: resIdentidad.nombreComercial || '',
        ruc: resIdentidad.ruc || '',
        telefonoNegocio: resIdentidad.telefonoNegocio || '',
        colorPrimario: resIdentidad.colorPrimario || '#b0004a',
        logoUrl: resIdentidad.logoUrl || '',
      });
    } catch (err) {
      console.error('Error cargando configuración:', err);
      setError(mensajeDeError(err) || 'Error al conectar con la configuración.');
    } finally {
      setLoading(false);
    }
  }

  // 0. Actualizar Identidad del Negocio (nombre comercial, RUC, teléfono, color, logo)
  const handleSaveIdentidad = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingIdentidad(true);
    setError('');
    setSuccessMsg('');

    try {
      await fetchApi<IdentidadNegocio>('/usuarios/configuracion/identidad', {
        method: 'PATCH',
        body: JSON.stringify({
          nombreComercial: identidadForm.nombreComercial.trim(),
          ruc: identidadForm.ruc.trim() || undefined,
          telefonoNegocio: identidadForm.telefonoNegocio.trim() || undefined,
          colorPrimario: identidadForm.colorPrimario,
          logoUrl: identidadForm.logoUrl.trim() || undefined,
        }),
      });
      setSuccessMsg('Identidad del negocio actualizada. Los cambios se reflejarán en el portal público al recargar.');
    } catch (err) {
      setError(mensajeDeError(err) || 'Error al actualizar la identidad del negocio.');
    } finally {
      setSavingIdentidad(false);
    }
  };

  // 3. Actualizar comisiones (Servicios & Productos) de un empleado
  const handleSaveComision = async (usuarioId: string) => {
    const valServicio = parseFloat(comisionInput);
    const valProducto = parseFloat(comisionProductoInput || '0');

    if (isNaN(valServicio) || valServicio < 0 || valServicio > 100) {
      setError('El porcentaje de comisión de servicios debe estar entre 0% y 100%.');
      return;
    }

    if (isNaN(valProducto) || valProducto < 0 || valProducto > 100) {
      setError('El porcentaje de comisión de productos debe estar entre 0% y 100%.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      await fetchApi(`/usuarios/${usuarioId}/comision`, {
        method: 'PATCH',
        body: JSON.stringify({
          porcentajeComision: valServicio,
          porcentajeComisionProducto: valProducto,
        }),
      });

      setSuccessMsg('Porcentajes de comisión (servicios y productos) actualizados exitosamente.');
      setEditingComisionUserId(null);
      loadData();
    } catch (err) {
      setError(mensajeDeError(err) || 'Error al actualizar comisión.');
    } finally {
      setSaving(false);
    }
  };

  // 4. Toggle Kill-Switch Operativo
  const handleToggleKillSwitch = async (nuevoEstado: boolean) => {
    const accion = nuevoEstado ? 'ACTIVAR la pausa de emergencia' : 'DESACTIVAR la pausa y reanudar';
    if (!confirm(`¿Confirmas que deseas ${accion} en este local?`)) return;

    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      const res = await fetchApi<{ killSwitchActivo: boolean; message: string }>('/usuarios/configuracion/kill-switch', {
        method: 'POST',
        body: JSON.stringify({ activo: nuevoEstado }),
      });

      setKillSwitchActivo(res.killSwitchActivo);
      setSuccessMsg(res.message);
      loadData();
    } catch (err) {
      setError(mensajeDeError(err) || 'Error al cambiar Kill Switch.');
    } finally {
      setSaving(false);
    }
  };

  if (!canRender || loading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
        <div className="flex items-center gap-3 text-muted-foreground">
          <RefreshCw className="animate-spin" size={24} />
          <span className="font-semibold text-sm">Cargando configuración del local...</span>
        </div>
      </div>
    );
  }

  const now = new Date();

  return (
    <div className="min-h-screen min-w-0 bg-background text-foreground flex flex-col font-sans">

      <AdminPageHeader
        title="Configuración"
        description="Identidad de marca y operación del negocio"
      >
        <button
          onClick={loadData}
          className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold bg-secondary hover:bg-secondary/80 text-secondary-foreground rounded-lg transition-colors border border-border"
        >
          <RefreshCw size={14} />
          <span>Actualizar</span>
        </button>
      </AdminPageHeader>

      {/* Tabs: Identidad del Negocio vs. Operación */}
      <div className="border-b border-border bg-card/50 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto flex items-center gap-2 overflow-x-auto text-xs font-bold py-2">
          <button
            onClick={() => setActiveTab('identidad')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl transition-all whitespace-nowrap ${
              activeTab === 'identidad'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'bg-secondary/40 text-muted-foreground hover:bg-secondary hover:text-secondary-foreground'
            }`}
          >
            <Building2 size={16} />
            <span>Identidad del Negocio</span>
          </button>

          <button
            onClick={() => setActiveTab('operacion')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl transition-all whitespace-nowrap ${
              activeTab === 'operacion'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'bg-secondary/40 text-muted-foreground hover:bg-secondary hover:text-secondary-foreground'
            }`}
          >
            <Settings2 size={16} />
            <span>Operación</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 min-w-0 max-w-5xl w-full mx-auto p-6 space-y-6">

        {error && (
          <div className="p-4 bg-destructive/10 border border-destructive/30 rounded-2xl text-destructive text-sm font-medium flex items-center gap-3">
            <AlertTriangle size={20} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-emerald-600 dark:text-emerald-400 text-sm font-medium flex items-center gap-3">
            <CheckCircle2 size={20} className="shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* TAB: IDENTIDAD DEL NEGOCIO */}
        {activeTab === 'identidad' && (
          <form onSubmit={handleSaveIdentidad} className="bg-card border border-border rounded-2xl p-6 shadow-xs space-y-5 animate-in fade-in duration-200">
            <div className="flex items-center gap-2 border-b border-border pb-3">
              <Building2 size={20} className="text-primary" />
              <div>
                <h2 className="text-base font-bold">Identidad del Negocio</h2>
                <p className="text-xs text-muted-foreground">
                  Nombre comercial, datos fiscales y marca visual que ven tus clientes en el portal de reserva.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <span className="text-xs font-bold uppercase text-muted-foreground">Nombre Comercial</span>
                <input
                  type="text"
                  required
                  value={identidadForm.nombreComercial}
                  onChange={(e) => setIdentidadForm({ ...identidadForm, nombreComercial: e.target.value })}
                  className="w-full px-3 py-2 bg-secondary/30 border border-border rounded-xl text-sm font-semibold"
                />
              </label>

              <label className="space-y-1.5">
                <span className="text-xs font-bold uppercase text-muted-foreground">RUC</span>
                <input
                  type="text"
                  value={identidadForm.ruc}
                  onChange={(e) => setIdentidadForm({ ...identidadForm, ruc: e.target.value })}
                  placeholder="Sin especificar"
                  className="w-full px-3 py-2 bg-secondary/30 border border-border rounded-xl text-sm font-mono"
                />
              </label>

              <label className="space-y-1.5">
                <span className="text-xs font-bold uppercase text-muted-foreground">Teléfono del Negocio</span>
                <input
                  type="text"
                  value={identidadForm.telefonoNegocio}
                  onChange={(e) => setIdentidadForm({ ...identidadForm, telefonoNegocio: e.target.value })}
                  placeholder="Sin especificar"
                  className="w-full px-3 py-2 bg-secondary/30 border border-border rounded-xl text-sm font-mono"
                />
              </label>

              <label className="space-y-1.5">
                <span className="text-xs font-bold uppercase text-muted-foreground">Color Primario de Marca</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={identidadForm.colorPrimario}
                    onChange={(e) => setIdentidadForm({ ...identidadForm, colorPrimario: e.target.value })}
                    className="w-10 h-10 rounded-lg border border-border cursor-pointer bg-transparent"
                  />
                  <input
                    type="text"
                    value={identidadForm.colorPrimario}
                    onChange={(e) => setIdentidadForm({ ...identidadForm, colorPrimario: e.target.value })}
                    pattern="^#[0-9A-Fa-f]{6}$"
                    className="flex-1 px-3 py-2 bg-secondary/30 border border-border rounded-xl text-sm font-mono uppercase"
                  />
                </div>
                <span className="text-[11px] text-muted-foreground block">
                  Controla el color principal de todo el portal de reserva y del panel de administración.
                </span>
              </label>

              <label className="space-y-1.5 sm:col-span-2">
                <span className="text-xs font-bold uppercase text-muted-foreground">URL del Logo</span>
                <div className="flex items-center gap-3">
                  {identidadForm.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={identidadForm.logoUrl}
                      alt="Logo del negocio"
                      className="w-12 h-12 rounded-xl object-cover border border-border shrink-0"
                      onError={(e) => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }}
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl border border-dashed border-border flex items-center justify-center text-muted-foreground shrink-0">
                      <ImageIcon size={18} />
                    </div>
                  )}
                  <input
                    type="url"
                    value={identidadForm.logoUrl}
                    onChange={(e) => setIdentidadForm({ ...identidadForm, logoUrl: e.target.value })}
                    placeholder="https://..."
                    className="flex-1 px-3 py-2 bg-secondary/30 border border-border rounded-xl text-sm"
                  />
                </div>
                <span className="text-[11px] text-muted-foreground block">
                  Se muestra en el encabezado del portal público de reserva en lugar de la inicial del nombre.
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={savingIdentidad}
              className="flex items-center gap-2 px-4 py-2.5 bg-primary text-primary-foreground text-xs font-bold rounded-xl transition-colors shadow-xs hover:opacity-90 disabled:opacity-60"
            >
              <Save size={14} />
              <span>{savingIdentidad ? 'Guardando...' : 'Guardar Identidad del Negocio'}</span>
            </button>
          </form>
        )}

        {activeTab === 'operacion' && (
        <>
        {/* 1. SECCIÓN: Kill-Switch de Emergencia */}
        <div className="bg-card border border-rose-500/30 rounded-2xl p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert size={20} className="text-rose-500" />
              <div>
                <h2 className="text-base font-bold">Pausa Operativa / Kill-Switch de Emergencia</h2>
                <p className="text-xs text-muted-foreground">
                  Detiene inmediatamente la agenda pública y mutaciones. El Admin <strong>mantiene 100% el acceso</strong> para reactivar.
                </p>
              </div>
            </div>

            <button
              onClick={() => handleToggleKillSwitch(!killSwitchActivo)}
              disabled={saving}
              className={`px-4 py-2 text-xs font-bold rounded-xl transition-all shadow-xs ${
                killSwitchActivo
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-rose-600 hover:bg-rose-700 text-white'
              }`}
            >
              {killSwitchActivo ? 'REANUDAR OPERACIÓN' : 'ACTIVAR PAUSA DE EMERGENCIA'}
            </button>
          </div>
        </div>

        {/* 2. SECCIÓN: Catálogo de Servicios y Combos (página propia — ver /admin/servicios) */}
        <div className="bg-card border border-border rounded-2xl p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <ShoppingBag size={20} className="text-primary" />
              <div>
                <h2 className="text-base font-bold">Catálogo de {terminologiaServicio}s & Combos</h2>
                <p className="text-xs text-muted-foreground">
                  Gestiona los {terminologiaServicio.toLowerCase()}s de tu oferta profesional y los combos que los agrupan.
                </p>
              </div>
            </div>

            <button
              onClick={() => router.push(`/${tenantSlug}/admin/servicios`)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-primary text-primary-foreground text-xs font-bold rounded-xl transition-colors shadow-xs hover:opacity-90"
            >
              <Plus size={16} />
              <span>Gestionar {terminologiaServicio}s</span>
            </button>
          </div>
        </div>

        {/* 3. SECCIÓN: Productos & Inventario Retail */}
        <div className="bg-card border border-border rounded-2xl p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <ShoppingBag size={20} className="text-emerald-500" />
              <div>
                <h2 className="text-base font-bold">Catálogo de Productos & Inventario Retail</h2>
                <p className="text-xs text-muted-foreground">
                  Gestiona los productos adicionales que vendes en mostrador y su inventario.
                </p>
              </div>
            </div>

            <button
              onClick={() => router.push(`/${tenantSlug}/admin/productos`)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-colors shadow-xs"
            >
              <Plus size={16} />
              <span>Gestionar Productos</span>
            </button>
          </div>
        </div>

        {/* 4. SECCIÓN: Equipo & Porcentaje de Comisiones */}
        <div className="bg-card border border-border rounded-2xl p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Users size={20} className="text-indigo-500" />
              <div>
                <h2 className="text-base font-bold">Equipo de Staff & Configuración de Comisiones</h2>
                <p className="text-xs text-muted-foreground">
                  Configura comisiones independientes por {terminologiaServicio.toLowerCase()} y venta de productos por {terminologiaEmpleado.toLowerCase()}.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {staff.map((u) => (
              <div key={u.id} className="p-4 bg-secondary/20 border border-border rounded-xl flex flex-wrap sm:flex-nowrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div>
                    <div className="font-semibold text-sm flex items-center gap-2">
                      <span>{u.nombreCompleto}</span>
                      <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-secondary text-secondary-foreground border border-border">
                        {u.rol}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {u.email || 'Acceso por PIN'}
                    </div>
                  </div>
                </div>

                {u.rol === 'empleado' && (
                  <div className="flex items-center gap-3">
                    {editingComisionUserId === u.id ? (
                      <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2 bg-secondary/40 p-2.5 rounded-xl border border-border">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] uppercase font-bold text-muted-foreground">{terminologiaServicio}s:</span>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={comisionInput}
                            onChange={(e) => setComisionInput(e.target.value)}
                            className="w-16 px-2 py-1 bg-background border border-border rounded-lg text-xs font-mono font-bold"
                          />
                          <span className="text-xs font-bold">%</span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] uppercase font-bold text-muted-foreground">Productos:</span>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={comisionProductoInput}
                            onChange={(e) => setComisionProductoInput(e.target.value)}
                            className="w-16 px-2 py-1 bg-background border border-border rounded-lg text-xs font-mono font-bold"
                          />
                          <span className="text-xs font-bold">%</span>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => handleSaveComision(u.id)}
                            disabled={saving}
                            className="p-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors"
                            title="Guardar comisiones"
                          >
                            <Save size={14} />
                          </button>
                          <button
                            onClick={() => setEditingComisionUserId(null)}
                            className="p-1.5 text-muted-foreground hover:bg-secondary hover:text-secondary-foreground rounded-lg transition-colors"
                            title="Cancelar"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center flex-wrap gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-mono font-extrabold px-3 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                            {u.porcentajeComision || '0'}% {terminologiaServicio}s
                          </span>
                          {Number(u.porcentajeComisionProducto || 0) > 0 ? (
                            <span className="text-xs font-mono font-extrabold px-2.5 py-1 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                              {u.porcentajeComisionProducto}% Productos
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground italic px-1">
                              (0% Productos)
                            </span>
                          )}
                        </div>
                        <button
                          onClick={() => {
                            setEditingComisionUserId(u.id);
                            setComisionInput(u.porcentajeComision || '0');
                            setComisionProductoInput(u.porcentajeComisionProducto || '0');
                          }}
                          className="p-1.5 text-muted-foreground hover:text-secondary-foreground rounded-lg hover:bg-secondary transition-colors"
                          title="Editar comisiones"
                        >
                          <Edit2 size={14} />
                        </button>

                        <button
                          onClick={() => setHorariosModalEmpleado({ id: u.id, nombre: u.nombreCompleto })}
                          className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold bg-secondary hover:bg-secondary/80 border border-border text-secondary-foreground rounded-lg transition-colors"
                          title="Configurar Horarios y Vacaciones"
                        >
                          <Clock size={14} className="text-primary" />
                          <span>Horarios</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* 5. SECCIÓN: Historial de Ausencias, Vacaciones y Licencias del Staff */}
        <div className="bg-card border border-border rounded-2xl p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Calendar size={20} className="text-secondary" />
              <div>
                <h2 className="text-base font-bold">Historial de Ausencias, Vacaciones & Licencias del Staff</h2>
                <p className="text-xs text-muted-foreground">
                  Registro histórico de todos los permisos, días libres y vacaciones otorgados al personal.
                </p>
              </div>
            </div>

            <button
              onClick={loadData}
              className="p-2 text-muted-foreground hover:text-secondary-foreground hover:bg-secondary rounded-lg transition-colors"
              title="Refrescar historial"
            >
              <RefreshCw size={14} />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border uppercase text-muted-foreground font-semibold">
                  <th className="py-2.5 px-3">{terminologiaEmpleado}</th>
                  <th className="py-2.5 px-3">Tipo Permiso</th>
                  <th className="py-2.5 px-3">Período Otorgado</th>
                  <th className="py-2.5 px-3 text-center">Estado</th>
                  <th className="py-2.5 px-3 text-right">Motivo / Notas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {historialBloqueos.map((b) => {
                  const ini = new Date(b.inicio);
                  const fin = new Date(b.fin);

                  let estadoBadge = <span className="px-2 py-0.5 rounded uppercase font-bold text-[10px] bg-secondary text-secondary-foreground border border-border">PASADO</span>;
                  if (now >= ini && now <= fin) {
                    estadoBadge = <span className="px-2 py-0.5 rounded uppercase font-bold text-[10px] bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">EN CURSO</span>;
                  } else if (ini > now) {
                    estadoBadge = <span className="px-2 py-0.5 rounded uppercase font-bold text-[10px] bg-secondary/10 text-secondary dark:text-secondary border border-secondary/20">PROGRAMADO</span>;
                  }

                  return (
                    <tr key={b.id} className="hover:bg-secondary/40 transition-colors">
                      <td className="py-3 px-3 font-bold text-foreground">
                        {b.empleado?.nombreCompleto || `${terminologiaEmpleado} Staff`}
                      </td>
                      <td className="py-3 px-3 uppercase font-mono font-bold text-[11px] text-primary">
                        {b.tipo}
                      </td>
                      <td className="py-3 px-3 font-mono text-muted-foreground whitespace-nowrap">
                        {ini.toLocaleDateString()} {ini.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} — {fin.toLocaleDateString()} {fin.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="py-3 px-3 text-center">
                        {estadoBadge}
                      </td>
                      <td className="py-3 px-3 text-right italic text-muted-foreground">
                        {b.notas || 'Sin especificación'}
                      </td>
                    </tr>
                  );
                })}

                {historialBloqueos.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-xs text-muted-foreground italic">
                      No hay registros históricos de vacaciones o permisos en el sistema.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* 6. SECCIÓN: Historial de Auditoría & Trazabilidad Inmutable */}
        <div className="bg-card border border-border rounded-2xl p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <History size={20} className="text-amber-500" />
              <div>
                <h2 className="text-base font-bold">Historial de Auditoría & Trazabilidad Inmutable</h2>
                <p className="text-xs text-muted-foreground">
                  Registro cronológico auditable de cambios en comisiones, cierres de caja, pausas de emergencia e IP de origen.
                </p>
              </div>
            </div>

            <button
              onClick={loadData}
              className="p-2 text-muted-foreground hover:text-secondary-foreground hover:bg-secondary rounded-lg transition-colors"
              title="Refrescar auditoría"
            >
              <RefreshCw size={14} />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border uppercase text-muted-foreground font-semibold">
                  <th className="py-2.5 px-3">Fecha / Hora</th>
                  <th className="py-2.5 px-3">Acción</th>
                  <th className="py-2.5 px-3">Usuario / Admin</th>
                  <th className="py-2.5 px-3">Tabla Afectada</th>
                  <th className="py-2.5 px-3">IP Origen</th>
                  <th className="py-2.5 px-3 text-right">Detalle Cambio</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-secondary/40 transition-colors">
                    <td className="py-2.5 px-3 text-muted-foreground whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded uppercase font-bold text-[10px] bg-primary/10 text-primary border border-primary/20">
                        {log.accion}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-foreground">
                      {log.usuario?.nombreCompleto || 'Sistema / Admin'}
                    </td>
                    <td className="py-2.5 px-3 text-muted-foreground">
                      {log.tablaAfectada}
                    </td>
                    <td className="py-2.5 px-3 text-muted-foreground">
                      {log.ipOrigen}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[11px]">
                      {log.payloadDespues ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                          {JSON.stringify(log.payloadDespues)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground italic">Sin payload</span>
                      )}
                    </td>
                  </tr>
                ))}
                {auditLogs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-xs text-muted-foreground italic">
                      No hay registros de auditoría almacenados para este local.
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

      {/* Modal Configuración Horario Empleado */}
      {horariosModalEmpleado && (
        <HorariosModal
          isOpen={!!horariosModalEmpleado}
          empleadoId={horariosModalEmpleado.id}
          empleadoNombre={horariosModalEmpleado.nombre}
          onClose={() => setHorariosModalEmpleado(null)}
        />
      )}
    </div>
  );
}
