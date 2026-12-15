import { SURFACE } from './surfaceTypes.js';

/** Flat colours used by the debug view, chosen so each surface stands out. */
export const SURFACE_COLOURS = Object.freeze({
  [SURFACE.ROAD]: 0xe8e8e8,
  [SURFACE.KERB]: 0xffd800,
  [SURFACE.GUARDRAIL]: 0xff2a2a,
  [SURFACE.BARRIER_CANDIDATE]: 0xff8c00,
  [SURFACE.GROUND]: 0x2f6f2f,
  [SURFACE.SCENERY]: 0x4a4a78,
  [SURFACE.UNCLASSIFIED]: 0xe000e0,
});
