import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { loadPolicy } from './policyRunner.js';

// Vite serves the runtime from node_modules in dev and emits a hashed WASM asset at build time.
export function loadBrowserPolicy() {
  const url = import.meta.env.VITE_POLICY_URL || import.meta.env.BASE_URL + 'policy.onnx';
  return loadPolicy(url, { wasmUrl: new URL(wasmUrl, location.href).href });
}
