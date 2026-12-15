import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Writes the measurements as JSON so the viewer can log the same numbers. */
export async function writeMeasurements(filePath, measurements) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(measurements, null, 2)}\n`);
}
