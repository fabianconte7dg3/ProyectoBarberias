import { Injectable, BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { Readable } from 'stream';

export interface ParsedRow {
  rowNumber: number;
  data: Record<string, string | undefined>;
}

@Injectable()
export class ParserService {
  private readonly MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
  private readonly MAX_ROWS = 5000;

  async parseFile(fileBuffer: Buffer, fileName: string): Promise<ParsedRow[]> {
    if (fileBuffer.length > this.MAX_FILE_SIZE_BYTES) {
      throw new BadRequestException(
        'El archivo excede el tamaño máximo permitido de 10MB.',
      );
    }

    const extension = fileName
      .substring(fileName.lastIndexOf('.'))
      .toLowerCase();
    const workbook = new ExcelJS.Workbook();

    try {
      if (extension === '.csv') {
        const stream = Readable.from(fileBuffer);
        await workbook.csv.read(stream);
      } else if (extension === '.xlsx' || extension === '.xls') {
        await workbook.xlsx.load(
          fileBuffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
        );
      } else {
        throw new BadRequestException(
          'Formato de archivo no soportado. Formatos válidos: .csv, .xlsx',
        );
      }
    } catch (err: unknown) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(
        'No se pudo procesar la estructura del archivo. Verifica que no esté corrupto.',
      );
    }

    const worksheet = workbook.worksheets[0];
    if (!worksheet || worksheet.rowCount <= 1) {
      throw new BadRequestException(
        'El archivo está vacío o no contiene filas de datos.',
      );
    }

    // 1. Mapear Encabezados de la Fila 1
    const headerRow = worksheet.getRow(1);
    const headers: string[] = [];

    headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      headers[colNumber] = this.extractCellValue(cell) ?? '';
    });

    const results: ParsedRow[] = [];
    let dataRowCount = 0;

    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return; // Ignorar encabezado

      dataRowCount++;
      if (dataRowCount > this.MAX_ROWS) {
        throw new BadRequestException(
          `El archivo excede el límite máximo de ${this.MAX_ROWS} filas.`,
        );
      }

      const rowData: Record<string, string | undefined> = {};

      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const rawHeader = headers[colNumber];
        if (!rawHeader) return;

        // Normalizar clave de encabezado
        const cleanKey = this.normalizarClave(rawHeader);

        // REGLA DE SEGURIDAD CRÍTICA: Desestimar explícitamente tenantId proveniente del archivo
        if (
          cleanKey === 'tenantid' ||
          cleanKey === 'tenant_id' ||
          cleanKey === 'tenant'
        ) {
          return;
        }

        rowData[cleanKey] = this.extractCellValue(cell);
      });

      // Solo agregar si la fila tiene al menos algún dato
      if (Object.values(rowData).some((v) => v !== undefined && v !== '')) {
        results.push({
          rowNumber,
          data: rowData,
        });
      }
    });

    if (results.length === 0) {
      throw new BadRequestException(
        'El archivo no contiene filas válidas para procesar.',
      );
    }

    return results;
  }

  private extractCellValue(cell: ExcelJS.Cell): string | undefined {
    if (cell.type === ExcelJS.ValueType.Formula) {
      return cell.result !== undefined
        ? this.extractRawValue(cell.result)
        : undefined;
    }

    return this.extractRawValue(cell.value);
  }

  private extractRawValue(val: ExcelJS.CellValue): string | undefined {
    if (val === null || val === undefined) {
      return undefined;
    }

    if (
      typeof val === 'string' ||
      typeof val === 'number' ||
      typeof val === 'boolean'
    ) {
      return String(val).trim();
    }

    // Celdas de fecha real (.xlsx con formato fecha) llegan como Date — String(Date)
    // produce "Mon Jun 01 2026..." (no ISO), que rompe @IsDateString() en DTOs como
    // FilaImportCitaHistoricaDto. toISOString() preserva un formato parseable.
    if (val instanceof Date) {
      return val.toISOString();
    }

    if (typeof val === 'object') {
      if ('formula' in val || 'sharedFormula' in val) {
        return val.result !== undefined
          ? this.extractRawValue(val.result)
          : undefined;
      }

      if ('richText' in val && Array.isArray(val.richText)) {
        return val.richText
          .map((part) => part.text)
          .join('')
          .trim();
      }

      if ('text' in val) {
        return typeof val.text === 'string'
          ? val.text.trim()
          : this.extractRawValue(val.text);
      }

      if ('error' in val) {
        return val.error;
      }
    }

    return undefined;
  }

  private normalizarClave(key: string): string {
    return key
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  }
}
