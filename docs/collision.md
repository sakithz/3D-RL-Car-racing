# Collision mesh

`assets/processed/track-collision.glb` is the physics surface of the Spa track. It is built from the raw model by `npm run track:build`, following the rules in `tools/config/collisionManifest.json`. Everything here is in metres, Y up.

## What counts

| Group | Triangles | What it is |
| --- | --- | --- |
| `road` | 3,559 | Driving surface: the base road and the overlay and junction pieces, plus the seam skirts described below. |
| `pit-lane` | 406 | The pit lane with its entry arc and pit boxes. Kept as its own group, so it can be checked and treated separately. |
| `wall` | 7,912 | Guardrail (`grdrl`) within 10 m of the drivable road. Solid for the car, not road. |

Total: 11,877 triangles. The v0 file had 3,773.

### Walls

The rule, from the decision on Task D:

- `grdrl` (guardrail) is collision when its triangle centre is within **10 m** of the drivable road (road or pit lane, plan distance). Otherwise it stays visual.
- `twall` (tall wall) and `segwide` (wide segments) stay visual.
- `pinewall` (tree line) stays visual.

Counts, from the build: `grdrl` has 9,140 triangles. 7,912 are kept (the first measurement, on the road before the spur cut, gave 7,820; the difference is the pit lane, which now counts as road). 1,228 stay visual. `twall` (5,852) and `segwide` (372) remain visual.

## What is excluded, and why

Regions are applied to the triangle centre, in source units. Removed counts are from the last build.

| Region | Triangles removed | Reason |
| --- | --- | --- |
| `north-extension` | 29 | Public road north of the hairpin, cut square at the terrain edge. Not part of the lap. |
| `north-spur` | 27 | Dead-end spur north of the lap apex (waypoint 33). About 45 m long, ending in a sharp wedge. 21 triangles are the wedge; 6 are the tip of the overlay beside it. The cut is at source z -5510, north of the apex at -5500, so the apex road stays. |
| `west-stub` | 16 | Straight road leaving the circuit to the west, cut at the terrain edge. |
| `east-stub` | 7 | Short straight leaving the main straight to the east, cut at the terrain edge. |
| `dead-end-roadpit` | 19 | Road piece at the bottom right that runs to a dead end. |
| `paddock-main`, `paddock-south` | 23, 39 | Paved paddock areas beside the main straight. |

## Seams between pieces

The road is made of separately modelled pieces that meet along seams. Where two pieces leave a thin uncovered strip between them, a fast object can drop through.

**Bridging rule.** For each edge on the drivable surface that has no neighbour, the build walks outward in 5 mm steps until it reaches another piece. A strip is filled with two skirt triangles when:

- it is between **2 cm and 0.5 m** wide;
- the two sides are within **6 cm** of each other in height (a ramp);
- the other side is a different piece, and the strip is filled once, from the lower-index piece.

Strips outside those limits are not filled. Wider than 0.5 m is treated as the real edge of the road. A height step of more than 6 cm is reported as a step (see below).

**Result:** 100 seams filled, 936.7 m of seam edge, 200 skirt triangles.

## Known issues

These are not fixed. They need a decision.

1. **58 gap runs, 398 m, still wider than 2 cm.** Most are 10 to 50 cm wide, and most are in the pit area (x 650 to 850 m, z -600 to -950 m). They are where the pit boxes meet the pit lane, plus two isolated spots at (500, 950) and (750, 350). The cause is one of two things: a height step of more than 6 cm across the strip, or a seam end with nothing to meet (90 such ends, `unresolved` in the build report). Options: (a) bridge them as steep ramps, which closes the holes but makes a 22 cm kerb a 24° slope; (b) fill them with a short flat strip at the lower level, which keeps kerbs as steps; (c) model the pit boxes properly. Needs a decision.
2. **Height steps.** Four seams step by more than 6 cm, at about (678, -638), (677, -629), (772, -766) and (767, -775) in metres. The largest is about 12 cm. Pit-lane kerbs elsewhere are about 22 cm. They are not filled; a car sees them as small bumps.
3. **Pit box separators.** The thin dark lines across the pit-box area on the plan are gaps between box pieces, about 15 to 30 cm wide. They are beside the driving lane, not on it.
4. **The overlay pieces (`rold`, `road3x`) do not stack on the base road.** This was checked by triangle centre: no triangle sits on another at the same height. They sit beside it, so the seam between them is one of the gaps above.
5. **Start line is unconfirmed.** The position in `src/config.js` (`TRACK.startLineSource`) is a guess beside the pit-box meshes. Owned by the checkpoints work.
6. **Hairpin.** The apex, at waypoint 33, is now the north-most road point in that area. The former spur drop point lands there too, so there are 46 drop points, not 47.

## How to re-run

- Rebuild the collision file (and the visual file, which does not change): `npm run track:build`. It needs the raw model at `assets/raw/`, which is not in git. The build prints the group counts, the removed counts, the walls kept and the seams filled.
- Run the tests: `npm test`. The collision tests are `tests/collision.test.js` (drops, fast box, tunnelling), `tests/surfaceQuery.test.js` and `tests/collisionBuild.test.js` (build modules). All run in Node in a few seconds. CI runs them before the build.
- See the drops and the fast box in the browser: open `?collisiontest`. It shows the results table, a red marker on each failed drop, and the collision mesh (press C).
- Check the plan: `tools/lib/` has no renderer; the plan views used for this document were made with a scratch script outside the repo.

## Changes to the physics code

- `addSpa` (in `src/physics/carSurfaces.js`) now creates colliders for `wall` as well as `road` and `pit-lane`. Walls are not added to the road set, so the ground ray ignores them.
- Road trimeshes use `FIX_INTERNAL_EDGES`. Before it, the 80 m/s box caught on 3 of 12 seams. After it, 0 of 12.
- The fast-box runs are chosen to stay at least 1.5 m clear of every guardrail. Two runs first failed against guardrails, not seams (the box hit a guardrail, which is correct). Those joins are skipped. The check on the surface itself is unchanged.
