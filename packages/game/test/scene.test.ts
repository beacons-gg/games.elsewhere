import { describe, expect, test } from "bun:test";
import { cellOf } from "../src/cells.js";
import {
  cellHour,
  grayscale,
  paintScene,
  solarHour,
  weatherAt,
  EDGE,
  personColumn,
  walkedTo,
  type Rgb,
  type Scene,
} from "../src/scene.js";

const HERE = cellOf({ lat: 47.979, lng: -122.2021 });
const luma = (s: ReturnType<typeof paintScene>) =>
  s.pixels.flat().reduce((sum, [r, g, b]) => sum + r + g + b, 0) / (s.width * s.height);

describe("the scene", () => {
  test("is the seed's and the size asked for, and the same twice", () => {
    const a = paintScene(HERE, "woods", 40, 20);
    expect(a.width).toBe(40);
    expect(a.pixels).toHaveLength(20);
    expect(a.pixels[0]).toHaveLength(40);
    expect(paintScene(HERE, "woods", 40, 20)).toEqual(a);
    expect(paintScene(cellOf({ lat: 47.98, lng: -122.2 }), "woods", 40, 20)).not.toEqual(a);
  });

  test("night is darker than noon, with stars in the sky; dusk warms it", () => {
    const noon = paintScene(HERE, "hills", 40, 20, { hour: 12 });
    const night = paintScene(HERE, "hills", 40, 20, { hour: 1 });
    const dusk = paintScene(HERE, "hills", 40, 20, { hour: 19.5 });
    expect(luma(night)).toBeLessThan(luma(noon) * 0.5);
    const starry = (s: typeof noon) =>
      s.pixels.flat().some(([r, g, b]) => r > 200 && g > 200 && b > 180);
    expect(starry(night)).toBe(true);
    expect(starry(paintScene(HERE, "hills", 40, 20, { hour: 1, weather: "rain" }))).toBe(false);
    // the lower sky at dusk is redder than at noon
    const low = (s: typeof noon) => s.pixels[8]![20]!;
    expect(low(dusk)[0] - low(dusk)[2]).toBeGreaterThan(low(noon)[0] - low(noon)[2]);
  });

  test("weather is the day's, over an area, and changes the picture", () => {
    const day = Date.UTC(2026, 10, 20, 20);
    const w = weatherAt(HERE, day);
    expect(weatherAt(cellOf({ lat: 47.98, lng: -122.21 }), day)).toBe(w); // the same area
    const days = Array.from({ length: 30 }, (_, i) => weatherAt(HERE, day + i * 86_400_000));
    expect(new Set(days).size).toBeGreaterThan(1);
    const clear = paintScene(HERE, "shore", 40, 20, { weather: "clear" });
    expect(paintScene(HERE, "shore", 40, 20, { weather: "rain" })).not.toEqual(clear);
    expect(luma(paintScene(HERE, "shore", 40, 20, { weather: "fog" }))).not.toBe(luma(clear));
  });

  test("what stands in the cell is drawn: a door, a hearth, a fire, people, things", () => {
    const bare = paintScene(HERE, "town", 40, 20);
    const count = (s: Scene, c: Rgb) =>
      s.pixels.flat().filter(([r, g, b]) => r === c[0] && g === c[1] && b === c[2]).length;
    const has = (s: Scene, c: Rgb) => count(s, c) > 0;
    const isFigure = ([r, g, b]: Rgb) => r === 20 && g === 18 && b === 24;
    const figures = (s: Scene) => s.pixels.flat().filter(isFigure).length;
    const door = paintScene(HERE, "town", 40, 20, { features: { door: "open" } });
    expect(has(door, [230, 190, 90])).toBe(true); // the lit frame
    expect(has(bare, [230, 190, 90])).toBe(false);
    const lit = paintScene(HERE, "town", 40, 20, { features: { hearth: "ready" } });
    expect(has(lit, [255, 210, 80])).toBe(true);
    expect(
      has(paintScene(HERE, "town", 40, 20, { features: { hearth: "cold" } }), [255, 210, 80]),
    ).toBe(false);
    expect(
      has(paintScene(HERE, "town", 40, 20, { features: { fire: "burning" } }), [240, 140, 40]),
    ).toBe(true);
    expect(
      has(paintScene(HERE, "town", 40, 20, { features: { fire: "ashes" } }), [90, 88, 86]),
    ).toBe(true);
    // a short picture still shows what stands here
    const short = paintScene(HERE, "town", 20, 8, { features: { door: "open", people: [4] } });
    expect(has(short, [230, 190, 90])).toBe(true);
    expect(figures(short)).toBe(7);
    // a person stands about their column, striding or standing by the column; three at most;
    // off the picture past either edge
    const one = paintScene(HERE, "town", 40, 20, { features: { people: [20] } });
    expect(figures(one)).toBe(7); // head, arms, body, two legs apart
    expect(one.pixels.filter((row) => isFigure(row[20]!))).toHaveLength(3);
    // standing: head, a body as wide as the arms, and two legs; not a cross
    expect(figures(paintScene(HERE, "town", 40, 20, { features: { people: [21] } }))).toBe(9);
    const crowd = paintScene(HERE, "town", 40, 20, { features: { people: [4, 8, 12, 16, 20] } });
    expect(figures(crowd)).toBe(21);
    expect(figures(paintScene(HERE, "town", 40, 20, { features: { people: [48, -2] } }))).toBe(0);
    // things lie on the ground to the right, three at most
    const cap: Rgb = [150, 100, 60];
    const things = paintScene(HERE, "town", 40, 20, {
      features: { things: ["mushroom", "lantern"] },
    });
    expect(has(things, cap)).toBe(true);
    expect(has(things, [235, 190, 70])).toBe(true);
    expect(has(bare, cap)).toBe(false);
    const heap = paintScene(HERE, "town", 40, 20, {
      features: { things: ["mushroom", "mushroom", "mushroom", "mushroom"] },
    });
    expect(count(heap, cap)).toBe(9);
    // in a narrow picture, a thing where the door stands is left out rather than drawn over
    const cramped = paintScene(HERE, "town", 20, 8, {
      features: { door: "open", things: ["mushroom", "mushroom", "mushroom"] },
    });
    expect(count(cramped, cap)).toBe(3);
    // one walking in from past the left edge gets to their place and stays
    expect(personColumn(40, 1)).toBe(personColumn(40, 0) + 4);
    expect(personColumn(40, 0) % 2).toBe(1); // standing, legs together
    expect(walkedTo(10, 0)).toBe(EDGE);
    expect(walkedTo(10, 5)).toBe(3);
    expect(walkedTo(10, 12)).toBe(10);
    expect(walkedTo(10, 50)).toBe(10);
  });

  test("the solar hour follows the longitude; grays keep the shape", () => {
    const noonUtc = Date.UTC(2026, 10, 20, 12);
    expect(solarHour(noonUtc, 0)).toBe(12);
    expect(Math.round(cellHour(HERE, noonUtc))).toBe(4); // Everett is eight hours behind
    const gray = grayscale(paintScene(HERE, "woods", 10, 6));
    expect(gray.pixels.flat().every(([r, g, b]) => r === g && g === b)).toBe(true);
  });
});
