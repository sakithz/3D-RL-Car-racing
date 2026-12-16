import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLoadingScreen } from '../src/ui/loadingScreen.js';

function createFakeRoot(slideCount = 3) {
  const classSet = () => {
    const values = new Set();
    return {
      add(value) { values.add(value); },
      remove(value) { values.delete(value); },
      contains(value) { return values.has(value); },
    };
  };
  const makeElement = () => ({
    classList: classSet(),
    style: {},
    textContent: '',
    attributes: {},
    hidden: false,
    setAttribute(name, value) { this.attributes[name] = value; },
  });

  const slides = Array.from({ length: slideCount }, () => makeElement());
  const fill = makeElement();
  const bar = makeElement();
  const percent = makeElement();
  const status = makeElement();
  const selectors = {
    '.loading-progress-fill': fill,
    '.loading-progress': bar,
    '.loading-percent': percent,
    '.loading-status': status,
  };
  const root = {
    ...makeElement(),
    querySelectorAll(selector) {
      return selector === '.loading-slide' ? slides : [];
    },
    querySelector(selector) {
      return selectors[selector] ?? null;
    },
  };
  return { root, slides, fill, bar, percent, status };
}

test('loading screen cycles slides, advances progress, and fades away when done', async () => {
  const { root, slides, fill, bar, percent, status } = createFakeRoot(3);
  let intervalCallback = null;
  let intervalCleared = false;
  const timers = {
    setInterval(callback) {
      intervalCallback = callback;
      return 1;
    },
    clearInterval() {
      intervalCleared = true;
      intervalCallback = null;
    },
    setTimeout(callback) {
      callback();
      return 1;
    },
  };

  const loading = createLoadingScreen({ root, timers });
  assert.equal(slides[0].classList.contains('is-active'), true);

  intervalCallback();
  assert.equal(slides[0].classList.contains('is-active'), false);
  assert.equal(slides[1].classList.contains('is-active'), true);
  intervalCallback();
  assert.equal(slides[1].classList.contains('is-active'), false);
  assert.equal(slides[2].classList.contains('is-active'), true);
  intervalCallback();
  assert.equal(slides[2].classList.contains('is-active'), false);
  assert.equal(slides[0].classList.contains('is-active'), true);

  loading.setProgress(0.4, 'Loading track');
  assert.equal(fill.style.width, '40%');
  assert.equal(percent.textContent, '40%');
  assert.equal(bar.attributes['aria-valuenow'], '40');
  assert.equal(status.textContent, 'Loading track');

  loading.setProgress(0.2, 'Ignored');
  assert.equal(fill.style.width, '40%');
  assert.equal(status.textContent, 'Loading track');

  await loading.finish();
  assert.equal(intervalCleared, true);
  assert.equal(fill.style.width, '100%');
  assert.equal(percent.textContent, '100%');
  assert.equal(bar.attributes['aria-valuenow'], '100');
  assert.equal(status.textContent, 'Ready');
  assert.equal(root.classList.contains('is-hiding'), true);
  assert.equal(root.hidden, true);

  loading.setProgress(0.5, 'Too late');
  assert.equal(fill.style.width, '100%');
});
