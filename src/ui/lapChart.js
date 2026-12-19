import { formatLapTime } from './hud.js';
import { createLapHistory, LAP_BOT } from './lapHistory.js';

const MAX_BARS = 10;
const WIDTH = 220;
const HEIGHT = 76;
const TOP = 6;
const BAR_GAP = 4;
const COLOURS = { Human: '#87e3ff', AI: '#6debb7', 'Human + AI': '#c6afff' };

function svgElement(name, properties) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(properties)) node.setAttribute(key, value);
  return node;
}

export function createLapChart() {
  const history = createLapHistory();
  const panel = document.getElementById('lap-chart');
  const graph = panel.querySelector('svg');
  const caption = panel.querySelector('output');
  const reference = panel.querySelector('strong');
  reference.textContent = formatLapTime(LAP_BOT.seconds);
  graph.setAttribute('viewBox', `0 0 ${WIDTH} ${HEIGHT}`);
  panel.hidden = false;

  function draw() {
    const laps = history.laps;
    const recent = laps.slice(1).slice(-MAX_BARS);
    const scale = (HEIGHT - TOP) / Math.max(LAP_BOT.seconds, ...recent.map(lap => lap.seconds));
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
    const y = HEIGHT - LAP_BOT.seconds * scale;
    graph.append(svgElement('line', { x1: 0, x2: WIDTH, y1: y, y2: y, stroke: '#ffd079', 'stroke-dasharray': '5 3' }));
    const last = laps.at(-1);
    caption.textContent = last === LAP_BOT ? 'Complete a lap to compare' :
      `#${laps.length - 1} · ${last.driver} · ${formatLapTime(last.seconds)}`;
    caption.style.color = COLOURS[last.driver] ?? '';
  }
  draw();
  return {
    driving: history.driving,
    finish(seconds) {
      history.finish(seconds);
      draw();
    },
  };
}
