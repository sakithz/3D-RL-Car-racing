import { ACTION_MAPPER_CONFIG } from '../rl/actionMapper.js';

export function bindAiDrive(clock, notify, aiProfile) {
  const button = document.getElementById('ai-drive');
  const timings = document.getElementById('ai-timings');
  const realistic = document.getElementById('ai-realistic');
  let policy;
  button.hidden = false;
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
  }

  function takeOver() {
    clock.setPolicy(null);
    aiProfile.leave();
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
        const runner = await loadBrowserPolicy();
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
      clock.setPolicy(policy);
      render();
    } catch (error) {
      failed(error);
    } finally {
      button.disabled = false;
    }
  });
  return Object.assign(failed, { stop });
}
