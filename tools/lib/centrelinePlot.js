/** Plan-view picture of the road and its centreline, as an SVG string. */

const STYLE = Object.freeze({
  pixelsPerMetre: 1.1,
  marginPx: 70,
  background: '#ffffff',
  road: '#9aa0a6',
  centreline: '#d7263d',
  centrelineWidthPx: 1.6,
  review: Object.freeze({ narrow: '#f28c28', wide: '#1b6ef3', widthPx: 5, opacity: 0.45 }),
  label: Object.freeze({ everyM: 500, fontPx: 13, colour: '#333333', dotRadiusPx: 3 }),
  start: Object.freeze({ colour: '#0a9d48', radiusPx: 13, strokePx: 3.5, arrowM: 60 }),
});

export function plotCentreline(triangles, centreline, report) {
  const { samples, lapLength } = centreline;
  const xs = triangles.flatMap((t) => t.map((p) => p[0]));
  const zs = triangles.flatMap((t) => t.map((p) => p[2]));
  const minX = xs.reduce((a, b) => Math.min(a, b));
  const minZ = zs.reduce((a, b) => Math.min(a, b));
  const k = STYLE.pixelsPerMetre;
  const m = STYLE.marginPx;
  const width = Math.ceil((xs.reduce((a, b) => Math.max(a, b)) - minX) * k + 2 * m);
  const height = Math.ceil((zs.reduce((a, b) => Math.max(a, b)) - minZ) * k + 2 * m);
  const px = (x) => ((x - minX) * k + m).toFixed(1);
  const pz = (z) => ((z - minZ) * k + m).toFixed(1);
  const line = (points) => 'M' + points.map((p) => `${px(p.x)},${pz(p.z)}`).join('L');

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="sans-serif">`,
    `<rect width="100%" height="100%" fill="${STYLE.background}"/>`,
    `<path fill="${STYLE.road}" d="${triangles.map((t) => 'M' + t.map((p) => `${px(p[0])},${pz(p[2])}`).join('L') + 'Z').join('')}"/>`,
  ];
  for (const kind of ['narrow', 'wide']) {
    for (const { fromS, toS } of report[kind]) {
      const inside = (s) => (fromS <= toS ? s >= fromS && s <= toS : s >= fromS || s <= toS);
      const run = samples.filter((p) => inside(p.s));
      if (fromS > toS) run.sort((a, b) => ((a.s - fromS + lapLength) % lapLength) - ((b.s - fromS + lapLength) % lapLength));
      parts.push(`<path fill="none" stroke="${STYLE.review[kind]}" stroke-opacity="${STYLE.review.opacity}" stroke-width="${STYLE.review.widthPx}" stroke-linecap="round" d="${line(run)}"/>`);
    }
  }
  parts.push(`<path fill="none" stroke="${STYLE.centreline}" stroke-width="${STYLE.centrelineWidthPx}" d="${line(samples)}Z"/>`);
  for (let s = STYLE.label.everyM; s < lapLength; s += STYLE.label.everyM) {
    const p = samples[Math.round((s / lapLength) * samples.length) % samples.length];
    parts.push(`<circle cx="${px(p.x)}" cy="${pz(p.z)}" r="${STYLE.label.dotRadiusPx}" fill="${STYLE.label.colour}"/>`);
    parts.push(`<text x="${+px(p.x) + 8}" y="${+pz(p.z) - 6}" font-size="${STYLE.label.fontPx}" fill="${STYLE.label.colour}">${s}</text>`);
  }
  const [start] = samples;
  const tip = { x: start.x + Math.sin(start.headingRad) * STYLE.start.arrowM, z: start.z + Math.cos(start.headingRad) * STYLE.start.arrowM };
  parts.push(`<circle cx="${px(start.x)}" cy="${pz(start.z)}" r="${STYLE.start.radiusPx}" fill="none" stroke="${STYLE.start.colour}" stroke-width="${STYLE.start.strokePx}"/>`);
  parts.push(`<path stroke="${STYLE.start.colour}" stroke-width="${STYLE.start.strokePx}" d="${line([start, tip])}"/>`);
  parts.push(`<circle cx="${px(tip.x)}" cy="${pz(tip.z)}" r="${STYLE.label.dotRadiusPx + 2}" fill="${STYLE.start.colour}"/>`);
  parts.push(`<text x="${+px(start.x) + 22}" y="${+pz(start.z) + 5}" font-size="${STYLE.label.fontPx + 3}" font-weight="bold" fill="${STYLE.start.colour}">s = 0 (spawn)</text>`);
  parts.push(`<text x="12" y="22" font-size="${STYLE.label.fontPx + 2}" fill="${STYLE.label.colour}">Spa centreline, ${lapLength.toFixed(1)} m. Red: centreline. Orange: under 6 m wide. Blue: over 16 m wide. Numbers: s in metres.</text>`);
  return parts.join('\n') + '</svg>';
}
