import assert from 'node:assert/strict';
import test from 'node:test';
import { SPEED_PROFILE_CONFIG, createSpeedProfile } from '../tools/lib/speedProfile.js';
import { SPEED_PROFILE_PLOT_CONFIG, renderSpeedProfileSvg } from '../tools/lib/speedProfilePlot.js';

const profile = createSpeedProfile(
  { lapLength: 100, curvatureAt: (s) => (s > 40 && s < 60 ? 0.02 : 0) },
  { ...SPEED_PROFILE_CONFIG, aLatMaxMps2: 8, topSpeedMps: 30, stepM: 1, lookAheadM: 20 },
);
const trace = Array.from({ length: 100 }, (_, s) => ({ s, speedMps: 10 + s / 10 }));

test('renders a standalone SVG with actual, target and curvature-limit lines', () => {
  const svg = renderSpeedProfileSvg({ profile, trace, subtitle: 'test lap' });
  assert.ok(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(svg.includes('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes(`viewBox="0 0 ${SPEED_PROFILE_PLOT_CONFIG.widthPx} ${SPEED_PROFILE_PLOT_CONFIG.heightPx}"`));
  assert.ok(svg.includes(SPEED_PROFILE_PLOT_CONFIG.labels.actual));
  assert.ok(svg.includes(SPEED_PROFILE_PLOT_CONFIG.labels.target));
  assert.ok(svg.includes(SPEED_PROFILE_PLOT_CONFIG.labels.limit));
  assert.ok(svg.includes(SPEED_PROFILE_PLOT_CONFIG.labels.xAxis));
  assert.ok(svg.includes(SPEED_PROFILE_PLOT_CONFIG.labels.yAxis));
  assert.ok(svg.includes('test lap'));
  assert.ok(svg.includes('stroke-dasharray="7 4"'));
  assert.ok(svg.includes('stroke-dasharray="2 3"'));
  assert.equal((svg.match(/<path /g) ?? []).length, 3);
  assert.ok(!svg.includes('NaN'));
  assert.ok(!svg.includes('undefined'));
});

test('without a trace it omits the actual-speed line and legend entry', () => {
  const svg = renderSpeedProfileSvg({ profile });
  assert.equal((svg.match(/<path /g) ?? []).length, 2);
  assert.ok(!svg.includes(SPEED_PROFILE_PLOT_CONFIG.labels.actual));
  assert.ok(svg.includes(SPEED_PROFILE_PLOT_CONFIG.labels.target));
});

test('escapes text content used in the SVG', () => {
  const svg = renderSpeedProfileSvg({
    profile,
    title: 'A & B <title>',
    subtitle: '"quoted" <script>',
  });
  assert.ok(svg.includes('A &amp; B &lt;title&gt;'));
  assert.ok(svg.includes('&quot;quoted&quot; &lt;script&gt;'));
  assert.ok(!svg.includes('<script>'));
});

test('invalid plot config is rejected', () => {
  assert.throws(() => renderSpeedProfileSvg({ profile, config: { ...SPEED_PROFILE_PLOT_CONFIG, widthPx: 0 } }), /widthPx/);
  assert.throws(
    () => renderSpeedProfileSvg({ profile, config: { ...SPEED_PROFILE_PLOT_CONFIG, marginsPx: { ...SPEED_PROFILE_PLOT_CONFIG.marginsPx, left: -1 } } }),
    /marginsPx.left/,
  );
});
