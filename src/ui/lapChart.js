import { formatLapTime } from './hud.js';
import { createLapHistory, LAP_REFERENCES } from './lapHistory.js';

const MAX_BARS = 10;
const WIDTH = 220;
const HEIGHT = 96;
// Room above the tallest reference line for its label.
const TOP = 16;
const BAR_GAP = 4;
const COLOURS = { Human: '#87e3ff', AI: '#6debb7', 'Human + AI': '#c6afff' };
const REFERENCE_COLOURS = ['#ffd079', '#c3d0da'];

/** Clean laps only: an assisted lap is kept in history but left off the chart. */
export function cleanChartLaps(laps) {
  return laps.filter(lap => !lap.assisted);
}

function svgElement(name, properties) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(properties)) node.setAttribute(key, value);
  return node;
}

export function formatReferenceTime(seconds) {
  const tenths = Math.round(seconds * 10);
  const minutes = Math.floor(tenths / 600);
  return `${minutes}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
}

export function createLapChart() {
  const history = createLapHistory();
  const panel = document.getElementById('lap-chart');
  const graph = panel.querySelector('svg');
  const caption = panel.querySelector('output');
  graph.setAttribute('viewBox', `0 0 ${WIDTH} ${HEIGHT}`);
  panel.hidden = false;

  function draw() {
    const laps = cleanChartLaps(history.laps);
    const recent = laps.slice(-MAX_BARS);
    const top = Math.max(...LAP_REFERENCES.map(reference => reference.seconds), ...recent.map(lap => lap.seconds));
    const scale = (HEIGHT - TOP) / top;
    const slot = WIDTH / MAX_BARS;
    graph.replaceChildren();
    for (const [i, lap] of recent.entries()) {
      const height = lap.seconds * scale;
      const bar = svgElement('rect', {
        x: i * slot + BAR_GAP / 2, y: HEIGHT - height, width: slot - BAR_GAP,
        height, rx: 2, fill: COLOURS[lap.driver],
      });
      const title = svgElement('title', {});
      title.textContent = lap.driver + ' · ' + formatLapTime(lap.seconds);
      bar.append(title);
      graph.append(bar);
    }
    LAP_REFERENCES.forEach((reference, i) => {
      const y = HEIGHT - reference.seconds * scale;
      const colour = REFERENCE_COLOURS[i];
      graph.append(svgElement('line', { x1: 0, x2: WIDTH, y1: y, y2: y, stroke: colour, 'stroke-dasharray': '5 3' }));
      const label = svgElement('text', { x: WIDTH - 2, y: y - 2, 'text-anchor': 'end', fill: colour, 'font-size': 9 });
      label.textContent = `${reference.label} ${formatReferenceTime(reference.seconds)}`;
      graph.append(label);
    });
    const last = laps.at(-1);
    caption.textContent = last ? `#${laps.length} · ${last.driver} · ${formatLapTime(last.seconds)}` : 'Complete a lap to compare';
    caption.style.color = last ? COLOURS[last.driver] : '';
  }
  draw();
  return {
    driving: history.driving,
    finish(seconds, assisted = false) {
      history.finish(seconds, assisted);
      draw();
    },
  };
}
