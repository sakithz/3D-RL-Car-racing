# Track assets

Everything the app and the physics use comes from `assets/processed/`. Nothing in
the app rescales or rotates the track: the scale and orientation are baked into the
files by `npm run track:build`.

## Units and axes

| Property | Value |
| --- | --- |
| Unit | metre |
| Up axis | +Y |
| Horizontal plane | X / Z (right-handed, seen from above: X right, Z down the page) |
| Scale | 0.174 metres per source unit, set once in `src/config.js` (`TRACK.metresPerSourceUnit`) |
| Origin | the source file's origin, scaled. It is not re-centred. |
| Node transforms | identity on every node |

The scale was chosen from the measurements in `track-measurements.json`: lap length and
height range both give about 0.174 m per unit. At that scale the road is about 9.7 m
wide, which was accepted.

## Files

| File | Size | Contents |
| --- | --- | --- |
| `track.glb` | about 6.3 MB | The full visual track: 66 meshes, WebP textures, needs `KHR_materials_specular` and `EXT_texture_webp` (both supported by Three.js `GLTFLoader`). |
| `track-collision.glb` | about 0.09 MB | Geometry only (no materials, no textures). About 3,800 triangles. Built from the manifest. |
| `track-measurements.json` | small | What the inspection tool measured on the raw model, in source units, plus the scale that was chosen. |

The raw 21 MB source model is not in git. Put it at
`assets/raw/circuit_de_spa-francorchamps_1992_layout.glb` to rebuild.

## Collision mesh groups

`track-collision.glb` has one node per surface group of each collision mesh, named
`<group>/<source node name>`, for example `road/Object_25` and `pit-lane/Object_25`.

| Group | What it is |
| --- | --- |
| `road` | The driving surface of the lap. |
| `pit-lane` | The real pit lane, its entry arc and the pit boxes, kept as a separate group. |

Which source meshes are collision and which are visual lives in
`tools/config/collisionManifest.json`. It lists all 66 meshes with a reason for each,
and the regions that cut pieces out (west and east stubs, north extension, dead-end pit
road piece, paddock) or regroup them (pit lane). Mesh names appear nowhere else.

## Start line and route choices

The start line is `TRACK.startLine` in `src/config.js`: the car spawns there facing along the lap, and s = 0 of the centreline is abeam it. It sits on the pit straight, 125 m before the La Source braking zone.

Two places on the lap can be taken either way. `ROUTE_PLACES` in `tools/lib/lapWaypoints.js` lists them, and `CENTRELINE_BUILD.routeChoices` in `tools/lib/centrelineConfig.js` picks an option for each (`busStop`: `straight` or `chicane`; `lesCombes`: `straight` or `chicane`). Change one value and run `npm run track:centreline`. `npm run track:routes` draws every option for each place in `docs/route-bus-stop.png` and `docs/route-les-combes.png` and prints its measurements.

## Rebuilding

```
npm run track:inspect   # measure the raw model, rewrite track-measurements.json
npm run track:build     # write track.glb and track-collision.glb
```

`track:build` fails if the manifest and the model disagree (a mesh missing from the
manifest, listed twice, or named by a region but not present).

## Credits

Track model by Dave Love, CC-BY 4.0:
https://sketchfab.com/3d-models/circuit-de-spa-francorchamps-1992-layout-a1223a21df954b9ebf8eb3b7c682eb99
