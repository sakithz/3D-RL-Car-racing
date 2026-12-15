const TOGGLE_KEY = 'd';

/**
 * Wires a checkbox and a keyboard shortcut to a callback.
 * A query flag (default "?debug") starts with the checkbox on.
 */
export function bindDebugToggle(checkbox, onChange, { key = TOGGLE_KEY, queryParam = 'debug' } = {}) {
  const apply = () => onChange(checkbox.checked);
  if (new URLSearchParams(window.location.search).has(queryParam)) {
    checkbox.checked = true;
    apply();
  }
  checkbox.addEventListener('change', apply);
  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== key.toLowerCase() || event.ctrlKey || event.metaKey || event.altKey) return;
    checkbox.checked = !checkbox.checked;
    apply();
  });
}
