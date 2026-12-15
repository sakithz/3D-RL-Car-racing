const NS = 'http://www.w3.org/2000/svg';
// Needle sweep: from 7 o'clock (-135°) to 5 o'clock (+135°), clockwise, with 0° at 12 o'clock.
const START_DEG = -135;
const SWEEP_DEG = 270;
const CENTRE = 50;

function el(name, attributes = {}, parent) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (parent) parent.appendChild(node);
  return node;
}

function point(radius, degrees) {
  const rad = ((degrees - 90) * Math.PI) / 180;
  return [CENTRE + radius * Math.cos(rad), CENTRE + radius * Math.sin(rad)];
}

const angleFor = (value, max) => START_DEG + (SWEEP_DEG * Math.min(max, Math.max(0, value))) / max;

/**
 * Analogue dial drawn in SVG. `set(value)` moves the needle.
 * @param {HTMLElement} container
 * @param {{ max: number, minor: number, major: number, label: string, format?: (v: number) => string, redFrom?: number }} options
 */
export function createDial(container, { max, minor, major, label, format = (v) => String(v), redFrom }) {
  const svg = el('svg', { viewBox: '0 0 100 100', class: 'dial', role: 'img', 'aria-label': label }, container);

  el('circle', { cx: CENTRE, cy: CENTRE, r: 48, class: 'dial-face' }, svg);
  const [sx, sy] = point(42, START_DEG);
  const [ex, ey] = point(42, START_DEG + SWEEP_DEG);
  el('path', { d: `M ${sx} ${sy} A 42 42 0 1 1 ${ex} ${ey}`, class: 'dial-scale' }, svg);

  if (redFrom != null) {
    const [rx, ry] = point(42, angleFor(redFrom, max));
    el('path', { d: `M ${rx} ${ry} A 42 42 0 0 1 ${ex} ${ey}`, class: 'dial-redline' }, svg);
  }

  for (let value = 0; value <= max; value += minor) {
    const isMajor = value % major === 0;
    const angle = angleFor(value, max);
    const [x1, y1] = point(isMajor ? 34 : 38, angle);
    const [x2, y2] = point(42, angle);
    el('line', { x1, y1, x2, y2, class: isMajor ? 'dial-tick major' : 'dial-tick' }, svg);
    if (isMajor) {
      const [tx, ty] = point(26, angle);
      const text = el('text', { x: tx, y: ty, class: 'dial-number' }, svg);
      text.textContent = format(value);
    }
  }

  el('text', { x: CENTRE, y: 72, class: 'dial-label' }, svg).textContent = label;

  const needle = el('g', { class: 'dial-needle' }, svg);
  el('line', { x1: CENTRE, y1: CENTRE + 6, x2: CENTRE, y2: 14, class: 'dial-hand' }, needle);
  el('circle', { cx: CENTRE, cy: CENTRE, r: 4, class: 'dial-hub' }, svg);

  return {
    set(value) {
      needle.setAttribute('transform', `rotate(${angleFor(value, max)} ${CENTRE} ${CENTRE})`);
    },
  };
}
