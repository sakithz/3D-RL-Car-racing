import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { policyIdFrom, policyUrl } from './policyCatalog.js';
import { loadPolicy } from './policyRunner.js';

// Vite serves the runtime from node_modules in dev and emits a hashed WASM asset at build time.
// `id` is a key of POLICY_CATALOG; without one the query string (?policy=e3b-combes) or the default policy decides.
// VITE_POLICY_URL still overrides everything, as before.
export function loadBrowserPolicy(id = policyIdFrom(location.search)) {
  const url = import.meta.env.VITE_POLICY_URL || policyUrl(import.meta.env.BASE_URL, id);
  return loadPolicy(url, { wasmUrl: new URL(wasmUrl, location.href).href });
}
