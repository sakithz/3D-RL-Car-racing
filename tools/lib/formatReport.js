export function heading(text) {
  return `\n=== ${text} ===`;
}

export function round(value, digits = 1) {
  return Number(value.toFixed(digits));
}

export function formatVector(vector, digits = 3) {
  return `[${vector.map((value) => round(value, digits)).join(', ')}]`;
}
