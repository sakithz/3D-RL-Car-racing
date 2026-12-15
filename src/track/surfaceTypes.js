/** Surface categories the track meshes are sorted into. */
export const SURFACE = Object.freeze({
  ROAD: 'road',
  KERB: 'kerb',
  GUARDRAIL: 'guardrail',
  /** Walls whose role is not certain from the name alone. Needs a human decision. */
  BARRIER_CANDIDATE: 'barrier-candidate',
  GROUND: 'ground',
  SCENERY: 'scenery',
  UNCLASSIFIED: 'unclassified',
});

/** Surfaces the car can touch and that the collision file is built from. */
export const COLLISION_SURFACES = Object.freeze([
  SURFACE.ROAD,
  SURFACE.KERB,
  SURFACE.GUARDRAIL,
]);
