export interface ExcelSheetInput {
  name: string;
  rows: Record<string, unknown>[];
}

export interface ParsedSpreadsheetSheet {
  sheetName: string;
  rows: Record<string, unknown>[];
}

function sanitizeSheetName(name: string): string {
  const cleaned = String(name || 'Dados')
    .replace(/[\\/*?:\[\]]/g, '_')
    .trim()
    .slice(0, 31);
  return cleaned || 'Dados';
}

function unwrapExcelCellValue(value: unknown): unknown {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if ('result' in obj && obj.result !== undefined) return obj.result;
    if ('text' in obj && obj.text !== undefined) return obj.text;
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((part: { text?: string }) => part?.text ?? '').join('');
    }
    if ('hyperlink' in obj && obj.hyperlink !== undefined) {
      return obj.text ?? obj.hyperlink;
    }
  }
  return value;
}

function parseCsvText(text: string): Record<string, unknown>[] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const firstLine = lines[0];
  const semicolons = (firstLine.match(/;/g) || []).length;
  const commas = (firstLine.match(/,/g) || []).length;
  const delimiter = semicolons > commas ? ';' : ',';

  const splitLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const headers = splitLine(lines[0]);
  const rows: Record<string, unknown>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const values = splitLine(lines[i]);
    if (values.every((v) => v === '')) continue;
    const row: Record<string, unknown> = {};
    headers.forEach((header, idx) => {
      if (header) {
        row[header] = values[idx] ?? '';
      }
    });
    rows.push(row);
  }
  return rows;
}

async function loadExcelJS(): Promise<{ Workbook: typeof import('exceljs').Workbook }> {
  const mod = (await import('exceljs')) as unknown as {
    default?: { Workbook?: typeof import('exceljs').Workbook };
    Workbook?: typeof import('exceljs').Workbook;
  };
  const Workbook = mod.default?.Workbook ?? mod.Workbook;
  if (!Workbook) {
    throw new Error('Biblioteca ExcelJS indisponível no navegador.');
  }
  return { Workbook };
}

export async function exportWorkbookToXlsx(
  filename: string,
  sheets: ExcelSheetInput[]
): Promise<void> {
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Goverdoc Pro';
  workbook.created = new Date();

  for (const sheet of sheets) {
    const worksheet = workbook.addWorksheet(sanitizeSheetName(sheet.name));
    const rows = sheet.rows || [];
    if (rows.length === 0) continue;

    const headers = Array.from(
      new Set(rows.flatMap((row) => Object.keys(row || {})))
    );

    worksheet.columns = headers.map((header) => ({
      header,
      key: header,
      width: Math.min(48, Math.max(14, header.length + 4)),
    }));

    worksheet.getRow(1).font = { bold: true };
    worksheet.addRows(rows);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readSpreadsheetFile(
  file: File
): Promise<ParsedSpreadsheetSheet[]> {
  if (file.name.toLowerCase().endsWith('.csv')) {
    const text = await file.text();
    return [{ sheetName: 'Dados', rows: parseCsvText(text) }];
  }

  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  const buffer = await file.arrayBuffer();
  await workbook.xlsx.load(buffer);

  const result: ParsedSpreadsheetSheet[] = [];
  workbook.worksheets.forEach((worksheet) => {
    const headerRow = worksheet.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      headers[colNumber] = String(unwrapExcelCellValue(cell.value) ?? '').trim();
    });

    const rows: Record<string, unknown>[] = [];
    for (let r = 2; r <= worksheet.rowCount; r++) {
      const row = worksheet.getRow(r);
      const record: Record<string, unknown> = {};
      let hasValue = false;

      headers.forEach((header, colNumber) => {
        if (!header) return;
        const val = unwrapExcelCellValue(row.getCell(colNumber).value);
        if (val !== '' && val !== null && val !== undefined) {
          hasValue = true;
        }
        record[header] = val;
      });

      if (hasValue) {
        rows.push(record);
      }
    }

    result.push({
      sheetName: worksheet.name,
      rows,
    });
  });

  return result;
}
