import { COLLISION_GROUP, OFFROAD_SURFACE } from '../../src/track/collisionGroups.js';
import { readFile } from 'node:fs/promises';

export const ROLE = Object.freeze({ COLLISION: 'collision', VISUAL: 'visual' });
export const REGION_ACTION = Object.freeze({ EXCLUDE: 'exclude', GROUP: 'group' });
export const REGION_TYPE = Object.freeze({ POLYGON: 'polygon', PIECE: 'piece' });

export async function readCollisionManifest(filePath) {
  return JSON.parse(await readFile(filePath, 'utf8'));
}

/**
 * Makes sure the manifest and the model agree, so a renamed or missing mesh
 * fails loudly instead of silently changing the collision file.
 * @param {object} manifest
 * @param {{ materialName: string }[]} trackMeshes
 */
export function validateManifest(manifest, trackMeshes) {
  const problems = [];
  const listed = new Map();
  for (const entry of manifest.meshes) {
    if (listed.has(entry.material)) problems.push(`Listed twice: ${entry.material}`);
    listed.set(entry.material, entry);
    if (!Object.values(ROLE).includes(entry.role)) problems.push(`Bad role for ${entry.material}: ${entry.role}`);
    if (entry.role === ROLE.COLLISION && !entry.group) problems.push(`Collision mesh without group: ${entry.material}`);
    if (entry.nearRoadMetres !== undefined && !(entry.nearRoadMetres > 0)) problems.push(`Bad nearRoadMetres for ${entry.material}`);
    if (entry.group === COLLISION_GROUP.OFFROAD && !Object.values(OFFROAD_SURFACE).includes(entry.surface)) {
      problems.push(`Off-road mesh without a known surface: ${entry.material} (${entry.surface})`);
    }
    if (!entry.reason) problems.push(`No reason for ${entry.material}`);
  }

  const inModel = new Set(trackMeshes.map(({ materialName }) => materialName));
  for (const name of inModel) if (!listed.has(name)) problems.push(`In the model but not in the manifest: ${name}`);
  for (const name of listed.keys()) if (!inModel.has(name)) problems.push(`In the manifest but not in the model: ${name}`);

  for (const region of manifest.regions) {
    if (region.type === REGION_TYPE.PIECE && !inModel.has(region.material)) {
      problems.push(`Region ${region.id} names a mesh that is not in the model: ${region.material}`);
    }
  }

  if (problems.length > 0) throw new Error(`Collision manifest problems:\n  ${problems.join('\n  ')}`);
}
