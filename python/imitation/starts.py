"""Starts for whole-lap evaluation: random places on the lap, and the standing start line, each ending after one lap."""
import json
import subprocess

from imitation.config import ROOT

_RANDOM_SCRIPT = """import { START_SAMPLER_CONFIG, createStartSampler } from './src/rl/startSampler.js';
import { halfWidthsAt, lapLength } from './src/track/centreline.js';
const [count, seed, speedMax] = process.argv.slice(1).map(Number);
const sampler = createStartSampler({ config: { ...START_SAMPLER_CONFIG, mode: 'random', lineProbability: 0, speedMaxMps: speedMax },
  lapLength, halfWidthsAt });
sampler.seed(seed);
const starts = Array.from({ length: count }, () => sampler.next());
console.log(JSON.stringify(starts.map((start) => ({ ...start, segmentEndS: start.startS + lapLength }))));"""

_LAP_LENGTH_SCRIPT = "import { lapLength } from './src/track/centreline.js'; console.log(lapLength);"


def node_json(script, *arguments):
    output = subprocess.check_output(["node", "--input-type=module", "-e", script, *map(str, arguments)],
                                     text=True, cwd=ROOT)
    return json.loads(output)


def lap_length_m():
    return float(node_json(_LAP_LENGTH_SCRIPT))


def random_lap_starts(count, seed, speed_max_mps):
    """`count` seeded random starts over the lap, each ending one lap later (segmentEndS = startS + lap length)."""
    return node_json(_RANDOM_SCRIPT, count, seed, speed_max_mps)
