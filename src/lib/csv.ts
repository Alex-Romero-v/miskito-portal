/**
 * Generador CSV RFC-4180 con BOM UTF-8 y mitigación básica de inyección de fórmulas
 * para abrir correctamente en Excel / LibreOffice Calc.
 */

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str =
    typeof value === "object" ? JSON.stringify(value) : String(value);
  // Prevenir inyección de fórmulas en hojas de cálculo
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(
  headers: readonly string[],
  rows: ReadonlyArray<Record<string, unknown>>
): string {
  const lines: string[] = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
