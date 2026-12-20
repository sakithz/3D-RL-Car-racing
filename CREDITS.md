# Credits

This file lists the third-party assets used by the game and their required attribution.
The licence audit, including the music and generated audio, is in
[docs/licences.md](docs/licences.md).

## Track

**"Circuit de Spa-Francorchamps 1992 layout"** by **Dave Love**.

- Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Source: [Sketchfab](https://sketchfab.com/3d-models/circuit-de-spa-francorchamps-1992-layout-a1223a21df954b9ebf8eb3b7c682eb99)
- Author page: [Sketchfab / Tyler_Dave](https://sketchfab.com/Tyler_Dave)
- Changes: scaled to 0.174 metres per source unit, split into a visual model and a
  collision model, converted to WebP textures, meshopt-compressed for the web, and
  used to build the centreline and checkpoints. See
  [docs/track-assets.md](docs/track-assets.md).

## Cars

### 2023 Porsche 911 GT3 RS

- Author: **Res1n** ([Sketchfab](https://sketchfab.com/Res1n))
- Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Source: [Sketchfab](https://sketchfab.com/3d-models/2023-porsche-911-gt3-rs-4318ed7d70544b01bdd9dfaadfcd063a)
- Changes: flattened, transforms baked, wheels grouped by corner, window material
  adjusted, and a meshopt/WebP web copy generated. The embedded model metadata
  retains the original author, licence and source.

### Mercedes-Benz G63 AMG BRABUS G700 (The Rocket)

- Author: **Echoo** ([Sketchfab](https://sketchfab.com/echoo.))
- Licence: [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/)
- Source: [Sketchfab](https://sketchfab.com/3d-models/mercedes-benz-g63-amg-brabus-g700-the-rocket-a53e0e45b4b64dc6a65f4eeb016f01f2)
- Changes: a processed meshopt/WebP web copy is generated for the game.
- Warning: this licence is **non-commercial** and **no derivatives**. The processed
  web copy is a modified version, so public distribution or any commercial use needs
  the author's permission. Do not publish this model without clearing it first.

No R34 model is present in this repository. The R34 references in `src/car/README.md`
are historical; only the R34 audio clips are used.

## Sound effects

The engine, tyre, skid, kerb, wind, impact and turbo sounds in `assets/audio/` were
generated with **ElevenLabs** text-to-sound on the free plan.

- Attribution: [elevenlabs.io](https://elevenlabs.io)
- Terms: free-plan output is not licensed for commercial use. Attribution is recorded
  here and in the README for the `elevenlabs.io` requirement.

## Music

The files in `public/music/` are third-party commercial recordings. No licence or
permission is recorded in this repository, so they are **not cleared for publication**.
They are deliberately not attributed as usable assets. See
[docs/licences.md](docs/licences.md) for the per-file list.
