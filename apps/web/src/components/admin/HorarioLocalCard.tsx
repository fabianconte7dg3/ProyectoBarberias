'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, RefreshCw, Save } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { mensajeDeError } from '@/lib/errores';
import { useTenant } from '@/lib/tenant-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  aplicarHorariosApi,
  crearDiasPorDefecto,
  HorarioSemanalRows,
  serializarDiasParaGuardar,
  type DiaSemana,
  type DiaState,
  type HorarioApi,
} from './HorarioSemanalEditor';

/**
 * Tarjeta de administración (solo admin) para definir la plantilla semanal base del local.
 */
export function HorarioLocalCard() {
  const { terminologiaEmpleado } = useTenant();
  const [dias, setDias] = useState<Record<DiaSemana, DiaState>>(crearDiasPorDefecto);
  const [tieneHorarioLocal, setTieneHorarioLocal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const requestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  const cargarHorarioLocal = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setLoadError('');
    setError('');
    setSuccessMsg('');

    try {
      const res = await fetchApi<HorarioApi[]>('/horarios/local');
      if (!isMountedRef.current || requestId !== requestIdRef.current) return;
      if (Array.isArray(res) && res.length > 0) {
        setDias(aplicarHorariosApi(res));
        setTieneHorarioLocal(true);
      } else {
        setDias(crearDiasPorDefecto());
        setTieneHorarioLocal(false);
      }
    } catch (err) {
      if (!isMountedRef.current || requestId !== requestIdRef.current) return;
      setTieneHorarioLocal(false);
      setLoadError(mensajeDeError(err) || 'Error al cargar el horario del local.');
    } finally {
      if (isMountedRef.current && requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void (async () => {
      await cargarHorarioLocal();
    })();
    return () => {
      isMountedRef.current = false;
    };
  }, [cargarHorarioLocal]);

  const handleToggleDia = (key: DiaSemana) => {
    setDias((prev) => ({
      ...prev,
      [key]: { ...prev[key], activo: !prev[key].activo },
    }));
  };

  const handleChangeDia = (key: DiaSemana, field: keyof DiaState, val: string) => {
    setDias((prev) => ({
      ...prev,
      [key]: { ...prev[key], [field]: val },
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loadError) return;
    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      const diasPayload = serializarDiasParaGuardar(dias, false);
      await fetchApi('/horarios/local', {
        method: 'POST',
        body: JSON.stringify({ dias: diasPayload }),
      });

      const sinDiasActivos = diasPayload.length === 0;
      setTieneHorarioLocal(!sinDiasActivos);
      setSuccessMsg(
        sinDiasActivos
          ? `Horario del local eliminado: sin días activos, cada ${terminologiaEmpleado.toLowerCase()} dependerá de su horario propio.`
          : 'Horario del local guardado correctamente.',
      );
    } catch (err) {
      setError(mensajeDeError(err) || 'Error al guardar el horario del local.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="border-b border-border pb-4 flex-col sm:flex-row sm:items-start">
        <div className="space-y-1 min-w-0">
          <CardTitle className="flex items-center gap-2">
            <Clock className="size-4 text-primary shrink-0" aria-hidden="true" />
            <span>Horario del local</span>
          </CardTitle>
          <CardDescription>
            Define el horario semanal general del negocio. Cada{' '}
            {terminologiaEmpleado.toLowerCase()} sin horario propio heredará estas horas
            automáticamente.
          </CardDescription>
        </div>
        {!loading && !loadError && (
          <Badge variant={tieneHorarioLocal ? 'success' : 'neutral'} dot className="shrink-0">
            {tieneHorarioLocal ? 'Configurado' : 'Sin configurar'}
          </Badge>
        )}
      </CardHeader>

      <CardContent className="pt-4">
        {loading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs font-medium text-muted-foreground">
            <RefreshCw className="size-4 animate-spin text-primary" aria-hidden="true" />
            <span>Cargando horario del local...</span>
          </div>
        ) : loadError ? (
          <div className="space-y-4">
            <Alert variant="destructive">{loadError}</Alert>
            <div className="flex justify-end">
              <Button type="button" variant="outline" onClick={() => void cargarHorarioLocal()}>
                <RefreshCw className="size-4" aria-hidden="true" />
                <span>Reintentar</span>
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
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

            {!tieneHorarioLocal && (
              <Alert variant="info">
                Aún no has guardado un horario del local. Mientras no lo guardes, cada{' '}
                {terminologiaEmpleado.toLowerCase()} seguirá usando únicamente su propio horario.
              </Alert>
            )}

            <HorarioSemanalRows
              dias={dias}
              idPrefix="local-dia"
              onToggleDia={handleToggleDia}
              onChangeDia={handleChangeDia}
            />

            <div className="flex justify-end pt-3 border-t border-border">
              <Button type="submit" loading={saving} className="w-full sm:w-auto">
                <Save className="size-4" aria-hidden="true" />
                <span>{saving ? 'Guardando...' : 'Guardar horario del local'}</span>
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
