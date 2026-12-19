import { POLICY_CATALOG, POLICY_PARAM, policyIdFrom } from '../ai/policyCatalog.js';
import { segmentHudText, segmentStart } from '../ai/segmentStart.js';
import { ACTION_MAPPER_CONFIG } from '../rl/actionMapper.js';

/**
 * @param {{ placeAtSegment: (start: { startS: number, speedMps: number }) => void, progress: { info: { s: number } }, ghost: { start(): void, stop(): void } }} session
 *   how to put the car at a segment start, the lap progress of the live car, and the ghost that runs beside the AI car
 */
export function bindAiDrive(clock, notify, aiProfile, { placeAtSegment, progress, ghost }) {
  const button = document.getElementById('ai-drive');
  const timings = document.getElementById('ai-timings');
  const realistic = document.getElementById('ai-realistic');
  let policy;
  let policyId = policyIdFrom(location.search);
  let segment = null;
  const policySelect = document.getElementById('ai-policy');
  const segmentToggle = document.getElementById('ai-start-segment');
  const segmentHud = document.getElementById('ai-segment-hud');
  button.hidden = false;
  document.getElementById('ai-options').hidden = false;
  policySelect.closest('label').hidden = false;
  segmentToggle.closest('label').hidden = false;
  for (const [id, entry] of Object.entries(POLICY_CATALOG)) policySelect.add(new Option(entry.label, id));
  policySelect.value = policyId;
  policySelect.addEventListener('change', () => {
    policyId = policySelect.value;
    policy?.dispose();
    policy = null;
    const url = new URL(location.href);
    url.searchParams.set(POLICY_PARAM, policyId);
    history.replaceState(null, '', url);
    if (clock.active) takeOver();
    policySelect.blur();
  });
  realistic.closest('label').hidden = false;
  realistic.checked = aiProfile.realistic;
  realistic.addEventListener('change', () => {
    aiProfile.setRealistic(realistic.checked);
    realistic.blur();
  });

  function render() {
    button.setAttribute('aria-pressed', String(clock.active));
    button.textContent = clock.active ? 'AI driving · Take over' : 'AI drive';
    timings.hidden = !clock.active;
    segmentHud.hidden = !(clock.active && segment);
  }

  function takeOver() {
    clock.setPolicy(null);
    aiProfile.leave();
    ghost.stop();
    segment = null;
    render();
  }

  function failed(error) {
    console.error(error);
    policy?.dispose();
    policy = null;
    takeOver();
    notify('AI unavailable · Human control');
  }

  /** Ends AI drive without disposing the loaded policy, for a terminal driving failure. */
  function stop(message) {
    takeOver();
    notify(message);
  }

  button.addEventListener('click', async () => {
    button.blur();
    if (clock.active) {
      takeOver();
      return;
    }
    button.disabled = true;
    button.textContent = 'Loading AI…';
    try {
      if (!policy) {
        const start = performance.now();
        const { loadBrowserPolicy } = await import('../ai/browserPolicy.js');
        const runner = await loadBrowserPolicy(policyId);
        const loadMs = performance.now() - start;
        let totalMs = 0;
        let count = 0;
        timings.textContent = 'Loaded in ' + loadMs.toFixed(1) + ' ms';
        policy = {
          dispose: runner.dispose,
          async predict(obs) {
            const before = performance.now();
            const action = await runner.predict(obs);
            totalMs += performance.now() - before;
            count++;
            if (count % ACTION_MAPPER_CONFIG.decisionRateHz === 0) {
              timings.textContent = `Load ${loadMs.toFixed(1)} ms · Mean ${(totalMs / count).toFixed(3)} ms (${count})`;
            }
            return action;
          },
        };
      }
      aiProfile.enter();
      segment = segmentToggle.checked ? segmentStart(POLICY_CATALOG[policyId].segment) : null;
      if (segment) placeAtSegment(segment);
      clock.setPolicy(policy);
      ghost.start();
      render();
    } catch (error) {
      failed(error);
    } finally {
      button.disabled = false;
    }
  });
  /** Called every physics tick: keeps the segment HUD line current and ends the run at the segment end. */
  function update() {
    if (!segment || !clock.active) return;
    const { s, sMax } = progress.info;
    segmentHud.textContent = segmentHudText(s, segment);
    // s wraps at the start line, so a whole lap is over when the distance gained reaches the segment's length.
    if (segment.startS + sMax >= segment.endS) stop('Segment complete · Human control');
  }

  return Object.assign(failed, { stop, update });
}
