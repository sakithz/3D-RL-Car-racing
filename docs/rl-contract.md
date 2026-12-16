# Racing bridge protocol v1

This project-local contract adapts [the headless environment](rl-env.md). It adds the
observation encoding, reward and lap finish rule below. These are baseline choices for
testing PPO. The underlying simulator still exposes its original state API.

Start `node src/rl/worker.js` at the repository root. Use UTF-8 newline-delimited JSON,
one request and one response per line, in order, without a request ID. Only protocol
responses go to stdout. Diagnostics go to stderr. Responses contain either `data` or
a string `error`. Wait for each reply before sending another request to that worker.
An EOF from the child before a response indicates failure.

## Example session

```jsonl
{"op":"init","count":2,"backend":"real","auto":true,"config":{"timeLimitS":360}}
{"op":"reset","rows":[{"seed":42},{"seed":43}]}
{"op":"step","rows":[[0,0.5,0],[0,0,1]]}
{"op":"close"}
```

- Send init once. Positive integer count selects N independent worlds. Backend defaults
  to real. Set it to stub for the deterministic toy factory. Both expose async
  createEnv(config), reset(options), step(controls) and dispose(). The worker loads
  one collision scene for the real factory. The training profile and lap progress
  are fixed. Other environment settings follow rl-env.md.
- Init data gives version, count, ordered fields, ordered controls, action low and high
  arrays, and lapLength in metres. Observation values are finite floats without
  fixed bounds. Order is x, z, sinYaw, cosYaw, forward, lateral, yawRate, steeringAngle.
  Positions are in metres, speeds in m/s and angles in radians. Action order is steering,
  throttle, brake. Bounds are [-1,1], [-1,1], [0,1] respectively.
- Reset takes N options objects and returns N observation arrays. Step takes N action
  arrays, validates the whole batch and advances each slot one physics tick. Data is
  an array of N objects with obs, reward, terminated, truncated and info. Info holds
  progressM, simTime, lap and reason. Row order is stable, worker first then slot.
- Reward is the increase in best centreline progress in metres. The first full lap
  (6697.959 m on this track) terminates with reason lap. A car termination takes
  precedence, then lap completion, then simulator truncation. Stub progress approximates
  forward distance and is only useful for transport checks.
- With auto false (default), reset the whole batch after any episode ends. With auto
  true, only finished slots immediately reset with default options. Their obs is the
  new initial observation and info.terminal_observation is the final observation.
  The Python vector adapter adds TimeLimit.truncated for truncations without termination.
- Malformed JSON and invalid actions return errors without ending the process. Reset
  all slots after a simulator error since a partial batch may have advanced.
  Close replies with null data and disposes all worlds. Closing stdin also disposes them.
