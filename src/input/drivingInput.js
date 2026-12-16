/**
 * Keyboard and gamepad driving controls.
 *
 * Every frame poll() returns one snapshot:
 *   steer     -1 (full left) .. +1 (full right)
 *   throttle   0 .. 1
 *   brake      0 .. 1 (brake, then reverse once stopped)
 *   handbrake  boolean
 *   boost      true while either Shift key is held
 *   reset      true for one poll after R or the gamepad Start button is pressed
 */

const KEY_BINDINGS = Object.freeze({
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  steerLeft: ['KeyA', 'ArrowLeft'],
  steerRight: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
  reset: ['KeyR'],
});

// A modifier on its own has no browser default worth blocking.
const BOOST_KEYS = Object.freeze(['ShiftLeft', 'ShiftRight']);

const PREVENT_DEFAULT_KEYS = new Set([
  ...Object.values(KEY_BINDINGS).flat(),
]);

const GAMEPAD_STEER_DEADZONE = 0.12;
const GAMEPAD_BUTTON_STEER_DEADZONE = 0.25;
/** Standard gamepad mapping button indices. */
const PAD = Object.freeze({
  handbrake: [0, 2],
  brakeTrigger: 6,
  throttleTrigger: 7,
  reset: [8, 9],
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clamp01 = (value) => clamp(value, 0, 1);

function applyDeadzone(value, deadzone) {
  const magnitude = Math.abs(value);
  if (magnitude <= deadzone) return 0;
  return Math.sign(value) * ((magnitude - deadzone) / (1 - deadzone));
}

function buttonValue(button) {
  if (!button) return 0;
  if (typeof button === 'number') return clamp01(button);
  return clamp01(button.value ?? (button.pressed ? 1 : 0));
}

function buttonPressed(button) {
  if (!button) return false;
  if (typeof button === 'number') return button > 0.5;
  return Boolean(button.pressed ?? (button.value ?? 0) > 0.5);
}

function readGamepad(pad) {
  if (!pad || pad.connected === false) return null;
  const axes = pad.axes ?? [];
  const buttons = pad.buttons ?? [];
  let steer = applyDeadzone(axes[0] ?? 0, GAMEPAD_STEER_DEADZONE);
  // Some gamepads report digital D-pad style left stick values; keep the deadzone robust.
  if (Number.isNaN(steer)) steer = 0;

  let throttle = buttonValue(buttons[PAD.throttleTrigger]);
  if (throttle < 0.05) throttle = 0;
  let brake = buttonValue(buttons[PAD.brakeTrigger]);
  if (brake < 0.05) brake = 0;

  // Fallback for pads without analog triggers: left stick up/down drives.
  if (throttle === 0 && brake === 0) {
    const vertical = axes[1] ?? 0;
    if (vertical < -GAMEPAD_BUTTON_STEER_DEADZONE) throttle = -vertical;
    else if (vertical > GAMEPAD_BUTTON_STEER_DEADZONE) brake = vertical;
  }

  const handbrake = PAD.handbrake.some((index) => buttonPressed(buttons[index]));
  const reset = PAD.reset.some((index) => buttonPressed(buttons[index]));
  return { steer: clamp(steer, -1, 1), throttle, brake, handbrake, reset };
}

/**
 * @param {object} [options]
 * @param {Window} [options.target] window-like object that receives key events
 * @param {() => Gamepad[]} [options.getGamepads] returns the connected gamepads
 */
export function createDrivingInput({
  target = typeof window === 'undefined' ? null : window,
  getGamepads = () => (typeof navigator === 'undefined' ? [] : navigator.getGamepads?.() ?? []),
} = {}) {
  const pressed = new Set();
  let resetQueued = false;
  let repairQueued = false;
  let previousPadReset = false;

  const onKeyDown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (PREVENT_DEFAULT_KEYS.has(event.code)) event.preventDefault?.();
    if (pressed.has(event.code)) return;
    pressed.add(event.code);
    if (KEY_BINDINGS.reset.includes(event.code)) {
      resetQueued = true;
      repairQueued = Boolean(event.shiftKey);
    }
  };

  const onKeyUp = (event) => {
    pressed.delete(event.code);
  };

  const onBlur = () => pressed.clear();

  target?.addEventListener('keydown', onKeyDown);
  target?.addEventListener('keyup', onKeyUp);
  target?.addEventListener('blur', onBlur);

  const isDown = (codes) => codes.some((code) => pressed.has(code));

  return {
    poll() {
      let steer = 0;
      if (isDown(KEY_BINDINGS.steerRight)) steer += 1;
      if (isDown(KEY_BINDINGS.steerLeft)) steer -= 1;
      let throttle = isDown(KEY_BINDINGS.throttle) ? 1 : 0;
      let brake = isDown(KEY_BINDINGS.brake) ? 1 : 0;
      let handbrake = isDown(KEY_BINDINGS.handbrake);

      const pads = getGamepads?.() ?? [];
      const pad = [...pads].find((candidate) => candidate?.connected !== false && candidate != null);
      if (pad) {
        const padState = readGamepad(pad);
        if (padState) {
          // A resting stick just outside its dead zone must not cancel a held steering key.
          if (Math.abs(padState.steer) >= Math.abs(steer)) steer = padState.steer;
          throttle = Math.max(throttle, padState.throttle);
          brake = Math.max(brake, padState.brake);
          handbrake ||= padState.handbrake;
          if (padState.reset && !previousPadReset) resetQueued = true;
          previousPadReset = padState.reset;
        }
      } else {
        previousPadReset = false;
      }

      const reset = resetQueued;
      const repair = repairQueued;
      repairQueued = false;
      resetQueued = false;
      return {
        steer: clamp(steer, -1, 1),
        throttle: clamp01(throttle),
        brake: clamp01(brake),
        handbrake,
        boost: isDown(BOOST_KEYS),
        reset,
        repair,
      };
    },

    dispose() {
      target?.removeEventListener('keydown', onKeyDown);
      target?.removeEventListener('keyup', onKeyUp);
      target?.removeEventListener('blur', onBlur);
      pressed.clear();
    },
  };
}
