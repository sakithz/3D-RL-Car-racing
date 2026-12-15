import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Resolves a project-relative path such as the ones in ASSET_PATHS. */
export function resolveProjectPath(relativePath) {
  return path.join(PROJECT_ROOT, relativePath);
}
