/**
 * CSV for spreadsheets. Excel and others run a cell that starts with = + - or @ as a formula, so what
 * a stranger typed gets a ' in front there. Each cell is one line.
 */
const FORMULA = /^[\s'"]*[=+\-@|%\uff1d\uff0b\uff0d\uff20]/;

export function csvCell(value) {
  const cell = String(value ?? '').replace(/\s+/g, ' ').trim();
  return `"${(FORMULA.test(cell) ? `'${cell}` : cell).replace(/"/g, '""')}"`;
}

/** With a byte order mark, or Excel shows accents as garbage. */
export const toCsv = (rows) => `\ufeff${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
