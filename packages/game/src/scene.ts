/**
 * The procedural scene: a small pixel picture of a room, drawn from its seed and biome, and from
 * the moment: the sky follows the cell's own solar hour, the day's weather is rolled once per day
 * for the area, and what stands in the cell (a door, a hearth, a watchfire, the people here, the
 * things lying about) is drawn in.
 * The host paints it two pixels per terminal cell with the upper-half block. Pure, so it is
 * testable and the same on every host.
 */
import type { HearthStage } from "./hearth.js";
import type { ObjectKindName } from "./objects.js";
import { cellCenter } from "./cells.js";
import { rng, seedOf } from "./seed.js";
import type { Biome } from "./naming.js";
import { cellDay, solarMs } from "./supply.js";

export type Rgb = readonly [number, number, number];

/** A picture `width` pixels wide and `height` pixels tall, row-major from the top. */
export interface Scene {
  width: number;
  height: number;
  pixels: Rgb[][];
}

export type Weather = "clear" | "overcast" | "rain" | "fog";

/** What stands in the cell, as the picture shows it. */
export interface SceneFeatures {
  door?: "locked" | "open";
  hearth?: HearthStage;
  fire?: "burning" | "ashes";
  /**
   * Who stands here: a figure with its middle at each column along the ground, the first
   * `PEOPLE_SHOWN` of them, off the picture past either edge. Legs are apart or together by the
   * column, so one that moves strides.
   */
  people?: readonly number[];
  /** What lies here: a small picture of each kind, the first `THINGS_SHOWN` of them. */
  things?: readonly ObjectKindName[];
}

export const PEOPLE_SHOWN = 3;
const THINGS_SHOWN = 3;

/** The moment a scene is painted for. Without one it is a clear noon with nothing in the cell. */
export interface SceneMood {
  /** The cell's solar hour, 0 to 24. */
  hour?: number;
  weather?: Weather;
  features?: SceneFeatures;
}

interface Palette {
  skyTop: Rgb;
  skyBottom: Rgb;
  far: Rgb;
  ground: Rgb;
  groundAlt: Rgb;
  water?: Rgb;
}

const PALETTES: Record<Biome, Palette> = {
  town: {
    skyTop: [24, 32, 64],
    skyBottom: [120, 90, 110],
    far: [60, 55, 80],
    ground: [70, 70, 78],
    groundAlt: [90, 88, 96],
  },
  woods: {
    skyTop: [30, 60, 110],
    skyBottom: [150, 190, 220],
    far: [20, 70, 50],
    ground: [30, 95, 40],
    groundAlt: [40, 120, 50],
  },
  shore: {
    skyTop: [40, 80, 140],
    skyBottom: [200, 210, 220],
    far: [90, 110, 130],
    ground: [180, 170, 130],
    groundAlt: [160, 150, 115],
    water: [20, 70, 120],
  },
  hills: {
    skyTop: [50, 90, 160],
    skyBottom: [190, 210, 230],
    far: [80, 110, 90],
    ground: [110, 150, 70],
    groundAlt: [130, 170, 80],
  },
  moor: {
    skyTop: [60, 60, 90],
    skyBottom: [170, 160, 170],
    far: [90, 70, 90],
    ground: [110, 90, 70],
    groundAlt: [130, 100, 80],
  },
  marsh: {
    skyTop: [50, 70, 80],
    skyBottom: [160, 170, 150],
    far: [60, 80, 60],
    ground: [80, 90, 50],
    groundAlt: [70, 80, 45],
    water: [50, 70, 60],
  },
};

const NIGHT_SKY: Rgb = [8, 10, 28];
const DUSK: Rgb = [220, 120, 60];
const STAR: Rgb = [230, 230, 210];
const MOON: Rgb = [235, 235, 200];
const CLOUD: Rgb = [150, 150, 158];
const FOG: Rgb = [170, 170, 172];
const RAIN: Rgb = [160, 175, 200];
const IRON: Rgb = [40, 38, 44];
const IRON_LIT: Rgb = [230, 190, 90];
const STONE: Rgb = [120, 115, 110];
const EMBER: Rgb = [240, 140, 40];
const FLAME: Rgb = [255, 210, 80];
const SMOKE: Rgb = [140, 140, 140];
const ASH: Rgb = [90, 88, 86];
const FIGURE: Rgb = [20, 18, 24];
const CAP: Rgb = [150, 100, 60];
const STEM: Rgb = [225, 205, 175];
const BERRY: Rgb = [100, 40, 120];
const HERB: Rgb = [70, 160, 70];
const SILVER: Rgb = [195, 205, 215];
const BRASS: Rgb = [235, 190, 70];
const BOWL: Rgb = [205, 125, 60];
const GLASS: Rgb = [80, 170, 110];
const WHITE: Rgb = [235, 235, 235];
const MARBLE: Rgb = [160, 200, 230];
const HAZEL: Rgb = [120, 80, 40];

/** The inks a sprite is drawn in, by letter. */
const INK: Record<string, Rgb> = {
  "#": IRON,
  L: IRON_LIT,
  S: STONE,
  e: EMBER,
  F: FLAME,
  s: SMOKE,
  a: ASH,
  f: FIGURE,
  M: MOON,
  c: CAP,
  t: STEM,
  b: BERRY,
  h: HERB,
  i: SILVER,
  y: BRASS,
  w: BOWL,
  g: GLASS,
  p: WHITE,
  q: MARBLE,
  r: HAZEL,
};
/** What stands here, as little pictures: rows of ink letters, a space leaving the ground. */
const SPRITES = {
  door: { locked: ["###", "###", "###", "###"], open: ["LLL", "L#L", "L#L", "L#L"] },
  hearth: {
    cold: ["   ", "   ", "   ", " a ", "SSS"],
    filling: ["   ", "   ", "   ", " a ", "SSS"],
    ready: [" s ", " s ", "   ", "eFe", "SSS"],
    drained: [" s ", " s ", "   ", "eFe", "SSS"],
    feast: ["s s", " s ", "   ", "FFF", "SSS"],
  },
  ashes: [" a ", "aaa"],
  // standing: a head, a body with the arms down it, and legs, so it reads as a person and not a cross
  person: { stride: [" f ", "fff", " f ", "f f"], step: [" f ", "fff", "fff", "f f"] },
  moon: ["MM", "MM"],
} as const;
/** Things lying on the ground, each standing on its bottom row. */
const THINGS: Record<ObjectKindName, readonly string[]> = {
  lantern: [" y ", "yyy"],
  stone: ["SS"],
  feather: ["p ", " p"],
  bottle: ["g", "g"],
  coin: ["y"],
  key: ["# ", "##"],
  medal: ["p", "y"],
  marble: ["q"],
  mushroom: ["ccc", " t "],
  berries: ["b b", " b "],
  herb: ["h", "h"],
  fish: ["iii"],
  rod: ["  r", " r ", "r  "],
  stew: [" s ", "www"],
};
/** Where along the ground each thing stands, as a share of the width, left to right. */
const ANCHOR = { people: 0.08, fire: 0.28, hearth: 0.5, door: 0.66 } as const;
const at = (width: number, anchor: number) => Math.floor(width * anchor);
/** Columns between one person's place and the next, and one thing's and the next; things lie
 * from the right edge leftward, so a narrow picture keeps them. */
const PERSON_APART = 4;
const THING_APART = 3;
/** The column just off the left edge, where one walking in starts from, and where one crossing the picture starts. */
export const EDGE = -2;
/** How often one walking takes a step, one column on. */
export const STEP_MS = 120;

/**
 * Where the i-th person here stands, in a picture this wide: an odd column, so that one standing
 * has their legs together (the pose goes by the column) and one walking strides.
 */
export function personColumn(width: number, i: number): number {
  return ((at(width, ANCHOR.people) + 1) | 1) + i * PERSON_APART;
}

/**
 * Where one walking in to `spot` has got to, `steps` steps after setting out from past the left
 * edge: the spot itself once there.
 */
export function walkedTo(spot: number, steps: number): number {
  return Math.min(spot, EDGE + steps);
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const ch = (i: 0 | 1 | 2) => Math.round(a[i] + (b[i] - a[i]) * t);
  return [ch(0), ch(1), ch(2)];
}

/** The hour of the day at a longitude, 0 to 24, in the solar time `dayOf` counts days by. */
export function solarHour(ms: number, lng: number): number {
  return (solarMs(ms, lng) % 86_400_000) / 3_600_000;
}

/** The cell's solar hour at a moment. */
export function cellHour(cell: string, ms: number): number {
  return solarHour(ms, cellCenter(cell).lng);
}

/** The day's weather over an area (a precision-4 cell, some 40 km across), the same for all in it. */
export function weatherAt(cell: string, ms: number): Weather {
  const area = cell.slice(0, 4);
  const r = rng(seedOf(`weather:${area}:${cellDay(area, ms)}`));
  const x = r.next();
  return x < 0.5 ? "clear" : x < 0.75 ? "overcast" : x < 0.9 ? "rain" : "fog";
}

/** How much daylight an hour has: 1 by day, 0 by night, ramping through dawn and dusk. */
function daylight(hour: number): number {
  if (hour >= 7 && hour <= 18) return 1;
  if (hour >= 21 || hour <= 4) return 0;
  return hour < 7 ? (hour - 4) / 3 : (21 - hour) / 3;
}

/** Paint a scene. `height` is in pixels (two per terminal row). */
export function paintScene(
  cell: string,
  biome: Biome,
  width: number,
  height: number,
  mood: SceneMood = {},
): Scene {
  const r = rng(seedOf(`scene:${cell}`));
  const p = PALETTES[biome];
  const hour = mood.hour ?? 12;
  const light = daylight(hour);
  // Dusk and dawn are where the light is half: the sky warms most at the turn of day and night.
  const warmth = (1 - Math.abs(2 * light - 1)) * 0.7;
  const weather = mood.weather ?? "clear";
  const dim = (c: Rgb) => mix(c, NIGHT_SKY, (1 - light) * 0.75);
  const horizon = Math.floor(height * 0.55);
  const phase = r.next() * Math.PI * 2;
  const amp = 2 + r.int(3);
  const water = p.water && r.chance(0.7) ? p.water : undefined;
  const waterLine = horizon + 1 + r.int(3);
  const shade: Rgb = biome === "town" ? [40, 40, 50] : [25, 60, 30];

  const skyline: number[] = [];
  for (let x = 0; x < width; x++) {
    const h =
      horizon -
      Math.round(amp * Math.sin(x / 6 + phase) + (amp / 2) * Math.sin(x / 2.5 + phase * 2));
    skyline.push(h);
  }

  // The sky by the hour: night falls toward a dark blue, dusk and dawn warm the lower sky,
  // clouds gray it, fog whitens everything a little.
  const skyAt = (y: number, far: number): Rgb => {
    let c = mix(p.skyTop, p.skyBottom, y / Math.max(1, far));
    if (weather === "overcast" || weather === "rain") c = mix(c, CLOUD, 0.6);
    c = mix(c, DUSK, warmth * (y / Math.max(1, far)));
    c = mix(c, NIGHT_SKY, 1 - light);
    return c;
  };

  const pixels: Rgb[][] = [];
  for (let y = 0; y < height; y++) {
    const row: Rgb[] = [];
    for (let x = 0; x < width; x++) {
      const far = skyline[x] ?? horizon;
      if (y < far) row.push(skyAt(y, far));
      else if (y < horizon + 2) row.push(dim(p.far));
      else if (water && y >= waterLine) row.push(dim(mix(water, p.skyBottom, ((x + y) % 7) / 40)));
      else row.push(dim((x * 3 + y * 5) % 11 < 5 ? p.ground : p.groundAlt));
    }
    pixels.push(row);
  }
  const put = (x: number, y: number, c: Rgb) => {
    const row = pixels[y];
    if (row && x >= 0 && x < width) row[x] = c;
  };
  /** Draw a sprite with its top-left corner at a pixel; a space leaves the pixel as it is. */
  const stamp = (x0: number, y0: number, rows: readonly string[]) => {
    rows.forEach((row, dy) => {
      [...row].forEach((ch, dx) => {
        const ink = INK[ch];
        if (ink) put(x0 + dx, y0 + dy, ink);
      });
    });
  };

  // By a clear night, stars where the sky is, and a moon.
  if (light < 0.5 && weather === "clear") {
    const stars = rng(seedOf(`stars:${cell}`));
    for (let i = 0; i < Math.floor(width / 3); i++) {
      const x = stars.int(width);
      const y = stars.int(Math.max(1, horizon - 3));
      if (y < (skyline[x] ?? horizon) && stars.chance(1 - light)) put(x, y, STAR);
    }
    stamp(stars.int(Math.max(1, width - 3)) + 1, 1, SPRITES.moon);
  }

  // props: a few darker uprights (trees, posts, buildings) on the ground band
  const props = 3 + r.int(5);
  for (let i = 0; i < props; i++) {
    const x = r.int(width);
    const top = horizon + 2 + r.int(2);
    const tall = 2 + r.int(3);
    for (let y = top; y < Math.min(height, top + tall); y++) put(x, y, dim(shade));
  }

  // What stands here, along the ground, left to right, in four rows kept within a short
  // picture. People first: what else stands here is drawn over them, as it would hide someone.
  const f = mood.features ?? {};
  const groundTop = Math.min(horizon + 2, height - 4);
  for (const column of (f.people ?? []).slice(0, PEOPLE_SHOWN)) {
    const legs = column % 2 === 0 ? SPRITES.person.stride : SPRITES.person.step;
    stamp(column - 1, groundTop, legs);
  }
  // Things lie from the right edge leftward, and not where a door or a hearth stands in a narrow
  // picture, which would be drawn over them.
  const clear = f.door ? at(width, ANCHOR.door) + 3 : f.hearth ? at(width, ANCHOR.hearth) + 2 : 0;
  (f.things ?? []).slice(0, THINGS_SHOWN).forEach((kind, i) => {
    const rows = THINGS[kind];
    const x = width - 1 - THING_APART * (i + 1);
    if (x >= clear) stamp(x, groundTop + 4 - rows.length, rows);
  });
  if (f.door) stamp(at(width, ANCHOR.door), groundTop, SPRITES.door[f.door]);
  if (f.hearth) stamp(at(width, ANCHOR.hearth) - 1, groundTop - 1, SPRITES.hearth[f.hearth]);
  if (f.fire === "ashes") stamp(at(width, ANCHOR.fire) - 1, groundTop + 2, SPRITES.ashes);
  if (f.fire === "burning") {
    const x = at(width, ANCHOR.fire);
    const flicker = rng(seedOf(`fire:${cell}:${Math.floor(hour * 4)}`));
    for (let dx = -1; dx <= 1; dx++) {
      put(x + dx, groundTop + 3, EMBER);
      if (flicker.chance(0.7)) put(x + dx, groundTop + 2, dx === 0 ? FLAME : EMBER);
    }
    put(x, groundTop + 1, flicker.chance(0.5) ? FLAME : SMOKE);
    put(x + (flicker.chance(0.5) ? 1 : -1), groundTop, SMOKE);
  }

  // Rain streaks over everything; fog softens it all.
  if (weather === "rain") {
    const drops = rng(seedOf(`rain:${cell}`));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if ((x * 7 + y * 3 + drops.int(3)) % 9 === 0) put(x, y, mix(pixels[y]![x]!, RAIN, 0.6));
      }
    }
  }
  if (weather === "fog") {
    const fog = dim(FOG);
    for (let y = 0; y < height; y++) {
      const row = pixels[y]!;
      for (let x = 0; x < width; x++) row[x] = mix(row[x]!, fog, 0.5);
    }
  }
  return { width, height, pixels };
}

/** The same scene in grays, for a terminal with poor color or a player who prefers it. */
export function grayscale(scene: Scene): Scene {
  return {
    ...scene,
    pixels: scene.pixels.map((row) =>
      row.map(([r, g, b]) => {
        const l = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        return [l, l, l] as const;
      }),
    ),
  };
}
