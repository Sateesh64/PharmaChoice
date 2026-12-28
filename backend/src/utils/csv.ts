/** A cell that begins like a formula could run in a spreadsheet, so it gets a mark that makes it plain text. */
const cell = (value: string | number | null): string => {
  if (value === null) return '';
  const isRisky = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value);
  const text = isRisky ? `'${value}` : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** The first character tells spreadsheets that the file is UTF-8. */
export const toCsv = (rows: (string | number | null)[][]) => `\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
