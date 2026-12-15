const cell = (value) => {
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2);
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  return value === null || value === undefined ? '-' : String(value);
};

/**
 * Builds an HTML table from rows, keeping only the listed columns, in order.
 * Rows with a boolean `pass` field get a pass/fail class for colouring.
 */
export function renderResultsTable(rows, columns) {
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const column of columns) {
    const th = document.createElement('th');
    th.textContent = column;
    head.appendChild(th);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    if (typeof row.pass === 'boolean') tr.className = row.pass ? 'pass' : 'fail';
    for (const column of columns) tr.insertCell().textContent = cell(row[column]);
  }
  return table;
}
