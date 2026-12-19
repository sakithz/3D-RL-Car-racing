import { createGhostRunner } from '../ai/ghostRunner.js';
import { createGhostView } from '../ai/ghostView.js';
import { parseEpisode } from '../debug/episodeReplay.js';

/** The query parameter that names a replay to load as the ghost: `?ghost=/replays/example.json`. */
export const GHOST_PARAM = 'ghost';

/**
 * The ghost of AI drive: a recorded headless episode played as a translucent car next to the AI car. It starts with AI
 * drive, advances with the live physics ticks and disappears when AI drive ends.
 *
 * @param {object} session
 * @param {import('three').Scene} session.scene the viewer's scene
 * @param {object} session.collision the loaded track-collision scene
 * @param {() => import('three').Object3D} session.carScene the live car's loaded model
 * @param {() => string} session.carId
 * @param {(text: string) => void} session.notify
 */
export function bindGhost({ scene, collision, carScene, carId, notify }) {
  const picker = document.getElementById('ai-ghost-file');
  const label = document.getElementById('ai-ghost-label');
  const status = document.getElementById('ai-ghost-status');
  label.hidden = false;
  let runner = null;
  let view = null;
  let running = false;

  function clear() {
    running = false;
    view?.dispose();
    runner?.dispose();
    view = runner = null;
  }

  async function load(episodeInput, name) {
    clear();
    const episode = parseEpisode(episodeInput);
    runner = await createGhostRunner({ scene: collision, episode });
    view = createGhostView(carScene(), carId());
    scene.add(view.root);
    status.textContent = `${name} · ${episode.actions.length} decisions`;
    status.hidden = false;
  }

  async function guarded(task) {
    try {
      await task();
    } catch (error) {
      console.error(error);
      clear();
      status.hidden = true;
      notify('Could not load the ghost replay');
    }
  }

  picker.addEventListener('change', () => guarded(async () => {
    const [file] = picker.files;
    picker.blur();
    if (file) await load(await file.text(), file.name);
  }));

  const asked = new URLSearchParams(location.search).get(GHOST_PARAM);
  if (asked) guarded(async () => load(await (await fetch(asked)).text(), asked.split('/').pop()));

  return Object.freeze({
    /** AI drive started: the ghost goes back to its recorded start and runs. */
    start() {
      if (!runner) return;
      view.place(runner.reset());
      view.show(true);
      running = true;
    },
    /** AI drive ended. */
    stop() {
      running = false;
      view?.show(false);
    },
    /** One live physics tick. */
    tick() {
      if (running) runner.advanceTick();
    },
    /** Per rendered frame: moves the ghost to where its recording has it now. */
    sync() {
      if (running) view.place(runner.pose());
    },
  });
}
