/** Zoomed plan view: road and off-road surfaces, with any number of candidate paths drawn as coloured lines. */

const STYLE = Object.freeze({
  pixelsPerMetre: 4,
  marginPx: 60,
  titlePx: 22,
  /** Title rows above the picture, in px: the title line and the gap under it. */
  titleRows: 2,
  fontPx: 18,
  background: '#ffffff',
  road: '#9aa0a6',
  pathWidthPx: 4,
  pathOpacity: 0.9,
  legendRowPx: 26,
  legendSwatchPx: 18,
  legendTextGapPx: 10,
  /** Triangles this far (metres) outside the picture are not drawn. */
  cullMarginM: 10,
  /** Colour of each off-road surface. Surfaces not listed here are drawn in STYLE.fallback. */
  surfaces: Object.freeze({ kerb: '#f0a202', grass: '#7fb069', gravel: '#c9a66b' }),
  fallback: '#c4c4c4',
});

/**
 * @param {object} view
 * @param {string} view.title
 * @param {number[]} view.centre [x, z] in metres, the middle of the picture
 * @param {number} view.halfSizeM half the width and height of the picture, in metres
 * @param {number[][][]} view.road road triangles in metres
 * @param {Record<string, number[][][]>} view.surfaces off-road triangles by surface name
 * @param {{ label: string, colour: string, samples: { x: number, z: number }[] }[]} view.paths
 * @returns {string} SVG document
 */
export function plotZoom({ title, centre: [cx, cz], halfSizeM, road, surfaces, paths }) {
  const k = STYLE.pixelsPerMetre;
  const m = STYLE.marginPx;
  const titleHeight = STYLE.titlePx * STYLE.titleRows;
  const originX = cx - halfSizeM;
  const originZ = cz - halfSizeM;
  const px = (x) => ((x - originX) * k + m).toFixed(1);
  const pz = (z) => ((z - originZ) * k + m + titleHeight).toFixed(1);
  const size = 2 * halfSizeM * k + 2 * m + titleHeight;
  const legendTop = size + STYLE.legendRowPx;
  const height = legendTop + paths.length * STYLE.legendRowPx + m;
  const inView = (triangle) => triangle.some((p) =>
    p[0] > originX - STYLE.cullMarginM && p[0] < originX + 2 * halfSizeM + STYLE.cullMarginM
    && p[2] > originZ - STYLE.cullMarginM && p[2] < originZ + 2 * halfSizeM + STYLE.cullMarginM);
  const fill = (triangles) => triangles.filter(inView).map((t) => 'M' + t.map((p) => `${px(p[0])},${pz(p[2])}`).join('L') + 'Z').join('');
  const polyline = (samples) => 'M' + samples.map((p) => `${px(p.x)},${pz(p.z)}`).join('L');

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size.toFixed(0)}" height="${height.toFixed(0)}" font-family="sans-serif">`,
    `<rect width="100%" height="100%" fill="${STYLE.background}"/>`,
    `<text x="${m}" y="${STYLE.titlePx + 4}" font-size="${STYLE.titlePx}" fill="#222222">${title}</text>`,
    `<path fill="${STYLE.road}" d="${fill(road)}"/>`,
  ];
  for (const [name, triangles] of Object.entries(surfaces)) {
    parts.push(`<path fill="${STYLE.surfaces[name] ?? STYLE.fallback}" d="${fill(triangles)}"/>`);
  }
  for (const { colour, samples } of paths) {
    parts.push(`<path fill="none" stroke="${colour}" stroke-opacity="${STYLE.pathOpacity}" stroke-width="${STYLE.pathWidthPx}" stroke-linejoin="round" d="${polyline(samples)}"/>`);
  }
  paths.forEach(({ label, colour }, i) => {
    const y = legendTop + i * STYLE.legendRowPx;
    parts.push(`<rect x="${m}" y="${y}" width="${STYLE.legendSwatchPx}" height="${STYLE.legendSwatchPx}" fill="${colour}"/>`);
    parts.push(`<text x="${m + STYLE.legendSwatchPx + STYLE.legendTextGapPx}" y="${y + STYLE.legendSwatchPx - 3}" font-size="${STYLE.fontPx}" fill="#222222">${label}</text>`);
  });
  return parts.join('\n') + '</svg>';
}
