import assert from 'node:assert/strict';
import test from 'node:test';
import { formatAssistCounts, createHud } from '../src/ui/hud.js';
import { createLapHistory } from '../src/ui/lapHistory.js';
import { cleanChartLaps, createLapChart } from '../src/ui/lapChart.js';

function memoryStorage() {
  let value = null;
  return () => ({
    getItem: () => value,
    setItem: (_key, data) => { value = data; },
  });
}

function withDocument(t, document) {
  const previous = globalThis.document;
  globalThis.document = document;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
}

test('assist counters format as a HUD readout and update in place', (t) => {
  assert.equal(formatAssistCounts(), '0 auto-brake · 0 recoveries');
  assert.equal(formatAssistCounts({ autoBrake: 3, recoveries: 1 }), '3 auto-brake · 1 recovery');

  const elements = new Map();
  const stub = (id) => {
    if (id === 'hud-speedo' || id === 'hud-tacho') return null;
    if (!elements.has(id)) elements.set(id, { textContent: '', style: {}, hidden: false });
    return elements.get(id);
  };
  withDocument(t, { getElementById: stub });
  const hud = createHud();
  hud.update({ speedKmh: 0, gearNumber: 1, rpm: 900, autoBrakeCount: 4, recoveryCount: 2 });
  const readout = elements.get('hud-assists-value');
  assert.equal(readout.textContent, '4 auto-brake · 2 recoveries');
  assert.equal(readout.style.color, '#ffd079');
  hud.update({ speedKmh: 0, gearNumber: 1, rpm: 900 });
  assert.equal(readout.textContent, '0 auto-brake · 0 recoveries');
  assert.equal(readout.style.color, '');
});

test('laps with an intervention are stored as assisted and excluded from clean laps', () => {
  const storage = memoryStorage();
  const history = createLapHistory(storage);
  history.driving(true);
  history.finish(400, true);
  history.driving(false);
  history.finish(380, false);
  history.driving(true);
  history.finish(360);
  assert.deepEqual(history.laps, [
    { driver: 'AI', seconds: 400, assisted: true },
    { driver: 'Human', seconds: 380 },
    { driver: 'AI', seconds: 360 },
  ]);
  assert.deepEqual(history.cleanLaps, [
    { driver: 'Human', seconds: 380 },
    { driver: 'AI', seconds: 360 },
  ]);
  const reloaded = createLapHistory(storage);
  assert.deepEqual(reloaded.laps, history.laps);
  assert.deepEqual(reloaded.cleanLaps, history.cleanLaps);
  assert.deepEqual(cleanChartLaps(reloaded.laps), history.cleanLaps);
});

test('the lap chart draws clean laps only and leaves assisted laps in history', (t) => {
  const graph = {
    children: [],
    replaceChildren() { this.children = []; },
    append(child) { this.children.push(child); },
    setAttribute() {},
  };
  const caption = { textContent: '', style: {} };
  const panel = {
    hidden: true,
    querySelector(selector) {
      return selector === 'svg' ? graph : caption;
    },
  };
  const previousWindow = globalThis.window;
  globalThis.window = { localStorage: memoryStorage()() };
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  withDocument(t, {
    getElementById: (id) => (id === 'lap-chart' ? panel : null),
    createElementNS: (_namespace, name) => ({
      name,
      children: [],
      textContent: '',
      setAttribute() {},
      append(child) { this.children.push(child); },
    }),
  });
  const chart = createLapChart();
  chart.driving(true);
  chart.finish(400, false);
  chart.driving(true);
  chart.finish(300, true);
  chart.driving(false);
  chart.finish(350, false);
  const bars = graph.children.filter((node) => node.name === 'rect');
  assert.equal(bars.length, 2, 'the assisted lap is not drawn');
  assert.deepEqual(bars.map((bar) => bar.children[0].textContent), ['AI · 6:40.000', 'Human · 5:50.000']);
  const stored = createLapHistory(() => globalThis.window.localStorage);
  assert.equal(stored.laps.length, 3);
  assert.equal(stored.cleanLaps.length, 2);
});
