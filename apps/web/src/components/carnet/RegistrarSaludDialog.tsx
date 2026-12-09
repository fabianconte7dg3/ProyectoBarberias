'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';
import {
  combinarSugerenciasNombre,
  DESPARASITACIONES_COMUNES,
  esFechaCalendarioValida,
  formatFechaCorta,
  formatNumeroLimpio,
  hoyPanamaYYYYMMDD,
  lbAKg,
  normalizarNombreSalud,
  sumarAtajoProximaDosis,
  sumarDiasFecha,
  VACUNAS_COMUNES,
  type AtajoProximaDosis,
  type RegistroSaludItem,
  type TipoRegistroSalud,
} from '@/lib/carnet-salud';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

interface RegistrarSaludDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pacienteId: string;
  pacienteNombre: string;
  tipo: TipoRegistroSalud;
  initialNombre?: string;
  registrosExistentes: RegistroSaludItem[];
  onCreated: (registro: RegistroSaludItem) => void;
}

const TITULO_POR_TIPO: Record<TipoRegistroSalud, string> = {
  vacuna: 'Registrar vacuna',
  desparasitacion: 'Registrar desparasitación',
  control: 'Registrar peso y temperatura',
};

const DESCRIPCION_POR_TIPO: Record<TipoRegistroSalud, string> = {
  vacuna: 'Anota la vacuna aplicada, su lote y cuándo le toca el refuerzo.',
  desparasitacion: 'Anota el antiparasitario aplicado y la próxima dosis.',
  control: 'Registra peso en libras o temperatura corporal durante la consulta.',
};

const ATAJOS_PROXIMA: Array<{ key: AtajoProximaDosis; label: string }> = [
  { key: '3w', label: '+3 semanas' },
  { key: '1m', label: '+1 mes' },
  { key: '3m', label: '+3 meses' },
  { key: '1y', label: '+1 año' },
];

function RegistrarSaludForm({
  pacienteId,
  pacienteNombre,
  tipo,
  initialNombre,
  registrosExistentes,
  saving,
  setSaving,
  onCancel,
  onCreated,
}: {
  pacienteId: string;
  pacienteNombre: string;
  tipo: TipoRegistroSalud;
  initialNombre?: string;
  registrosExistentes: RegistroSaludItem[];
  saving: boolean;
  setSaving: (v: boolean) => void;
  onCancel: () => void;
  onCreated: (registro: RegistroSaludItem) => void;
}) {
  const hoy = hoyPanamaYYYYMMDD();

  const [fecha, setFecha] = useState(hoy);
  const [nombre, setNombre] = useState(initialNombre ?? '');
  const [lote, setLote] = useState('');
  const [fechaCaducidad, setFechaCaducidad] = useState('');
  const [pesoLb, setPesoLb] = useState('');
  const [temperaturaC, setTemperaturaC] = useState('');
  const [proximaDosis, setProximaDosis] = useState('');
  const [notas, setNotas] = useState('');
  const [externo, setExterno] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmandoDuplicado, setConfirmandoDuplicado] = useState(false);
  const feedbackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (error || confirmandoDuplicado) {
      feedbackRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }
  }, [error, confirmandoDuplicado]);

  const minProximaDosis = useMemo(
    () => (esFechaCalendarioValida(fecha) ? sumarDiasFecha(fecha, 1) : undefined),
    [fecha],
  );

  const sugerenciasNombre = useMemo(() => {
    if (tipo === 'control') return [];
    const usados = registrosExistentes
      .filter((r) => !r.anuladoAt && r.tipo === tipo && r.nombre)
      .map((r) => r.nombre);
    const comunes = tipo === 'vacuna' ? VACUNAS_COMUNES : DESPARASITACIONES_COMUNES;
    return combinarSugerenciasNombre(usados, comunes);
  }, [registrosExistentes, tipo]);

  const pesoLbNumero = useMemo(() => {
    const num = Number(pesoLb);
    return pesoLb.trim() !== '' && Number.isFinite(num) && num > 0 ? num : null;
  }, [pesoLb]);

  const handleAtajo = (atajo: AtajoProximaDosis) => {
    setProximaDosis(sumarAtajoProximaDosis(fecha, atajo));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const hoyActual = hoyPanamaYYYYMMDD();
    if (!esFechaCalendarioValida(fecha)) {
      setError('Ingresa una fecha válida.');
      return;
    }
    if (fecha < '1990-01-01' || fecha > hoyActual) {
      setError(`La fecha debe estar entre 1990-01-01 y hoy (${hoyActual}).`);
      return;
    }

    if ((tipo === 'vacuna' || tipo === 'desparasitacion') && !nombre.trim()) {
      setError(
        tipo === 'vacuna'
          ? 'Escribe o selecciona el nombre de la vacuna.'
          : 'Escribe o selecciona el nombre del desparasitante.',
      );
      return;
    }

    let pesoNum: number | undefined;
    if (pesoLb.trim() !== '') {
      pesoNum = Number(pesoLb);
      if (!Number.isFinite(pesoNum) || pesoNum < 0.1 || pesoNum > 500) {
        setError('El peso en libras debe estar entre 0.1 y 500 lb.');
        return;
      }
    }

    let tempNum: number | undefined;
    if (temperaturaC.trim() !== '') {
      tempNum = Number(temperaturaC);
      if (!Number.isFinite(tempNum) || tempNum < 30 || tempNum > 45) {
        setError('La temperatura debe estar entre 30 y 45 °C.');
        return;
      }
    }

    if (tipo === 'control' && pesoNum === undefined && tempNum === undefined) {
      setError('Ingresa al menos el peso o la temperatura.');
      return;
    }

    if (fechaCaducidad.trim() && !esFechaCalendarioValida(fechaCaducidad.trim())) {
      setError('La fecha de caducidad no es válida.');
      return;
    }

    if (proximaDosis.trim()) {
      if (!esFechaCalendarioValida(proximaDosis.trim())) {
        setError('La fecha de próxima dosis no es válida.');
        return;
      }
      if (proximaDosis.trim() <= fecha) {
        setError('La próxima dosis debe ser posterior a la fecha del registro.');
        return;
      }
    }

    const nombreNorm = normalizarNombreSalud(nombre);
    const existeDuplicado = registrosExistentes.some(
      (r) =>
        !r.anuladoAt &&
        r.tipo === tipo &&
        r.fecha === fecha &&
        normalizarNombreSalud(r.nombre) === nombreNorm,
    );
    if (existeDuplicado && !confirmandoDuplicado) {
      setConfirmandoDuplicado(true);
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        tipo,
        fecha,
        externo,
      };
      if (nombre.trim()) payload.nombre = nombre.trim();
      if (lote.trim()) payload.lote = lote.trim();
      if (fechaCaducidad.trim()) payload.fechaCaducidad = fechaCaducidad.trim();
      if (pesoNum !== undefined) payload.pesoLb = pesoNum;
      if (tempNum !== undefined) payload.temperaturaC = tempNum;
      if (proximaDosis.trim()) payload.proximaDosis = proximaDosis.trim();
      if (notas.trim()) payload.notas = notas.trim();

      const creado = await fetchApi<RegistroSaludItem>(
        `/pacientes/${pacienteId}/registros`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      onCreated(creado);
      onCancel();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo guardar el registro.'));
    } finally {
      setSaving(false);
    }
  };

  const datalistId = `sugerencias-salud-${tipo}`;

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {TITULO_POR_TIPO[tipo]} · {pacienteNombre}
        </DialogTitle>
        <DialogDescription>{DESCRIPCION_POR_TIPO[tipo]}</DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} noValidate className="flex flex-col min-h-0 flex-1">
        <DialogBody className="space-y-4">
          {tipo !== 'control' && (
            <div className="space-y-2">
              <Field
                label={tipo === 'vacuna' ? 'Vacuna' : 'Desparasitante'}
                required
              >
                <Input
                  type="text"
                  list={datalistId}
                  value={nombre}
                  onChange={(e) => {
                    setNombre(e.target.value);
                    setConfirmandoDuplicado(false);
                  }}
                  placeholder={
                    tipo === 'vacuna'
                      ? 'Ej. Rabia, Quíntuple...'
                      : 'Ej. NexGard Spectra, Fenbendazol...'
                  }
                  maxLength={150}
                  autoFocus
                />
              </Field>

              <datalist id={datalistId}>
                {sugerenciasNombre.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>

              <div className="flex flex-wrap gap-1.5" aria-label="Sugerencias rápidas">
                {sugerenciasNombre.slice(0, 8).map((sug) => {
                  const seleccionada = nombre.trim().toLowerCase() === sug.toLowerCase();
                  return (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => {
                        setNombre(sug);
                        setConfirmandoDuplicado(false);
                      }}
                      className={`min-h-9 px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                        seleccionada
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-surface text-foreground border-border hover:bg-surface-hover'
                      }`}
                    >
                      {sug}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Fecha de aplicación" required>
              <Input
                type="date"
                value={fecha}
                min="1990-01-01"
                max={hoy}
                onChange={(e) => {
                  setFecha(e.target.value);
                  setConfirmandoDuplicado(false);
                }}
                required
              />
            </Field>

            {tipo !== 'control' && (
              <Field label="Lote" hint="Opcional">
                <Input
                  type="text"
                  value={lote}
                  onChange={(e) => setLote(e.target.value)}
                  placeholder="Ej. L2026-A"
                  maxLength={60}
                />
              </Field>
            )}
          </div>

          {tipo !== 'control' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Próxima dosis" hint="Opcional">
                  <Input
                    type="date"
                    value={proximaDosis}
                    min={minProximaDosis}
                    onChange={(e) => setProximaDosis(e.target.value)}
                  />
                </Field>

                <Field label="Caducidad del frasco" hint="Opcional">
                  <Input
                    type="date"
                    value={fechaCaducidad}
                    onChange={(e) => setFechaCaducidad(e.target.value)}
                  />
                </Field>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">
                  Atajos para próxima dosis (solo rellenan la fecha):
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {ATAJOS_PROXIMA.map((atajo) => (
                    <Button
                      key={atajo.key}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleAtajo(atajo.key)}
                      className="w-full"
                    >
                      {atajo.label}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field
              label="Peso (lb)"
              hint={
                pesoLbNumero !== null
                  ? `Equivale a ${formatNumeroLimpio(lbAKg(pesoLbNumero), 1)} kg`
                  : tipo === 'control'
                    ? 'Peso o temperatura requerido'
                    : 'Opcional'
              }
            >
              <Input
                type="number"
                step="0.01"
                min="0.1"
                max="500"
                inputMode="decimal"
                value={pesoLb}
                onChange={(e) => setPesoLb(e.target.value)}
                placeholder="Ej. 24.5"
                autoFocus={tipo === 'control'}
              />
            </Field>

            <Field label="Temperatura (°C)" hint="Rango 30 a 45 °C">
              <Input
                type="number"
                step="0.1"
                min="30"
                max="45"
                inputMode="decimal"
                value={temperaturaC}
                onChange={(e) => setTemperaturaC(e.target.value)}
                placeholder="Ej. 38.5"
              />
            </Field>
          </div>

          <Field label="Notas" hint="Opcional">
            <Textarea
              rows={2}
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              placeholder="Reacción, indicaciones, observación clínica..."
              maxLength={1000}
            />
          </Field>

          <div className="rounded-xl border border-border bg-surface px-3.5 py-2">
            <Switch
              id="registro-externo"
              checked={externo}
              onCheckedChange={setExterno}
              label="Copiada del carnet de papel"
              description="Márcalo si se aplicó antes o en otra clínica."
            />
          </div>
        </DialogBody>

        {(error || confirmandoDuplicado) && (
          <div ref={feedbackRef} className="px-5 pb-3 pt-1 shrink-0 space-y-2">
            {error && (
              <Alert variant="destructive" role="alert">
                {error}
              </Alert>
            )}
            {confirmandoDuplicado && !error && (
              <Alert
                variant="warning"
                role="alert"
                title="Posible registro duplicado"
              >
                Ya existe un registro de{' '}
                {tipo === 'vacuna'
                  ? `vacuna "${nombre.trim()}"`
                  : tipo === 'desparasitacion'
                    ? `desparasitación "${nombre.trim()}"`
                    : 'control'}{' '}
                con fecha {formatFechaCorta(fecha)}. ¿Deseas guardarlo de todos modos?
              </Alert>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => {
              if (confirmandoDuplicado) {
                setConfirmandoDuplicado(false);
              } else {
                onCancel();
              }
            }}
          >
            {confirmandoDuplicado ? 'Volver a revisar' : 'Cancelar'}
          </Button>
          <Button type="submit" size="lg" loading={saving}>
            {saving
              ? 'Guardando...'
              : confirmandoDuplicado
                ? 'Guardar de todas formas'
                : 'Guardar registro'}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

export function RegistrarSaludDialog({
  open,
  onOpenChange,
  pacienteId,
  pacienteNombre,
  tipo,
  initialNombre,
  registrosExistentes,
  onCreated,
}: RegistrarSaludDialogProps) {
  const [saving, setSaving] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
      disablePointerDismissal={saving}
      protegerDatos
    >
      <DialogContent size="md" showCloseButton={!saving}>
        {open && (
          <RegistrarSaludForm
            key={`${tipo}:${initialNombre ?? ''}`}
            pacienteId={pacienteId}
            pacienteNombre={pacienteNombre}
            tipo={tipo}
            initialNombre={initialNombre}
            registrosExistentes={registrosExistentes}
            saving={saving}
            setSaving={setSaving}
            onCancel={() => onOpenChange(false)}
            onCreated={onCreated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
