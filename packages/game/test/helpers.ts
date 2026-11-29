/** Walks the tests need, shared by every suite. */
import { step } from "../src/cells.js";

/** The first cell on a walk east and north from `from` for which `test` holds. */
export function cellWhere(from: string, test: (cell: string) => boolean, limit = 2000): string {
  let cell = from;
  for (let i = 0; i < limit; i++) {
    if (test(cell)) return cell;
    cell = step(cell, i % 3 ? "east" : "north");
  }
  throw new Error(`no such cell within ${limit} steps`);
}
