'use client';

import React, { useRef, useState } from 'react';
import { mensajeDeError } from '@/lib/errores';
import { useParams } from 'next/navigation';
import { fetchApi } from '@/lib/api';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import {
  Download,
  Upload,
  Users,
  Package,
  DollarSign,
  CheckCircle2,
  Lock,
} from 'lucide-react';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert } from '@/components/ui/alert';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { StatCard } from '@/components/ui/stat-card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface ReporteImportacion {
  totalFilas: number;
  creados: number;
  actualizados: number;
  rechazados: number;
  errores: Array<{ fila: number; identificador: string; motivo: string }>;
}

type TipoImportacion = 'clientes' | 'productos';

export default function AdminDatosPage() {
  const params = useParams();
  const tenantSlug = params.tenantSlug as string;

  // Estados de Formulario de Importación
  const [tipoImportacion, setTipoImportacion] = useState<TipoImportacion>('clientes');
  const [csvText, setCsvText] = useState('');
  const csvTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [importing, setImporting] = useState(false);
  const [reporteResult, setReporteResult] = useState<ReporteImportacion | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  // Estados de Exportación
  const [exporting, setExporting] = useState(false);

  const { currentUser, isChecking, isAuthorized } = useAdminAuth({
    tenantSlug,
    requiredRole: 'admin',
  });
  const canRender = isAuthorized ?? (!isChecking && Boolean(currentUser));

  const handleCsvPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData?.getData('text');
    if (pasted) {
      const el = e.currentTarget;
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      const next = el.value.slice(0, start) + pasted + el.value.slice(end);
      e.preventDefault();
      setCsvText(next);
      requestAnimationFrame(() => {
        if (csvTextareaRef.current) {
          const caret = start + pasted.length;
          csvTextareaRef.current.setSelectionRange(caret, caret);
        }
      });
      return;
    }

    setTimeout(() => {
      if (csvTextareaRef.current) {
        setCsvText(csvTextareaRef.current.value);
      }
    }, 0);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setCsvText((event.target?.result as string) || '');
      };
      reader.readAsText(file);
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvText.trim()) {
      setErrorMessage('Por favor selecciona un archivo CSV o escribe el contenido.');
      return;
    }

    setImporting(true);
    setErrorMessage('');
    setReporteResult(null);

    try {
      const endpoint =
        tipoImportacion === 'clientes'
          ? '/datos/importar/clientes'
          : '/datos/importar/productos';

      const res = await fetchApi<ReporteImportacion>(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawCsv: csvText }),
      });

      setReporteResult(res);
    } catch (err) {
      console.error('Error en importación:', err);
      setErrorMessage(mensajeDeError(err) || 'Error procesando la importación.');
    } finally {
      setImporting(false);
    }
  };

  const descargarPlantilla = (tipo: 'clientes' | 'productos') => {
    const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
    window.open(`${baseUrl}/datos/plantilla?tipo=${tipo}`, '_blank');
  };

  const descargarExportacion = (tipo: 'transacciones' | 'clientes-marketing' | 'nomina') => {
    setExporting(true);
    const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
    window.open(`${baseUrl}/datos/exportar/${tipo}`, '_blank');
    setTimeout(() => setExporting(false), 1500);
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
        title="Datos"
        description="Importación masiva con Merge Seguro y Exportación Sanitizada anti-inyección CSV"
      >
        <Badge variant="success" dot>
          Protección Ley 81 &amp; OWASP Activa
        </Badge>
      </AdminPageHeader>

      <main className="flex-1 min-w-0 max-w-6xl w-full mx-auto p-4 pb-24 sm:p-6 space-y-6">
        {/* SECCIÓN 1: PLANTILLAS OFICIALES */}
        <Card>
          <CardHeader className="flex-col sm:flex-row sm:items-center">
            <div className="space-y-1 min-w-0">
              <CardTitle className="flex items-center gap-2">
                <Download className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>1. Plantillas Oficiales de Migración (CSV / Excel)</span>
              </CardTitle>
              <CardDescription>
                Descarga las plantillas con el formato exacto para llenar tus datos desde Excel sin
                errores de estructura.
              </CardDescription>
            </div>
            <CardAction className="flex-wrap">
              <Button
                variant="outline"
                size="sm"
                onClick={() => descargarPlantilla('clientes')}
              >
                <Users aria-hidden="true" />
                <span>Plantilla Clientes</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => descargarPlantilla('productos')}
              >
                <Package aria-hidden="true" />
                <span>Plantilla Productos</span>
              </Button>
            </CardAction>
          </CardHeader>
        </Card>

        {/* SECCIÓN 2: IMPORTACIÓN MASIVA CON MERGE SEGURO */}
        <Card>
          <CardHeader className="border-b border-border pb-4">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2">
                <Upload className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>2. Importación Masiva &amp; Merge Seguro</span>
              </CardTitle>
              <CardDescription>
                Si un cliente ya existe por número de WhatsApp, se actualizan sus datos de contacto
                sin sobreescribir su historial ni sus métricas de sistema.
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            <form onSubmit={handleImportSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Tipo de datos a importar">
                  <Select
                    value={tipoImportacion}
                    onChange={(e) => setTipoImportacion(e.target.value as TipoImportacion)}
                  >
                    <option value="clientes">Base de Clientes &amp; Contactos</option>
                    <option value="productos">Catálogo de Productos Retail</option>
                  </Select>
                </Field>

                <Field label="Seleccionar archivo CSV (.csv)">
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleFileChange}
                    className="min-h-11 w-full rounded-lg border border-input bg-card px-2.5 py-2 text-xs text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground hover:file:bg-surface-hover cursor-pointer"
                  />
                </Field>
              </div>

              <Field label="Contenido CSV (editar o pegar directamente)">
                <Textarea
                  ref={csvTextareaRef}
                  rows={5}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  onInput={(e) => setCsvText(e.currentTarget.value)}
                  onPaste={handleCsvPaste}
                  placeholder={
                    'NombreCompleto,TelefonoWhatsApp,EmailFacturacion,NotasPreferencia,AceptaMarketing\nJuan Perez,+50766001122,juan@email.com,Cliente frecuente,SI'
                  }
                  className="font-mono text-xs"
                />
              </Field>

              {errorMessage && (
                <Alert variant="destructive" onDismiss={() => setErrorMessage('')}>
                  {errorMessage}
                </Alert>
              )}

              <Button
                type="submit"
                loading={importing}
                disabled={importing || !csvText.trim()}
                className="w-full sm:w-auto"
              >
                <Upload className="size-4" aria-hidden="true" />
                <span>
                  {importing
                    ? 'Procesando Importación Segura...'
                    : `Iniciar Importación de ${
                        tipoImportacion === 'clientes' ? 'Clientes' : 'Productos'
                      }`}
                </span>
              </Button>
            </form>

            {reporteResult && (
              <Card variant="surface" className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <h3 className="text-sm font-semibold flex items-center gap-2 text-foreground">
                    <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                    <span>Resultado del procesamiento</span>
                  </h3>
                  <span className="text-xs font-mono text-muted-foreground tabular">
                    {reporteResult.totalFilas} filas evaluadas
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <StatCard
                    variant="card"
                    label="Nuevos creados"
                    value={reporteResult.creados}
                    trend={{ text: 'Insertados', tone: 'success' }}
                  />
                  <StatCard
                    variant="card"
                    label="Actualizados (Merge)"
                    value={reporteResult.actualizados}
                    trend={{ text: 'Sin sobreescribir historial', tone: 'neutral' }}
                  />
                  <StatCard
                    variant="card"
                    label="Rechazados / Errores"
                    value={reporteResult.rechazados}
                    trend={{
                      text: reporteResult.rechazados > 0 ? 'Revisar detalle' : 'Sin errores',
                      tone: reporteResult.rechazados > 0 ? 'destructive' : 'neutral',
                    }}
                  />
                </div>

                {reporteResult.errores.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <p className="text-xs font-semibold text-destructive">
                      Detalle de filas rechazadas ({reporteResult.errores.length})
                    </p>
                    <Table mobileCards>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Fila</TableHead>
                          <TableHead>Identificador</TableHead>
                          <TableHead>Motivo</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {reporteResult.errores.map((err, idx) => (
                          <TableRow key={idx}>
                            <TableCell label="Fila">
                              <Badge variant="destructive" className="font-mono">
                                Fila {err.fila}
                              </Badge>
                            </TableCell>
                            <TableCell label="Identificador" className="font-medium">
                              {err.identificador}
                            </TableCell>
                            <TableCell label="Motivo" className="text-muted-foreground">
                              {err.motivo}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </Card>
            )}
          </CardContent>
        </Card>

        {/* SECCIÓN 3: EXPORTACIÓN SEGURA */}
        <Card>
          <CardHeader className="border-b border-border pb-4">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2">
                <Download className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>3. Exportación Segura de Datos &amp; Cumplimiento Normativo</span>
              </CardTitle>
              <CardDescription>
                Todos los archivos exportados incluyen sanitización anti-inyección de fórmulas en
                Excel (OWASP CSV Injection) y filtrado estricto para cumplimiento legal.
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Card variant="surface" className="p-4 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <DollarSign className="size-4 text-primary shrink-0" aria-hidden="true" />
                    <span>Transacciones de Caja</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Detalle completo de cobros, métodos de pago, propinas y facturación para
                    contabilidad.
                  </p>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => descargarExportacion('transacciones')}
                  disabled={exporting}
                  className="w-full"
                >
                  <Download aria-hidden="true" />
                  <span>Exportar Transacciones CSV</span>
                </Button>
              </Card>

              <Card variant="surface" className="p-4 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-foreground min-w-0">
                      <Users className="size-4 text-primary shrink-0" aria-hidden="true" />
                      <span className="truncate">Clientes (Ley 81)</span>
                    </div>
                    <Badge variant="primary">Opt-In Solo</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Filtra estrictamente a los clientes que autorizaron recibir comunicaciones
                    comerciales (<code>aceptaMarketing</code>).
                  </p>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => descargarExportacion('clientes-marketing')}
                  disabled={exporting}
                  className="w-full"
                >
                  <Download aria-hidden="true" />
                  <span>Exportar Clientes Ley 81</span>
                </Button>
              </Card>

              <Card variant="surface" className="p-4 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Lock className="size-4 text-primary shrink-0" aria-hidden="true" />
                    <span>Nómina con Comisión Congelada</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Calcula el pago del staff usando la comisión histórica congelada en cada
                    transacción cobrada.
                  </p>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => descargarExportacion('nomina')}
                  disabled={exporting}
                  className="w-full"
                >
                  <Download aria-hidden="true" />
                  <span>Exportar Nómina CSV</span>
                </Button>
              </Card>
            </div>

            <Alert
              variant="info"
              title="Nota sobre Protección de Datos Personales (Ley 81 de Panamá)"
            >
              Al exportar la base de clientes para campañas comerciales, Volumetrix filtra
              automáticamente únicamente a aquellos usuarios que han dado su consentimiento
              explícito. Como responsable del tratamiento de datos, asegúrate de mantener tus
              comunicaciones alineadas a la normativa vigente.
            </Alert>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
