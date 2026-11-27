/**
 * RFC 4180 CSV. Reading accepts CRLF or LF, a UTF-8 BOM, quoted fields with commas, quotes and
 * newlines. Writing quotes only when needed and ends rows with CRLF.
 */
export function parseCsv(input: string): string[][] {
  const src = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let i = 0;
  let quoted = false;
  let fieldStarted = false;
  while (i < src.length) {
    const ch = src[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && !fieldStarted) {
      quoted = true;
      fieldStarted = true;
      i++;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      fieldStarted = false;
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      fieldStarted = false;
      i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    field += ch;
    fieldStarted = true;
    i++;
  }
  if (fieldStarted || field || row.length) {
    row.push(field);
    rows.push(row);
  }
  // Drop fully empty trailing rows.
  while (
    rows.length &&
    (rows.at(-1) as string[]).every((f) => f === '') &&
    (rows.at(-1) as string[]).length <= 1
  )
    rows.pop();
  return rows;
}

function quote(field: string): string {
  return /[",\r\n]/.test(field) || /^\s|\s$/.test(field) ? `"${field.replace(/"/g, '""')}"` : field;
}

export function writeCsv(rows: string[][]): string {
  return rows.map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n';
}

/** Header-keyed view of a CSV. Column order is kept. */
export interface CsvTable {
  columns: string[];
  rows: Array<Record<string, string>>;
}

export function parseCsvTable(input: string): CsvTable {
  const [header = [], ...body] = parseCsv(input);
  const columns = header.map((h) => h.trim());
  const rows = body.map((r) => {
    const o: Record<string, string> = {};
    columns.forEach((c, i) => {
      o[c] = r[i] ?? '';
    });
    return o;
  });
  return { columns, rows };
}

export function writeCsvTable(t: CsvTable): string {
  return writeCsv([t.columns, ...t.rows.map((r) => t.columns.map((c) => r[c] ?? ''))]);
}
