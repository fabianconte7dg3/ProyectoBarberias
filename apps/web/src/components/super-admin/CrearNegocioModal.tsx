'use client';

import React, { useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { usePlanes, etiquetaPlan } from '@/hooks/usePlanes';
import { fetchApi } from '@/lib/api';
import { Store, User, Mail, Link as LinkIcon, Check, Copy } from 'lucide-react';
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
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';

interface CrearNegocioModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

type Industria =
  | 'barberia'
  | 'salon_belleza'
  | 'spa_masajes'
  | 'veterinaria'
  | 'clinica_medica'
  | 'taller_mecanico'
  | 'espacio_alquiler'
  | 'otro';

const TERMINOLOGIA_POR_INDUSTRIA: Record<
  Industria,
  { empleado: string; servicio: string; cliente: string; label: string }
> = {
  barberia: { empleado: 'Barbero', servicio: 'Servicio', cliente: 'Cliente', label: 'Barbería' },
  salon_belleza: { empleado: 'Estilista', servicio: 'Servicio', cliente: 'Cliente', label: 'Salón de Belleza' },
  spa_masajes: { empleado: 'Masajista', servicio: 'Tratamiento', cliente: 'Cliente', label: 'Spa / Masajes' },
  veterinaria: { empleado: 'Veterinario', servicio: 'Consulta', cliente: 'Dueño de mascota', label: 'Veterinaria' },
  clinica_medica: { empleado: 'Doctor', servicio: 'Consulta', cliente: 'Paciente', label: 'Clínica Médica' },
  taller_mecanico: { empleado: 'Mecánico', servicio: 'Servicio', cliente: 'Cliente', label: 'Taller Mecánico' },
  espacio_alquiler: { empleado: 'Recurso', servicio: 'Alquiler', cliente: 'Cliente', label: 'Alquiler de Espacios' },
  otro: { empleado: 'Empleado', servicio: 'Servicio', cliente: 'Cliente', label: 'Otro' },
};

export default function CrearNegocioModal({ isOpen, onClose, onSuccess }: CrearNegocioModalProps) {
  const [nombreComercial, setNombreComercial] = useState('');
  const [slug, setSlug] = useState('');
  const [adminNombre, setAdminNombre] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [planElegido, setPlanElegido] = useState<string>('');
  const { planes, loading: planesLoading, error: planesError } = usePlanes();

  // El plan por defecto es el más barato del catálogo (viene ordenado por precio), no uno
  // hardcodeado: así el formulario sigue funcionando si mañana cambian los planes en la base.
  // Se deriva en vez de setearlo en un useEffect, que provocaría un render de más y además
  // pisaría la elección del usuario si el catálogo se recargara.
  const planId = planElegido || planes[0]?.id || '';
  const [industria, setIndustria] = useState<Industria>('barberia');
  const [terminologiaEmpleado, setTerminologiaEmpleado] = useState(TERMINOLOGIA_POR_INDUSTRIA.barberia.empleado);
  const [terminologiaServicio, setTerminologiaServicio] = useState(TERMINOLOGIA_POR_INDUSTRIA.barberia.servicio);
  const [terminologiaCliente, setTerminologiaCliente] = useState(TERMINOLOGIA_POR_INDUSTRIA.barberia.cliente);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activationUrl, setActivationUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const handleIndustriaChange = (val: Industria) => {
    setIndustria(val);
    const defaults = TERMINOLOGIA_POR_INDUSTRIA[val];
    setTerminologiaEmpleado(defaults.empleado);
    setTerminologiaServicio(defaults.servicio);
    setTerminologiaCliente(defaults.cliente);
  };

  const handleNombreChange = (val: string) => {
    setNombreComercial(val);
    const generatedSlug = val
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    setSlug(generatedSlug);
  };

  const handleClose = () => {
    if (loading) return;
    if (activationUrl) {
      setNombreComercial('');
      setSlug('');
      setAdminNombre('');
      setAdminEmail('');
      setActivationUrl('');
      setCopied(false);
    }
    setError('');
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetchApi<{ activationUrl: string }>('/super-admin/tenants', {
        method: 'POST',
        body: JSON.stringify({
          nombreComercial,
          slug,
          adminNombre,
          adminEmail,
          planId,
          industria,
          terminologiaEmpleado,
          terminologiaServicio,
          terminologiaCliente,
        }),
      });

      setActivationUrl(res.activationUrl);
      onSuccess();
    } catch (err) {
      console.error('Error al crear negocio:', err);
      setError(mensajeDeError(err) || 'Error al crear el negocio.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(activationUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
      disablePointerDismissal={loading}
    >
      <DialogContent size="md" showCloseButton={!loading}>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl border border-primary-border bg-primary-soft text-primary flex items-center justify-center shrink-0">
              <Store className="size-5" aria-hidden="true" />
            </div>
            <div>
              <DialogTitle>Onboarding asistido de negocio</DialogTitle>
              <DialogDescription>
                Crear tenant y generar enlace seguro de activación.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {activationUrl ? (
          <>
            <DialogBody className="space-y-4">
              <Alert variant="success" title="Negocio creado exitosamente">
                Envía este enlace de activación al dueño del negocio para que configure su contraseña privada.
              </Alert>

              <Field
                label="Enlace seguro de activación"
                hint="Válido por 72 horas."
              >
                <div className="flex flex-col sm:flex-row gap-2">
                  <Input
                    type="text"
                    readOnly
                    value={activationUrl}
                    className="font-mono text-xs text-primary"
                  />
                  <Button
                    type="button"
                    onClick={handleCopy}
                    className="shrink-0"
                  >
                    {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                    <span>{copied ? 'Copiado' : 'Copiar'}</span>
                  </Button>
                </div>
              </Field>
            </DialogBody>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleClose} className="w-full sm:w-auto">
                Cerrar y volver a la consola
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
            <DialogBody className="space-y-4">
              {error && (
                <Alert variant="destructive" title="No se pudo crear el negocio">
                  {error}
                </Alert>
              )}

              <Field label="Nombre comercial del negocio" required>
                <Input
                  type="text"
                  required
                  leadingIcon={<Store />}
                  value={nombreComercial}
                  onChange={(e) => handleNombreChange(e.target.value)}
                  placeholder="Ej: Barbería El Rey"
                />
              </Field>

              <Field label="Slug único de URL" required>
                <Input
                  type="text"
                  required
                  leadingIcon={<LinkIcon />}
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="barberia-el-rey"
                  className="font-mono text-primary"
                />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Nombre del dueño" required>
                  <Input
                    type="text"
                    required
                    leadingIcon={<User />}
                    value={adminNombre}
                    onChange={(e) => setAdminNombre(e.target.value)}
                    placeholder="Carlos Pérez"
                  />
                </Field>

                <Field label="Correo del dueño" required>
                  <Input
                    type="email"
                    required
                    leadingIcon={<Mail />}
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="carlos@gmail.com"
                  />
                </Field>
              </div>

              <Field label="Industria del negocio">
                <Select
                  value={industria}
                  onChange={(e) => handleIndustriaChange(e.target.value as Industria)}
                >
                  {Object.entries(TERMINOLOGIA_POR_INDUSTRIA).map(([value, { label }]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Término: Empleado" required>
                  <Input
                    type="text"
                    required
                    value={terminologiaEmpleado}
                    onChange={(e) => setTerminologiaEmpleado(e.target.value)}
                  />
                </Field>
                <Field label="Término: Servicio" required>
                  <Input
                    type="text"
                    required
                    value={terminologiaServicio}
                    onChange={(e) => setTerminologiaServicio(e.target.value)}
                  />
                </Field>
                <Field label="Término: Cliente" required>
                  <Input
                    type="text"
                    required
                    value={terminologiaCliente}
                    onChange={(e) => setTerminologiaCliente(e.target.value)}
                  />
                </Field>
              </div>

              <Field label="Plan inicial" error={planesError ? `No se pudieron cargar los planes: ${planesError}` : undefined}>
                <Select
                  value={planId}
                  disabled={planesLoading}
                  onChange={(e) => setPlanElegido(e.target.value)}
                >
                  {/* Nombres y precios vienen de la tabla `planes` vía GET /super-admin/planes:
                      agregar o repreciar un plan no requiere tocar este componente. */}
                  {planesLoading && <option value="">Cargando planes...</option>}
                  {planes.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {etiquetaPlan(plan)}
                    </option>
                  ))}
                </Select>
              </Field>
            </DialogBody>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={handleClose}
                disabled={loading}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                loading={loading}
                disabled={loading || !nombreComercial || !slug || !adminEmail}
              >
                {loading ? 'Creando negocio...' : 'Generar enlace de activación'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
