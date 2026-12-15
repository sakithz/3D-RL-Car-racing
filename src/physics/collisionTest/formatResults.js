const pad = (text, width) => String(text).padEnd(width);

const formatCell = (value) => {
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2);
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  return value === null || value === undefined ? '-' : String(value);
};

/**
 * Plain-text table, used for the console and the test output.
 * @param {Record<string, unknown>[]} rows
 * @param {string[]} columns keys of each row to show, in order
 */
export function formatTable(rows, columns) {
  const cells = rows.map((row) => columns.map((column) => formatCell(row[column])));
  const widths = columns.map((column, index) => Math.max(column.length, ...cells.map((row) => row[index].length)));
  const line = (values) => values.map((value, index) => pad(value, widths[index])).join('  ');
  return [line(columns), line(widths.map((width) => '-'.repeat(width))), ...cells.map(line)].join('\n');
}
