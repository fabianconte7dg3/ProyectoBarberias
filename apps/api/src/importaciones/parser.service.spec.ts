import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { PassThrough } from 'stream';
import { ParserService } from './parser.service';

describe('ParserService', () => {
  let service: ParserService;

  beforeEach(() => {
    service = new ParserService();
  });

  async function buildXlsxBuffer(
    buildFn: (workbook: ExcelJS.Workbook) => void,
  ): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    buildFn(workbook);
    const raw = await workbook.xlsx.writeBuffer();
    return Buffer.from(raw);
  }

  it('debe estar definido', () => {
    expect(service).toBeDefined();
  });

  it('importa .xlsx real con cabeceras, fechas, números, celdas vacías, texto enriquecido, hipervínculos y fórmulas sin [object Object]', async () => {
    const fechaCita = new Date('2026-06-01T15:30:00.000Z');
    const fechaFormula = new Date('2026-06-02T12:00:00.000Z');

    const buffer = await buildXlsxBuffer((wb) => {
      const sheet = wb.addWorksheet('Import');
      sheet.addRow([
        {
          richText: [
            { text: 'Nombre ' },
            { font: { bold: true }, text: 'Completo' },
          ],
        },
        'Teléfono WhatsApp',
        'Fecha',
        'Monto',
        'Notas',
        'Email',
        'Total Fórmula',
        'Fecha Fórmula',
        'Fórmula Sin Resultado',
        'tenantId',
        'tenant_id',
      ]);

      sheet.addRow([
        {
          richText: [
            { text: 'Juan ' },
            { font: { bold: true }, text: 'Pérez' },
          ],
        },
        '+50761234567',
        fechaCita,
        25.75,
        null,
        { text: 'juan@ejemplo.com', hyperlink: 'mailto:juan@ejemplo.com' },
        { formula: 'D2+10', result: 35.75 },
        { formula: 'TODAY()', result: fechaFormula },
        { formula: 'D2*2' },
        'tenant-intruso-1',
        'tenant-intruso-2',
      ]);

      // Fila con número 0 y celdas vacías
      sheet.addRow([
        'María López',
        '+50769990000',
        '2026-06-03',
        0,
        '',
        undefined,
        { formula: 'D3+5', result: 5 },
      ]);

      // Fila completamente vacía (debe ignorarse)
      sheet.addRow([null, '', undefined]);
    });

    const rows = await service.parseFile(buffer, 'clientes.xlsx');

    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      rowNumber: 2,
      data: {
        nombrecompleto: 'Juan Pérez',
        telefonowhatsapp: '+50761234567',
        fecha: fechaCita.toISOString(),
        monto: '25.75',
        notas: undefined,
        email: 'juan@ejemplo.com',
        totalformula: '35.75',
        fechaformula: fechaFormula.toISOString(),
        formulasinresultado: undefined,
      },
    });
    expect(rows[0].data).not.toHaveProperty('tenantid');
    expect(rows[0].data).not.toHaveProperty('tenant_id');
    expect(Object.values(rows[0].data)).not.toContain('[object Object]');

    expect(rows[1]).toEqual({
      rowNumber: 3,
      data: {
        nombrecompleto: 'María López',
        telefonowhatsapp: '+50769990000',
        fecha: '2026-06-03',
        monto: '0',
        notas: '',
        totalformula: '5',
      },
    });
  });

  it('soporta lectura y escritura mediante WorkbookWriter y WorkbookReader en streaming', async () => {
    const chunks: Buffer[] = [];
    const output = new PassThrough();
    output.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));

    const writer = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output });
    const sheet = writer.addWorksheet('Streaming');
    sheet.addRow(['Nombre', 'Teléfono', 'Saldo']).commit();
    sheet.addRow(['Carlos Ruiz', '+50760001111', 45.5]).commit();
    sheet.commit();
    await writer.commit();

    const buffer = Buffer.concat(chunks);
    expect(buffer.length).toBeGreaterThan(0);

    // Leer con ParserService (xlsx.load)
    const parsed = await service.parseFile(buffer, 'streaming.xlsx');
    expect(parsed).toEqual([
      {
        rowNumber: 2,
        data: {
          nombre: 'Carlos Ruiz',
          telefono: '+50760001111',
          saldo: '45.5',
        },
      },
    ]);

    // Leer también con WorkbookReader (unzipper)
    const readRows: unknown[][] = [];
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(
      PassThrough.from(buffer),
      {},
    );
    for await (const worksheetReader of reader) {
      for await (const row of worksheetReader) {
        readRows.push(Array.isArray(row.values) ? row.values.slice(1) : []);
      }
    }
    expect(readRows).toEqual([
      ['Nombre', 'Teléfono', 'Saldo'],
      ['Carlos Ruiz', '+50760001111', 45.5],
    ]);
  });

  it('parsea archivos .csv correctamente y elimina columnas tenant', async () => {
    const csv = [
      'Nombre Completo,Teléfono,tenant',
      '"Ana, Gómez",50765554444,hack-tenant',
    ].join('\n');

    const rows = await service.parseFile(Buffer.from(csv, 'utf8'), 'datos.csv');

    expect(rows).toEqual([
      {
        rowNumber: 2,
        data: {
          nombrecompleto: 'Ana, Gómez',
          telefono: '50765554444',
        },
      },
    ]);
  });

  it('rechaza archivos con extensión no soportada', async () => {
    await expect(
      service.parseFile(Buffer.from('hola'), 'archivo.txt'),
    ).rejects.toThrow(BadRequestException);
  });

  it('rechaza archivos que exceden 10MB', async () => {
    const huge = Buffer.alloc(10 * 1024 * 1024 + 1);
    await expect(service.parseFile(huge, 'grande.xlsx')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rechaza archivos corruptos o sin filas de datos', async () => {
    await expect(
      service.parseFile(Buffer.from('no-es-xlsx'), 'corrupto.xlsx'),
    ).rejects.toThrow(BadRequestException);

    const onlyHeader = await buildXlsxBuffer((wb) => {
      wb.addWorksheet('Vacío').addRow(['Nombre', 'Teléfono']);
    });
    await expect(service.parseFile(onlyHeader, 'vacio.xlsx')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rechaza archivos con más de 5000 filas de datos', async () => {
    const buffer = await buildXlsxBuffer((wb) => {
      const sheet = wb.addWorksheet('Masivo');
      sheet.addRow(['Nombre']);
      for (let i = 1; i <= 5001; i++) {
        sheet.addRow([`Cliente ${i}`]);
      }
    });

    await expect(service.parseFile(buffer, 'masivo.xlsx')).rejects.toThrow(
      BadRequestException,
    );
  });
});
