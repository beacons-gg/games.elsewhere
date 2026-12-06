import { describe, expect, test } from "bun:test";
import {
  DOOR_HOLD_WEEKS,
  heldLink,
  heldWeeks,
  LINK_CLASS,
  linkBirth,
  linkOf,
  type Link,
} from "../src/doorway.js";

const WEEK = 3000;
const PORTLAND: Link = { label: "Portland, Oregon, United States", lat: 45.52, lng: -122.68 };
/** The doorways of the weeks before `WEEK`, newest first, as `heldLink` looks them up. */
function weeks(...doorways: (ReturnType<typeof doorway> | null)[]) {
  return (week: number) => doorways[WEEK - 1 - week];
}

const EDINBURGH: Link = { label: "Edinburgh, Scotland, United Kingdom", lat: 55.95, lng: -3.19 };

/** A doorway holding things, as its state reads. */
function doorway(...births: Record<string, unknown>[]) {
  return {
    state: {
      contents: births.map((birth, i) => ({
        unique: `0LINK${i}`,
        birth,
        match: { class: LINK_CLASS },
      })),
    },
  };
}

describe("a door's city", () => {
  test("the weeks it may hold over from are the last few, newest first", () => {
    expect(heldWeeks(WEEK)).toEqual([2999, 2998, 2997, 2996]);
    expect(heldWeeks(WEEK)).toHaveLength(DOOR_HOLD_WEEKS);
  });

  test("a link keeps the week it was chosen in", () => {
    expect(linkOf(doorway(linkBirth({ ...PORTLAND, since: 2990 })))?.since).toBe(2990);
    expect(linkOf(doorway(linkBirth(PORTLAND)))).toEqual(PORTLAND);
    expect(linkOf(doorway({ ...linkBirth(PORTLAND), since: "soon" }))).toEqual(PORTLAND);
  });

  test("holds over weeks nobody went through, for four full weeks after it was chosen", () => {
    // chosen three weeks ago, nobody since
    expect(heldLink(WEEK, weeks(null, null, doorway(linkBirth(PORTLAND))))).toEqual({
      ...PORTLAND,
      since: WEEK - 3,
    });
    // chosen four weeks ago: its last week
    expect(heldLink(WEEK, weeks(null, null, null, doorway(linkBirth(PORTLAND))))?.since).toBe(
      WEEK - 4,
    );
    // carried along each week, it runs out all the same
    const carried = doorway(linkBirth({ ...PORTLAND, since: WEEK - 5 }));
    expect(heldLink(WEEK, weeks(carried))).toBeUndefined();
    expect(heldLink(WEEK, weeks(doorway(linkBirth({ ...PORTLAND, since: WEEK - 4 }))))?.since).toBe(
      WEEK - 4,
    );
  });

  test("the newest pick wins; a jammed week is passed over; a pick run out ends it", () => {
    const newer = doorway(linkBirth(EDINBURGH));
    const older = doorway(linkBirth(PORTLAND));
    expect(heldLink(WEEK, weeks(null, newer, older))?.label).toBe(EDINBURGH.label);
    expect(heldLink(WEEK, weeks(doorway({ kind: "junk" }), older))?.label).toBe(PORTLAND.label);
    const runOut = doorway(linkBirth({ ...EDINBURGH, since: WEEK - 9 }));
    expect(heldLink(WEEK, weeks(runOut, older))).toBeUndefined();
  });

  test("a link claiming a later week than its doorway's counts from its doorway's", () => {
    const future = doorway(linkBirth({ ...PORTLAND, since: WEEK + 50 }));
    expect(heldLink(WEEK, weeks(null, future))?.since).toBe(WEEK - 2);
  });
});
