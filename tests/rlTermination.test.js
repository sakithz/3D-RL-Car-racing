import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TERMINATED_REASONS,
  TERMINATION_CONFIG,
  TERMINATION_REASON,
  TRUNCATED_REASONS,
  createTermination,
  isTerminatedReason,
  isTruncatedReason,
  wheelLateralOffsets,
} from '../src/rl/termination.js';

const flatTrack = { halfWidthsAt: () => ({ left: 5, right: 5 }) };
const state = (overrides = {}) => ({
  isLost: false,
  wallHit: false,
  flipped: false,
  progressM: 0,
  ...overrides,
});
const progress = (overrides = {}) => ({
  s: 0,
  sMax: 0,
  lateralOffset: 0,
  headingError: 0,
  wrongWay: false,
  ...overrides,
});
const dt = TERMINATION_CONFIG.tickSeconds;

function make(config = {}) {
  return createTermination({ track: flatTrack, config: { ...TERMINATION_CONFIG, ...config } });
}

test('every reason has its contract name and terminated/truncated classification', () => {
  assert.deepEqual(TERMINATION_REASON, {
    leftRoad: 'left-road',
    wallHit: 'wall-hit',
    flipped: 'flipped',
    wrongWay: 'wrong-way',
    timeLimit: 'time-limit',
    noProgress: 'no-progress',
  });
  assert.deepEqual(TERMINATED_REASONS, ['left-road', 'wall-hit', 'flipped', 'wrong-way']);
  assert.deepEqual(TRUNCATED_REASONS, ['time-limit', 'no-progress']);
  for (const reason of TERMINATED_REASONS) {
    assert.equal(isTerminatedReason(reason), true);
    assert.equal(isTruncatedReason(reason), false);
  }
  for (const reason of TRUNCATED_REASONS) {
    assert.equal(isTerminatedReason(reason), false);
    assert.equal(isTruncatedReason(reason), true);
  }
});

test('all wheels must be beyond the half-width plus margin to leave the road', () => {
  const term = make();
  term.reset();
  const leftOffsets = wheelLateralOffsets(progress({ lateralOffset: 6.0 }));
  assert.ok(Math.min(...leftOffsets) < 5 + TERMINATION_CONFIG.offRoadMarginM,
    'one pair of wheels should still be inside the margin at 6.0 m');
  assert.equal(term.update(state(), progress({ lateralOffset: 6.0 }), dt), null);

  term.reset();
  assert.equal(term.update(state(), progress({ lateralOffset: 6.4 }), dt), 'left-road');

  term.reset();
  assert.equal(term.update(state(), progress({ lateralOffset: -6.4 }), dt), 'left-road');
});

test('isLost, wallHit and flipped map to their named reasons', () => {
  const term = make();
  term.reset();
  assert.equal(term.update(state({ isLost: true }), progress(), dt), 'left-road');

  term.reset();
  assert.equal(term.update(state({ wallHit: true }), progress(), dt), 'wall-hit');

  term.reset();
  assert.equal(term.update(state({ flipped: true }), progress(), dt), 'flipped');
});

test('terminated reasons take precedence over wallHit, flipped and truncation', () => {
  const term = make({ timeLimitS: 0.01 });
  term.reset();
  assert.equal(term.update(state({ isLost: true, wallHit: true, flipped: true }), progress(), 1), 'left-road');
  term.reset();
  assert.equal(term.update(state({ wallHit: true, flipped: true }), progress(), 1), 'wall-hit');
  term.reset();
  assert.equal(term.update(state({ flipped: true }), progress(), 1), 'flipped');
});

test('wrong-way must persist for more than the threshold and resets when corrected', () => {
  const term = make();
  term.reset();
  for (let i = 0; i < 15; i++) {
    assert.equal(term.update(state(), progress({ wrongWay: true }), 1 / 15), null);
  }
  assert.equal(term.update(state(), progress({ wrongWay: true }), 1 / 15), 'wrong-way');

  term.reset();
  for (let i = 0; i < 10; i++) term.update(state(), progress({ wrongWay: true }), 1 / 15);
  assert.equal(term.update(state(), progress({ wrongWay: false }), 1 / 15), null);
  for (let i = 0; i < 10; i++) {
    assert.equal(term.update(state(), progress({ wrongWay: true }), 1 / 15), null);
  }
});

test('the time limit truncates at the configured simulated time', () => {
  const term = make({ timeLimitS: 2, noProgressWindowS: 1000 });
  term.reset();
  for (let i = 0; i < 29; i++) {
    assert.equal(term.update(state(), progress({ sMax: i }), 1 / 15), null);
  }
  assert.equal(term.update(state(), progress({ sMax: 29 }), 1 / 15), 'time-limit');
});

test('no progress truncates after the window, and a 1 m gain resets it', () => {
  const term = make();
  term.reset();
  for (let i = 0; i < 74; i++) {
    assert.equal(term.update(state(), progress({ sMax: 0 }), 1 / 15), null);
  }
  assert.equal(term.update(state(), progress({ sMax: 0 }), 1 / 15), 'no-progress');

  term.reset();
  for (let i = 0; i < 74; i++) term.update(state(), progress({ sMax: 0 }), 1 / 15);
  assert.equal(term.update(state(), progress({ sMax: 1 }), 1 / 15), null);
  for (let i = 0; i < 74; i++) {
    assert.equal(term.update(state(), progress({ sMax: 1 }), 1 / 15), null);
  }
  assert.equal(term.update(state(), progress({ sMax: 1 }), 1 / 15), 'no-progress');

  term.reset();
  for (let i = 0; i < 75; i++) {
    const reason = term.update(state(), progress({ sMax: 0.5 }), 1 / 15);
    assert.equal(reason, i === 74 ? 'no-progress' : null);
  }
});

test('reset clears timers, progress and wrong-way duration', () => {
  const term = make();
  for (let i = 0; i < 70; i++) term.update(state(), progress({ wrongWay: true }), 1 / 15);
  term.reset();
  assert.equal(term.update(state(), progress({ sMax: 0 }), 1 / 15), null);
});
