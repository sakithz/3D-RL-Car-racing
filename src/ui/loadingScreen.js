const SLIDE_INTERVAL_MS = 1400;
const MIN_VISIBLE_MS = 900;
const FADE_MS = 650;

/**
 * Full-screen loading page: cycles through the backdrop images, shows real
 * asset progress in the bottom bar, and fades away when the game is ready.
 */
export function createLoadingScreen({
  root = document.getElementById('loading-screen'),
  slideIntervalMs = SLIDE_INTERVAL_MS,
  minVisibleMs = MIN_VISIBLE_MS,
  fadeMs = FADE_MS,
  timers = globalThis,
} = {}) {
  if (!root) return null;

  const slides = [...root.querySelectorAll('.loading-slide')];
  const fill = root.querySelector('.loading-progress-fill');
  const bar = root.querySelector('.loading-progress');
  const percent = root.querySelector('.loading-percent');
  const status = root.querySelector('.loading-status');
  const startedAt = Date.now();
  let currentSlide = Math.max(0, slides.findIndex((slide) => slide.classList.contains('is-active')));
  if (slides.length && !slides[currentSlide].classList.contains('is-active')) {
    slides[currentSlide].classList.add('is-active');
  }
  // Keep the loading page up long enough to show every slide at least once.
  const visibleForMs = slides.length > 1
    ? Math.max(minVisibleMs, (slides.length - 1) * slideIntervalMs + 400)
    : minVisibleMs;
  let progress = 0;
  let finished = false;

  const slideTimer = slides.length > 1
    ? timers.setInterval(() => {
        slides[currentSlide].classList.remove('is-active');
        currentSlide = (currentSlide + 1) % slides.length;
        slides[currentSlide].classList.add('is-active');
      }, slideIntervalMs)
    : null;

  function render() {
    const rounded = Math.round(progress * 100);
    if (fill) fill.style.width = `${rounded}%`;
    if (percent) percent.textContent = `${rounded}%`;
    if (bar) bar.setAttribute('aria-valuenow', String(rounded));
  }

  render();

  return {
    setProgress(fraction, label) {
      if (finished) return;
      const next = Math.min(1, Math.max(0, fraction));
      if (next < progress) return;
      progress = next;
      render();
      if (label && status) status.textContent = label;
    },

    setStatus(label) {
      if (!finished && status) status.textContent = label;
    },

    async finish() {
      if (finished) return;
      finished = true;
      if (slideTimer) timers.clearInterval(slideTimer);
      progress = 1;
      render();
      if (status) status.textContent = 'Ready';

      const remaining = visibleForMs - (Date.now() - startedAt);
      if (remaining > 0) {
        await new Promise((resolve) => timers.setTimeout(resolve, remaining));
      }

      root.classList.add('is-hiding');
      await new Promise((resolve) => timers.setTimeout(resolve, fadeMs));
      root.hidden = true;
    },
  };
}
