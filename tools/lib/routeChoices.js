/** Turns the route choices into the guide waypoints the centreline builder follows. */

/**
 * @param {number[][]} waypoints LAP_WAYPOINTS, in source units
 * @param {Record<string, { from: number, to: number, options: Record<string, number[][]> }>} places ROUTE_PLACES
 * @param {Record<string, string>} choices the option picked for each place
 * @returns {number[][]} the waypoints in travel order, with each place's chosen option in place of the waypoints between its ends
 */
export function guideWaypoints(waypoints, places, choices) {
  for (const [name, option] of Object.entries(choices)) {
    if (!places[name]) throw new Error(`Route choice "${name}" is not a place in ROUTE_PLACES`);
    if (!places[name].options[option]) throw new Error(`Route place "${name}" has no option "${option}"`);
  }
  const replaced = new Map();
  for (const [name, place] of Object.entries(places)) {
    const option = choices[name];
    if (option === undefined) throw new Error(`No route choice set for "${name}" in CENTRELINE_BUILD.routeChoices`);
    if (place.to <= place.from) throw new Error(`Route place "${name}" must have from < to`);
    replaced.set(place.from, { to: place.to, points: place.options[option] });
  }
  const guide = [];
  for (let i = 0; i < waypoints.length; i++) {
    guide.push(waypoints[i]);
    const change = replaced.get(i);
    if (change) {
      guide.push(...change.points);
      i = change.to - 1;
    }
  }
  return guide;
}
