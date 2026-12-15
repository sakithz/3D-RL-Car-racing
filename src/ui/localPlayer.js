/** Index after moving `delta` steps through a list of `length` tracks, wrapping at both ends. */
export function nextIndex(current, length, delta) {
  if (length <= 0) return -1;
  return (((current + delta) % length) + length) % length;
}

/**
 * Plays tracks from a local list. Shows the track list, the track now playing,
 * and previous, play/pause and next buttons.
 * @param {HTMLElement} root
 * @param {{ title: string, artist: string, src: string }[]} tracks
 */
export function createLocalPlayer(root, tracks) {
  if (!root) return null;
  const audio = new Audio();
  audio.preload = 'none';
  let index = 0;

  root.innerHTML = `
    <div class="player-now">
      <div class="player-title"></div>
      <div class="player-artist"></div>
    </div>
    <div class="player-controls">
      <button type="button" data-action="prev" aria-label="Previous track">&#9198;</button>
      <button type="button" data-action="toggle" aria-label="Play">&#9654;</button>
      <button type="button" data-action="next" aria-label="Next track">&#9197;</button>
    </div>
    <ol class="player-list"></ol>
    <div class="player-status" role="status"></div>
  `;
  const titleEl = root.querySelector('.player-title');
  const artistEl = root.querySelector('.player-artist');
  const toggleButton = root.querySelector('[data-action="toggle"]');
  const list = root.querySelector('.player-list');
  const status = root.querySelector('.player-status');

  if (tracks.length === 0) {
    titleEl.textContent = 'No tracks';
    status.textContent = 'Add audio files to public/music and list them in src/music/playlist.js';
    toggleButton.disabled = true;
    root.querySelector('[data-action="prev"]').disabled = true;
    root.querySelector('[data-action="next"]').disabled = true;
    return null;
  }

  const items = tracks.map((track, i) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${track.title} · ${track.artist}`;
    button.addEventListener('click', () => select(i, true));
    item.appendChild(button);
    list.appendChild(item);
    return item;
  });

  function render() {
    const track = tracks[index];
    titleEl.textContent = track.title;
    artistEl.textContent = track.artist;
    const playing = !audio.paused;
    toggleButton.innerHTML = playing ? '&#10074;&#10074;' : '&#9654;';
    toggleButton.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    items.forEach((item, i) => item.classList.toggle('current', i === index));
  }

  function select(i, startPlaying) {
    index = i;
    audio.src = tracks[index].src;
    status.textContent = '';
    if (startPlaying) play();
    render();
  }

  function play() {
    if (!audio.src) audio.src = tracks[index].src;
    audio.play().catch(() => {
      status.textContent = `Could not play ${tracks[index].title}`;
      render();
    });
  }

  function toggle() {
    if (audio.paused) play();
    else audio.pause();
  }
  toggleButton.addEventListener('click', toggle);
  // P stops and starts the music. Tab moves to the next track, Shift+Tab to the previous one.
  // Tab normally moves focus, so its default is stopped while the driving page is open.
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'KeyP') toggle();
    else if (event.code === 'Tab') {
      event.preventDefault();
      select(nextIndex(index, tracks.length, event.shiftKey ? -1 : 1), !audio.paused);
    }
  });
  root.querySelector('[data-action="prev"]').addEventListener('click', () => {
    select(nextIndex(index, tracks.length, -1), !audio.paused);
  });
  root.querySelector('[data-action="next"]').addEventListener('click', () => {
    select(nextIndex(index, tracks.length, 1), !audio.paused);
  });
  audio.addEventListener('play', render);
  audio.addEventListener('pause', render);
  audio.addEventListener('ended', () => select(nextIndex(index, tracks.length, 1), true));
  audio.addEventListener('error', () => {
    status.textContent = `Missing file: ${tracks[index].src}`;
    render();
  });

  select(0, false);
  return { play, pause: () => audio.pause() };
}
