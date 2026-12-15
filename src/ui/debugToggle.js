const TOGGLE_KEY = 'd';

/** Wires the surface-colour checkbox and the D key to a callback. A "?debug" link starts with colours on. */
export function bindDebugToggle(checkbox, onChange) {
  const apply = () => onChange(checkbox.checked);
  if (new URLSearchParams(window.location.search).has('debug')) {
    checkbox.checked = true;
    apply();
  }
  checkbox.addEventListener('change', apply);
  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== TOGGLE_KEY || event.ctrlKey || event.metaKey) return;
    checkbox.checked = !checkbox.checked;
    apply();
  });
}
