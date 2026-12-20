/**
 * The policies the browser can drive with. `fulllap-rl-v1` is the default trained full-lap checkpoint exported
 * with python/export_onnx.py; `demo` is the untrained network used by the parity tests. A policy may name the
 * training segment it was trained on, which the "start at segment" option of AI drive uses ('lap' is the whole lap
 * from a standing start).
 */
export const POLICY_CATALOG = Object.freeze({
  'fulllap-rl-v1': Object.freeze({ label: 'Full-lap RL v1 · full lap', file: 'policies/fulllap-rl-v1.onnx', segment: 'lap' }),
  'imitation-dagger2': Object.freeze({ label: 'Imitation + DAgger · full lap', file: 'policies/imitation-dagger2.onnx', segment: 'lap' }),
  'e3b-combes': Object.freeze({ label: 'E3b · Kemmel and Les Combes', file: 'policies/e3b-combes.onnx', segment: 'combes' }),
  demo: Object.freeze({ label: 'Demo (untrained)', file: 'policy.onnx', segment: null }),
});

export const DEFAULT_POLICY_ID = 'fulllap-rl-v1';
/** The query parameter that picks a policy: `?policy=e3b-combes`. */
export const POLICY_PARAM = 'policy';

/** The id a query string asks for, or the default when it names none or an unknown one. */
export function policyIdFrom(search) {
  const asked = new URLSearchParams(search).get(POLICY_PARAM);
  return asked && Object.hasOwn(POLICY_CATALOG, asked) ? asked : DEFAULT_POLICY_ID;
}

/** The URL of a catalog policy under a base path such as import.meta.env.BASE_URL. */
export function policyUrl(base, id) {
  if (!Object.hasOwn(POLICY_CATALOG, id)) throw new RangeError(`Unknown policy "${id}"`);
  return base + POLICY_CATALOG[id].file;
}
