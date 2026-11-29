/**
 * What a cell starts with when its discoverer places it: the objects the seed scatters, and a
 * key when a door lies near. Both sources live below this module; the composition lives here.
 */
import { scatteredObjects, type ObjectKindName } from "./objects.js";
import { keyScattered } from "./puzzles.js";

export function cellStartsWith(cell: string): { unique: string; kind: ObjectKindName }[] {
  const key = keyScattered(cell);
  return key ? [...scatteredObjects(cell), key] : scatteredObjects(cell);
}
