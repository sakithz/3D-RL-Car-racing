import { SURFACE } from './surfaceTypes.js';

/**
 * Material names in the source file look like "Meshesroadroad1x0171Mtl".
 * Mesh names are anonymous ("Object_25"), so the material name is the
 * only label that says what a mesh is.
 *
 * Rules are checked in order; the first match wins. Order matters:
 * kerb ("rmbl") must be tested before road because kerb materials
 * start with "road" too.
 */
const RULES = [
  { surface: SURFACE.KERB, pattern: /rmbl/ },
  { surface: SURFACE.GUARDRAIL, pattern: /grdrl/ },
  { surface: SURFACE.BARRIER_CANDIDATE, pattern: /twall|segwide|pinewall/ },
  { surface: SURFACE.ROAD, pattern: /^road/ },
  { surface: SURFACE.GROUND, pattern: /grass|grvl|grvla|hill/ },
  { surface: SURFACE.SCENERY, pattern: /bldg|bldn|mtla|tent|fnc|fence|pine|drssign/ },
];

/** Strips the exporter prefix and suffix so rules read like the surface name. */
function normaliseMaterialName(materialName) {
  return materialName
    .toLowerCase()
    .replace(/^meshes/, '')
    .replace(/mtl$/, '');
}

/**
 * @param {string} materialName glTF material name
 * @returns {string} one of the SURFACE values
 */
export function classifySurface(materialName) {
  const name = normaliseMaterialName(materialName);
  const rule = RULES.find(({ pattern }) => pattern.test(name));
  return rule ? rule.surface : SURFACE.UNCLASSIFIED;
}
