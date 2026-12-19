/**
 * Renders a reference speed-profile lap as a standalone SVG: actual speed,
 * planned target speed and curvature-only corner speed limit against distance.
 */

export const SPEED_PROFILE_PLOT_CONFIG = Object.freeze({
  widthPx: 960,
  heightPx: 520,
  marginsPx: Object.freeze({ top: 92, right: 28, bottom: 56, left: 68 }),
  layout: Object.freeze({
    titleY: 26,
    subtitleY: 48,
    legendY: 74,
    legendGapPx: 180,
    legendLineLengthPx: 22,
    legendTextGapPx: 28,
    xTickLabelOffsetPx: 20,
    yTickLabelOffsetPx: 4,
    yTickLabelGapPx: 10,
    xAxisLabelBottomPx: 14,
    yAxisLabelX: 18,
    yAxisLabelOffsetPx: 14,
    axisStrokeWidthPx: 1.2,
    gridStrokeWidthPx: 1,
    titleFontWeight: 600,
  }),
  yMinMps: 0,
  yTickStepMps: 10,
  xTickStepM: 1000,
  titleFontPx: 18,
  textFontPx: 12,
  lineWidthPx: Object.freeze({ actual: 2.2, target: 1.4, limit: 1 }),
  dashes: Object.freeze({ target: '7 4', limit: '2 3' }),
  colors: Object.freeze({
    background: '#ffffff',
    text: '#18212f',
    mutedText: '#526071',
    grid: '#e4e8ee',
    axis: '#7a8696',
    actual: '#1d4ed8',
    target: '#6b7280',
    limit: '#d97706',
  }),
  labels: Object.freeze({
    xAxis: 'Distance around lap, s (m)',
    yAxis: 'Speed (m/s)',
    actual: 'Actual speed',
    target: 'Planned target speed',
    limit: 'Corner speed limit (curvature only)',
  }),
});

function escapeXml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function finitePoints(points, xKey, yKey) {
  return points.filter((point) => Number.isFinite(point[xKey]) && Number.isFinite(point[yKey]));
}

function svgPath(points, xKey, yKey, toX, toY) {
  return points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${toX(point[xKey]).toFixed(2)} ${toY(point[yKey]).toFixed(2)}`)
    .join(' ');
}

function validatePlotConfig(config) {
  const positiveKeys = [
    'widthPx', 'heightPx', 'yTickStepMps', 'xTickStepM', 'titleFontPx', 'textFontPx',
  ];
  for (const key of positiveKeys) {
    if (!Number.isFinite(config[key]) || config[key] <= 0) {
      throw new RangeError(`${key} must be positive, got ${config[key]}`);
    }
  }
  for (const side of ['top', 'right', 'bottom', 'left']) {
    if (!Number.isFinite(config.marginsPx[side]) || config.marginsPx[side] < 0) {
      throw new RangeError(`marginsPx.${side} must be non-negative, got ${config.marginsPx[side]}`);
    }
  }
  if (!Number.isFinite(config.yMinMps)) {
    throw new RangeError(`yMinMps must be finite, got ${config.yMinMps}`);
  }
}

/**
 * @param {object} options
 * @param {object} options.profile from createSpeedProfile
 * @param {Array<{ s: number, speedMps: number }>} [options.trace] recorded fixed-lap trace
 * @param {string} [options.title]
 * @param {string} [options.subtitle]
 * @param {typeof SPEED_PROFILE_PLOT_CONFIG} [options.config]
 * @returns {string} SVG document text
 */
export function renderSpeedProfileSvg({
  profile,
  trace = [],
  title = 'Spa reference driver speed profile',
  subtitle = '',
  config = SPEED_PROFILE_PLOT_CONFIG,
}) {
  validatePlotConfig(config);
  const samples = profile.sampleProfile();
  const actualTrace = trace.map((point) => ({
    s: Number.isFinite(point.distanceM) ? point.distanceM : point.s,
    speedMps: point.speedMps,
  }));
  const actual = finitePoints(actualTrace, 's', 'speedMps');
  const limitPoints = finitePoints(samples, 's', 'cornerSpeedMps');
  const targetPoints = finitePoints(samples, 's', 'targetSpeedMps');

  const maxDataSpeed = Math.max(
    config.yMinMps,
    ...limitPoints.map((point) => point.cornerSpeedMps),
    ...targetPoints.map((point) => point.targetSpeedMps),
    ...actual.map((point) => point.speedMps),
  );
  const yMax = Math.ceil(maxDataSpeed / config.yTickStepMps) * config.yTickStepMps;
  const xMax = profile.lapLength;
  const { widthPx, heightPx, marginsPx, colors, labels, layout } = config;
  const plotLeft = marginsPx.left;
  const plotTop = marginsPx.top;
  const plotWidth = widthPx - marginsPx.left - marginsPx.right;
  const plotHeight = heightPx - marginsPx.top - marginsPx.bottom;
  const xScale = (value) => plotLeft + (value / xMax) * plotWidth;
  const yScale = (value) => plotTop + (1 - (value - config.yMinMps) / (yMax - config.yMinMps)) * plotHeight;
  const plotRight = plotLeft + plotWidth;
  const plotBottom = plotTop + plotHeight;

  const xTicks = [];
  for (let value = 0; value <= xMax; value += config.xTickStepM) xTicks.push(value);
  const yTicks = [];
  for (let value = config.yMinMps; value <= yMax + config.yTickStepMps * 1e-9; value += config.yTickStepMps) {
    yTicks.push(value);
  }

  const gridLines = [
    ...xTicks.map((value) => {
      const x = xScale(value).toFixed(2);
      return `<line x1="${x}" y1="${plotTop}" x2="${x}" y2="${plotBottom.toFixed(2)}" stroke="${colors.grid}" stroke-width="${layout.gridStrokeWidthPx}"/>`;
    }),
    ...yTicks.map((value) => {
      const y = yScale(value).toFixed(2);
      return `<line x1="${plotLeft}" y1="${y}" x2="${plotRight.toFixed(2)}" y2="${y}" stroke="${colors.grid}" stroke-width="${layout.gridStrokeWidthPx}"/>`;
    }),
  ].join('\n    ');

  const xLabels = xTicks.map((value) => {
    const x = xScale(value).toFixed(2);
    return `<text x="${x}" y="${(plotBottom + layout.xTickLabelOffsetPx).toFixed(2)}" text-anchor="middle" font-size="${config.textFontPx}" fill="${colors.mutedText}">${value}</text>`;
  }).join('\n    ');
  const yLabels = yTicks.map((value) => {
    const y = yScale(value).toFixed(2);
    return `<text x="${(plotLeft - layout.yTickLabelGapPx).toFixed(2)}" y="${(Number(y) + layout.yTickLabelOffsetPx).toFixed(2)}" text-anchor="end" font-size="${config.textFontPx}" fill="${colors.mutedText}">${value}</text>`;
  }).join('\n    ');

  const limitPath = svgPath(limitPoints, 's', 'cornerSpeedMps', xScale, yScale);
  const targetPath = svgPath(targetPoints, 's', 'targetSpeedMps', xScale, yScale);
  const actualPath = actual.length ? svgPath(actual, 's', 'speedMps', xScale, yScale) : null;

  const legendItems = [
    ...(actualPath ? [{ label: labels.actual, color: colors.actual, width: config.lineWidthPx.actual, dash: '' }] : []),
    { label: labels.target, color: colors.target, width: config.lineWidthPx.target, dash: config.dashes.target },
    { label: labels.limit, color: colors.limit, width: config.lineWidthPx.limit, dash: config.dashes.limit },
  ];
  let legendX = plotLeft;
  const legend = legendItems.map((item) => {
    const entry = `<line x1="${legendX}" y1="${layout.legendY - layout.yTickLabelOffsetPx}" x2="${(legendX + layout.legendLineLengthPx).toFixed(2)}" y2="${layout.legendY - layout.yTickLabelOffsetPx}" stroke="${item.color}" stroke-width="${item.width}"${item.dash ? ` stroke-dasharray="${item.dash}"` : ''}/><text x="${(legendX + layout.legendTextGapPx).toFixed(2)}" y="${layout.legendY}" font-size="${config.textFontPx}" fill="${colors.mutedText}">${escapeXml(item.label)}</text>`;
    legendX += layout.legendGapPx;
    return entry;
  }).join('\n    ');

  const subtitleText = subtitle
    ? `<text x="${plotLeft}" y="${layout.subtitleY}" font-size="${config.textFontPx}" fill="${colors.mutedText}">${escapeXml(subtitle)}</text>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}" role="img" aria-label="${escapeXml(title)}">
  <defs>
    <clipPath id="plot-clip">
      <rect x="${plotLeft}" y="${plotTop}" width="${plotWidth}" height="${plotHeight}"/>
    </clipPath>
  </defs>
  <rect x="0" y="0" width="${widthPx}" height="${heightPx}" fill="${colors.background}"/>
  <text x="${plotLeft}" y="${layout.titleY}" font-size="${config.titleFontPx}" font-weight="${layout.titleFontWeight}" fill="${colors.text}">${escapeXml(title)}</text>
  ${subtitleText}
  <g>
    ${legend}
  </g>
  <g clip-path="url(#plot-clip)">
    ${gridLines}
    <path d="${limitPath}" fill="none" stroke="${colors.limit}" stroke-width="${config.lineWidthPx.limit}" stroke-dasharray="${config.dashes.limit}" stroke-linejoin="round"/>
    <path d="${targetPath}" fill="none" stroke="${colors.target}" stroke-width="${config.lineWidthPx.target}" stroke-dasharray="${config.dashes.target}" stroke-linejoin="round"/>
    ${actualPath ? `<path d="${actualPath}" fill="none" stroke="${colors.actual}" stroke-width="${config.lineWidthPx.actual}" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
  </g>
  <g>
    <line x1="${plotLeft}" y1="${plotTop}" x2="${plotLeft}" y2="${plotBottom}" stroke="${colors.axis}" stroke-width="${layout.axisStrokeWidthPx}"/>
    <line x1="${plotLeft}" y1="${plotBottom}" x2="${plotRight}" y2="${plotBottom}" stroke="${colors.axis}" stroke-width="${layout.axisStrokeWidthPx}"/>
    ${xLabels}
    ${yLabels}
    <text x="${(plotLeft + plotWidth / 2).toFixed(2)}" y="${heightPx - layout.xAxisLabelBottomPx}" text-anchor="middle" font-size="${config.textFontPx}" fill="${colors.text}">${escapeXml(labels.xAxis)}</text>
    <text x="${layout.yAxisLabelX}" y="${(plotTop + plotHeight / 2).toFixed(2)}" text-anchor="middle" transform="rotate(-90 ${layout.yAxisLabelX} ${(plotTop + plotHeight / 2).toFixed(2)})" font-size="${config.textFontPx}" fill="${colors.text}">${escapeXml(labels.yAxis)}</text>
  </g>
</svg>
`;
}
