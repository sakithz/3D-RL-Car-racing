# Collision mesh

`assets/processed/track-collision.glb` is the physics surface of the Spa track. It is built from the raw model by `npm run track:build`, following the rules in `tools/config/collisionManifest.json`. Everything here is in metres, Y up.

## What counts

| Group | Triangles | What it is |
| --- | --- | --- |
| `road` | 3,559 | Driving surface: the base road and the overlay and junction pieces, plus the seam skirts described below. |
| `pit-lane` | 406 | The pit lane with its entry arc and pit boxes. Kept as its own group, so it can be checked and treated separately. |
| `wall` | 16,029 | All boundary walls: guardrail (`grdrl`), wide walls (`segwide`), tyre walls (`twall`) and tree line (`pinewall`). Solid for the car, not road. |

Total: 31,617 triangles. The v0 file had 3,773.

### Walls

Every barrier mesh is collision, with no near-road cutoff:

- `grdrl` (guardrail): 9,097 triangles kept, including sections more than 10 m from the road from the earlier rule.
- `twall` (tyre walls): 5,778 triangles kept.
- `segwide` (wide wall segments): 333 triangles kept (`Object_5` 270, `Object_6` 63).
- `pinewall` (tree line): 821 triangles kept as the outer map boundary.

Region exclusions still remove wall triangles inside cut regions. The old 10 m guardrail rule and visual-only walls were removed so the car cannot pass through a visible barrier or drive out of the map. Polygon `group` regions (the pit lane) only regroup road meshes; they must not turn wall triangles into drivable surface.

### Lamp posts

The 179 lamp posts along Spa are not part of the GLB collision file. `addSpa` and `addPlane` add a rigid body and cuboid collider for each post shaft from `assets/processed/road-lamps.json` (via `src/track/roadLamps.js` and `src/physics/lampSystem.js`), matching its position, yaw and cross-section. The collider covers the exposed 8 m shaft; the visual shaft extends 2 m below the base for slopes. The elevated arms and bulbs remain visual only. Wheel ground rays only sample the surface map, so the chassis hits a post while the suspension rays cannot climb it. Posts count as walls for impact detection and damage. Light impacts lower post health and lean the post; when health reaches zero the body switches to dynamic and falls under gravity. Broken posts stay in the world and their lights go dark.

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

Pieces are keyed by source mesh **and** surface group, so the road and pit-lane parts of one mesh are bridged to each other too. (Before this fix, a seam between them was skipped.)

**Wedges on the racing line.** A seam end with no partner in range is closed when it is within 3 m of the lap path (`tools/lib/lapPath.js`): the bridge joins it to the nearest opposing edge of another piece, if that edge is within 3 m at both ends and within 6 cm in height.

Strips outside those limits are not filled. Wider than 0.5 m is treated as the real edge of the road. A height step of more than 6 cm is reported as a step (see below).

**Result:** 102 seams filled (955.9 m of seam edge), 2 wedges closed on the racing line, 4 height steps not filled, 91 seam ends unresolved.

## Racing-line check

Checked for every remaining gap run and height step within 3 m of the lap path (the 43 `LAP_WAYPOINTS`, closed, densified to 0.25 m).

- **Height steps over 6 cm:** none within 3 m. The four are 4.8 m to 23 m from the lap path.
- **Gap holes (uncovered stretch with road on both sides, 1 cm to 0.5 m):** two remain within 3 m.
  - (669.2, 62.7, -902.4): 45 cm, pit area. It is the seam between the pit-lane and road groups of one mesh. No opposing boundary edge is within 3 m, so it cannot be closed by a wedge. Needs a geometry decision (pit area, out of scope).
  - (851.0, 35.0, -411.5): 15.5 cm, on the main circuit. It is a kerb-height step of 18 cm. The nearest opposing edge is 3.7 m away, beyond the 3 m reach. Filling it would be a ramp, which we decided not to do for kerbs.
- **Unresolved seam ends within 3 m:** 11. Their holes were measured: nine have no uncovered stretch between road (the end is an outer road edge), and the two above are the only holes.
- **Gap runs (table below) within 3 m:** the seam-run tool still reports runs at (771.6, 348.6) and (666.1, -820.7). Direct probes show road across both, so they are not holes.

**Expected answer was zero.** It is not zero: two small holes remain within 3 m (one in the pit area, one a kerb step). Both are listed as known issues.

## Known issues

These are not fixed. They need a decision.

1. **Gap runs: 49 unique, 354.5 m, 3 to 50 cm wide.** Full list below. **43 runs (322 m) are in the pit area** (x 640 to 860 m, z -580 to -960 m), which is **out of scope**: pit stops are not part of this work. A ramp was rejected as a fix because it would distort the kerbs. Options for later: (a) short flat strips at the lower level, which keep kerbs as steps; (b) model the pit boxes properly. **6 runs (32 m) are on the main circuit** (around (494, 958), (772, 349), and (840, -380 to -410)). They are not pit area and are not yet assessed. Within 3 m of the lap path: two, at (772, 349), a road edge and not a hole, and at (666, -821), in the pit area. The 2 holes in the racing-line check above are part of this list too.
2. **Height steps.** Four seams step by more than 6 cm, at about (678, -638), (677, -629), (772, -766) and (767, -775) in metres. The largest is about 12 cm. Pit-lane kerbs elsewhere are about 22 cm. They are not filled; a car sees them as small bumps.
3. **Pit box separators.** The thin dark lines across the pit-box area on the plan are gaps between box pieces, about 15 to 30 cm wide. They are beside the driving lane, not on it.
4. **The overlay pieces (`rold`, `road3x`) do not stack on the base road.** This was checked by triangle centre: no triangle sits on another at the same height. They sit beside it, so the seam between them is one of the gaps above.
5. **Start line.** `TRACK.startLine` in `src/config.js` is the only start-line constant. It is the car's spawn point, on the pit straight 125 m before the La Source braking zone, and s = 0 of `assets/processed/centreline.json` is abeam it. The model has no start-line marking, so the point was chosen from the centreline and is documented beside the constant.
6. **Hairpin.** The apex, at waypoint 33, is now the north-most road point in that area. The former spur drop point lands there too.
7. **Drop points: 47.** One is on the pit-lane driving line, at (670.1, 59.4, -817.6), beside the pit-lane seams around x 666 m, so a gap there shows up in the results.

## How to re-run

- Rebuild the collision file (and the visual file, which does not change): `npm run track:build`. It needs the raw model at `assets/raw/`, which is not in git. The build prints the group counts, the removed counts, the walls kept and the seams filled.
- Run the tests: `npm test`. The collision tests are `tests/collision.test.js` (drops, fast box, tunnelling), `tests/surfaceQuery.test.js` and `tests/collisionBuild.test.js` (build modules). All run in Node in a few seconds. CI runs them before the build.
- See the drops and the fast box in the browser: open `?collisiontest`. It shows the results table, a red marker on each failed drop, and the collision mesh (press C).
- Check the plan: `tools/lib/` has no renderer; the plan views used for this document were made with a scratch script outside the repo.

## Changes to the physics code

- `addSpa` (in `src/physics/carSurfaces.js`) creates colliders for every `wall` mesh as well as `road` and `pit-lane`. Walls are not added to the ground-surface map, so the ground ray ignores them. `buildCollisionDocument` / `regionRules.js` keep every barrier mesh in the `wall` group, including when it overlaps the pit-lane polygon.
- Road trimeshes use `FIX_INTERNAL_EDGES`. Before it, the 80 m/s box caught on 3 of 12 seams. After it, 0 of 12.
- The fast-box runs are chosen to stay at least 1.5 m clear of every guardrail. Two runs first failed against guardrails, not seams (the box hit a guardrail, which is correct). Those joins are skipped. The check on the surface itself is unchanged.

## Off-road ground

**Status: on main.**

- **Groups.** Terrain and kerbs are group `offroad`, one surface per node: `offroad/grass/…`, `offroad/gravel/…`, `offroad/kerb/…`. Grass is the hill and grass meshes. Gravel is the gravel terrain and the run-off strips (`gbrmgbrmbx`, assumed to be gravel, to check). Kerb is the rumble strips. Road and pit lane are `asphalt`; walls are `wall`.
- **Size.** Limited to 120 m (plan distance from the drivable road) by the existing near-road rule, so the car can drive on the grass without falling through it. Kept 11,615 of 11,652 source triangles. A 15 m limit was tried first and removed: it cut the terrain into a cliff, and the car flew off it and fell to the catch-all. No simplification: a decimator would need a new dependency.
- **Triangles and size.** Before: 11,885 collision triangles, file 263,020 bytes. After: 21,813, file 546,636 bytes (grass 8,267, gravel 1,621, kerb 1,727 off-road). Road 3,567, pit lane 406 and walls 7,912 are unchanged. The visual `track.glb` is unchanged.
- **Surface lookup.** `addSpa` returns `groundSurfaces`, a map from collider handle to surface. It is the same mechanism the ground ray already used (the `roads` set), now holding every ground surface. The spawn ray accepts asphalt only.
- **Grip.** `GRIP` in `src/config.js`: asphalt 1, kerb 0.9, grass 0.5, gravel 0.35. Placeholders for the car owner. The car code only reads the table.
- **Catch-all.** An invisible cuboid under the whole track, reaching 50 m beyond its bounding box, with its top 5 m below the lowest collision vertex.
- **Invisible edge barriers.** Spa builds 783 fixed cuboid colliders and zero barrier triangles. They sit just outside exposed terrain edges and holes, wherever a probe 1.5 m outward from the edge finds no ground. Each cuboid is 0.5 m deep and extends from 1 m below its edge midpoint to 3 m above it. The collider centres span X −652.10 to 1053.52 m, Y 10.74 to 109.41 m and Z −1086.82 to 1233.25 m. They share the guardrails' Rapier collision groups and register as wall surfaces.
- **Respawn rule.** `src/track/respawnRule.js`: `isLost` (below the catch-all, resting on the catch-all, or more than 120 m from the road). Airborne over the road or grass is not lost. `respawnIfLost(tracker, car)` calls the tracker's own `resetToLastCheckpoint()`. The limits are in `SAFETY`; a test checks that the off-road limit in the manifest matches.
- **Tests.** `tests/offroad.test.js` (11 tests): surface names, grip table, manifest limit, respawn rule, at least 20 off-road drops (24, grass and gravel), balls and boxes on all 24 do not fall through (24/24 each), six flat 60 m/s grass runs (all pass, clearance 13 to 15 cm, slowest 49.8 m/s), and a ball on road, kerb and grass reports the right surface.

**Recovery check (resolved, then corrected).** A first version also recovered a car with no ground under it, which sent a car that had just left the road back to the start. It is now lost only when resting on the catch-all, below it, or beyond the limit. Also fixed: the safe-pose update assumed a ground hit.

**Recovery check.** `src/physics/drivingPhysics.js` now recovers the car when `isLost` says so: below the catch-all, with no ground surface under it (which includes resting on the catch-all), or more than `SAFETY.maxRoadDistanceMetres` (15 m) from the road. Driving on grass does not recover. The catch-all is not in the ground-surface map, so it never counts as ground.

**Racing-line re-check with grass.** Including the off-road meshes, the 851 hole still measures 29.5 cm around (851.0, -411.5). It is a kerb-height step, not grass-covered. The pit hole at (669.2, -902.4) is still 45 cm.

## Remaining gap list

Unique runs from the final build, merged across both directions. The 6 rows outside the pit box are marked with a `*`. Everything else is pit area, out of scope.

| # | x (m) | z (m) | height (m) | width (cm) | length (m) | joins |
|---|---|---|---|---|---|---|
| 1 | 656.8 | -941.7 | 63.41 | 48 | 2.8 | road/Object_23 / road/Object_33 |
| 2 | 656.8 | -938.9 | 63.39 | 50 | 0.8 | road/Object_23 / road/Object_33 |
| 3 | 653.2 | -908.1 | 62.74 | 25 | 0.5 | road/Object_32 / road/Object_33 |
| 4 | 691.6 | -878.0 | 61.69 | 22 | 12.0 | pit-lane/Object_32 / pit-lane/Object_33 |
| 5 | 676.1 | -877.9 | 61.69 | 6 | 3.5 | pit-lane/Object_32 / pit-lane/Object_34 |
| 6 | 679.4 | -877.8 | 61.69 | 6 | 3.5 | pit-lane/Object_32 / pit-lane/Object_34 |
| 7 | 679.6 | -877.8 | 61.69 | 22 | 12.0 | pit-lane/Object_32 / pit-lane/Object_33 |
| 8 | 676.1 | -877.6 | 61.68 | 49 | 6.0 | pit-lane/Object_25 / pit-lane/Object_34 |
| 9 | 675.6 | -871.8 | 61.43 | 49 | 6.2 | pit-lane/Object_25 / pit-lane/Object_34 |
| 10 | 666.1 | -820.7 | 59.45 | 14 | 9.8 | road/Object_32 / road/Object_33 |
| 11 | 762.4 | -782.5 | 54.62 | 15 | 2.2 | road/Object_25 / road/Object_32 |
| 12 | 763.6 | -780.9 | 54.49 | 15 | 2.5 | road/Object_25 / road/Object_32 |
| 13 | 770.9 | -768.5 | 53.58 | 15 | 2.5 | road/Object_25 / road/Object_32 |
| 14 | 776.7 | -758.0 | 52.90 | 15 | 9.8 | road/Object_25 / road/Object_32 |
| 15 | 784.8 | -740.8 | 51.76 | 12 | 9.5 | road/Object_25 / road/Object_32 |
| 16 | 788.4 | -732.3 | 51.19 | 3 | 9.5 | road/Object_25 / road/Object_32 |
| 17 | 792.3 | -723.3 | 50.62 | 6 | 10.0 | road/Object_25 / road/Object_32 |
| 18 | 665.0 | -722.6 | 56.64 | 15 | 8.5 | road/Object_32 / road/Object_33 |
| 19 | 674.9 | -718.4 | 56.48 | 48 | 4.8 | pit-lane/Object_25 / pit-lane/Object_34 |
| 20 | 795.8 | -714.5 | 50.08 | 8 | 9.5 | road/Object_25 / road/Object_32 |
| 21 | 664.8 | -714.1 | 56.18 | 15 | 8.8 | road/Object_32 / road/Object_33 |
| 22 | 675.4 | -713.8 | 56.32 | 48 | 4.8 | pit-lane/Object_25 / pit-lane/Object_34 |
| 23 | 799.3 | -705.5 | 49.57 | 10 | 9.8 | road/Object_25 / road/Object_32 |
| 24 | 679.8 | -696.6 | 55.93 | 27 | 14.5 | pit-lane/Object_24 / pit-lane/Object_33 |
| 25 | 694.3 | -696.6 | 55.93 | 26 | 14.5 | pit-lane/Object_24 / pit-lane/Object_33 |
| 26 | 802.1 | -696.4 | 49.10 | 5 | 9.5 | road/Object_25 / road/Object_32 |
| 27 | 804.9 | -687.2 | 48.64 | 9 | 9.8 | road/Object_25 / road/Object_32 |
| 28 | 807.4 | -678.1 | 48.17 | 5 | 9.5 | road/Object_25 / road/Object_32 |
| 29 | 809.7 | -668.8 | 47.66 | 11 | 9.8 | road/Object_25 / road/Object_32 |
| 30 | 811.7 | -659.6 | 47.11 | 8 | 9.5 | road/Object_25 / road/Object_32 |
| 31 | 813.4 | -650.1 | 46.57 | 6 | 9.8 | road/Object_25 / road/Object_32 |
| 32 | 679.0 | -647.6 | 53.95 | 15 | 9.2 | pit-lane/Object_24 / pit-lane/Object_33 |
| 33 | 814.8 | -640.7 | 46.06 | 11 | 9.8 | road/Object_25 / road/Object_32 |
| 34 | 678.3 | -638.5 | 53.58 | 15 | 2.5 | pit-lane/Object_24 / pit-lane/Object_33 |
| 35 | 678.1 | -636.2 | 53.45 | 15 | 2.2 | pit-lane/Object_24 / pit-lane/Object_33 |
| 36 | 816.2 | -631.3 | 45.60 | 12 | 9.8 | road/Object_25 / road/Object_32 |
| 37 | 663.7 | -628.9 | 53.14 | 14 | 10.0 | pit-lane/Object_25 / road/Object_32 |
| 38 | 817.3 | -621.9 | 45.20 | 3 | 9.5 | road/Object_25 / road/Object_32 |
| 39 | 676.0 | -621.2 | 52.79 | 30 | 2.5 | pit-lane/Object_24 / pit-lane/Object_33 |
| 40 | 676.1 | -619.2 | 52.70 | 30 | 2.2 | pit-lane/Object_24 / pit-lane/Object_33 |
| 41 | 663.8 | -619.1 | 52.69 | 14 | 10.0 | pit-lane/Object_25 / road/Object_32 |
| 42 | 647.4 | -618.3 | 52.70 | 16 | 9.5 | road/Object_25 / road/Object_32 |
| 43 | 647.3 | -609.3 | 52.30 | 16 | 9.2 | road/Object_25 / road/Object_32 |
| 44* | 839.8 | -410.3 | 35.03 | 12 | 9.8 | road/Object_25 / road/Object_32 |
| 45* | 840.4 | -403.4 | 34.68 | 3 | 7.0 | road/Object_25 / road/Object_32 |
| 46* | 842.1 | -389.6 | 34.02 | 6 | 7.0 | road/Object_25 / road/Object_32 |
| 47* | 843.1 | -382.7 | 33.69 | 8 | 7.0 | road/Object_25 / road/Object_32 |
| 48* | 771.6 | 348.6 | 75.46 | 30 | 0.5 | road/Object_22 / road/Object_32 |
| 49* | 494.3 | 957.9 | 106.30 | 46 | 1.0 | road/Object_25 / road/Object_32 |

