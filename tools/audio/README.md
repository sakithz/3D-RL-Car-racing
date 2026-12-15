# Audio take analysis

Picks one take per clip from the ElevenLabs takes in `assets/audio/raw/`, using objective
measurements only. Output is `assets/audio/selection.json`, `docs/audio-selection.md`, and the
generated runtime map `src/audio/clipUrls.generated.js`.

This tool does not listen to the audio. A pass means a take met the measured limits. Listen before
trusting a pick, with `tools/audio/audition.html` (open it in a browser; it works from file://).

## Requirements

See `requirements.txt`. Node 20 or newer and ffmpeg on PATH. No packages are installed.

## Run

    node tools/audio/analyse.js

It reads `assets/audio/generatedManifest.json`, decodes every take, measures it, picks, and writes
the outputs above. It also regenerates `tools/audio/audition-data.js` for the audition page.

## Files

| File | Purpose |
| --- | --- |
| `config.js` | Every threshold, weight and assumption, with units in the names |
| `analyse.js` | Command: analyse all takes, pick, write outputs |
| `lib/decode.js` | ffmpeg decode to mono float samples |
| `lib/fft.js`, `lib/spectrum.js` | FFT, magnitude spectrum, centroid, band energies |
| `lib/pitch.js` | Autocorrelation period tracker (prefers the fundamental over octaves) |
| `lib/pitchStability.js` | Reference pitch, drift in cents, largest step, rev slope |
| `lib/levels.js` | RMS envelope, loudness ramp and range, dropouts, peak, clipping, silence |
| `lib/seam.js` | Loop seam: level jump, spectral difference, wrap-sample click ratio |
| `lib/oneshot.js` | One-shot onset (from first audible sample), tail, rise after peak |
| `lib/timbre.js` | Mel filterbank, mean MFCC, Euclidean distance |
| `lib/analyseTake.js` | Runs the right measures for an engine, loop or one-shot take |
| `lib/checks.js` | Pass or fail checks against the limits in `config.js` |
| `lib/selectTakes.js` | Scores; engine idle-to-high combination ranking |
| `lib/buildSelection.js` | Picks, runner-ups, overrides |
| `lib/renderDoc.js` | Markdown report |
| `lib/renderGenerated.js` | Runtime URL map and audition page data |
| `audition.html` | Static listening page (not part of the game build) |

## Selection rules

- Engines: for each car, every idle, low, mid and high combination is scored. Combinations that
  break the step order (idle < low < mid < high, at least `minStepCents` between steps, centroid
  rising) rank after those that keep it. Failed checks rank next, then total score (seam, drift,
  loudness range, timbre spread across the four).
- Shared loops: seam, loudness range and ramp.
- One-shots: onset, tail, and rise after the peak.
- Where a take fails a check, it is flagged in the report and the selection file. Nothing is hidden.
- Overrides: set `"override": "assets/audio/raw/..."` on a clip in `selection.json`. Reruns keep the
  override and it always wins.

## Assumptions to check

- `ENGINE_SELECTION.firingsPerRevolution`: R34 inline six = 3, G63 V8 = 4. The reference RPM comes
  from these. It is an estimate and must be tuned by ear.
- Engine pitch is the period of the sound, not a measured RPM. Reference RPM is a starting point.
