/**
 * The scene pane: the room's picture, name, prose, exits and company. The picture is the
 * procedural scene painted two pixels per row with the upper-half block, one span per cell,
 * for the moment: the cell's own hour, the day's weather, and what stands here.
 */
import {
  DIRECTIONS,
  cellHour,
  doorIsOpen,
  doorText,
  fireOf,
  fireText,
  grayscale,
  stageOf,
  hearthText,
  potText,
  exits,
  kindsIn,
  objectName,
  objectsIn,
  paintScene,
  PEOPLE_SHOWN,
  personColumn,
  STEP_MS,
  walkedTo,
  weatherAt,
  whereaboutsText,
  wallText,
  bankText,
  listText,
  type Biome,
  type SceneMood,
} from "@elsewhere/game";
import { nearbyPlaces, placeName, type Here, type PlaceMark } from "@elsewhere/player";
import { creditedAlready } from "../place.js";
import type { PictureStyle } from "../picture.js";
import type { ScoutSummary } from "@beaconsgg/protocol-types";
import { memo, useEffect, useMemo, useState } from "react";
import { nameOf } from "../people.js";

/** The map pane's width: fifteen cells of two columns, plus the border. */
export const MAP_WIDTH = 32;
/** The scene pane's horizontal padding, both sides together. */
const SCENE_PADDING = 2;

/**
 * How big the picture is for a terminal: the whole width of the scene pane, and about a third of
 * the height, within sane bounds, so the words under it and the history keep their room.
 */
export function pictureSize(
  size: { cols: number; rows: number },
  withMap: boolean,
): { width: number; rows: number } {
  const width = Math.max(20, size.cols - (withMap ? MAP_WIDTH : 0) - SCENE_PADDING);
  // About a third of the height, and never so much that the words under it, three lines of
  // history and the three bottom rows cannot fit on a short terminal.
  const rows = Math.max(4, Math.min(18, Math.floor(size.rows / 3), size.rows - 18));
  return { width, rows };
}

function hex([r, g, b]: readonly [number, number, number]): string {
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

interface Run {
  fg: string;
  bg: string;
  count: number;
}

/**
 * The moment a cell's picture is painted for: its solar hour to the quarter, so the memo below
 * repaints only as the sky turns, and the day's weather there.
 */
export function momentOf(cell: string, nowMs: number): Pick<SceneMood, "hour" | "weather"> {
  return { hour: Math.round(cellHour(cell, nowMs) * 4) / 4, weather: weatherAt(cell, nowMs) };
}

/**
 * A count of steps taken, one every `STEP_MS` while `walking`: the clock a figure in motion is
 * drawn by. It stops when nothing moves, so a still picture costs nothing.
 */
export function useSteps(walking: boolean): number {
  const [steps, setSteps] = useState(0);
  useEffect(() => {
    if (!walking) return;
    const stepping = setInterval(() => setSteps((n) => n + 1), STEP_MS);
    return () => clearInterval(stepping);
  }, [walking]);
  return steps;
}

/** When each of the company arrived in the player's cell, by scout id: who to walk in, from when. */
export type MetAt = ReadonlyMap<string, number>;

/**
 * Where the company stand: each walks in from the left edge to their place from when they
 * arrived, a step at a time, and stands there after; one met before the picture was up stands
 * already. The earliest arrived stands leftmost, and the picture steps only while someone walks.
 */
function usePeople(company: readonly ScoutSummary[], metAt: MetAt, width: number): number[] {
  const since = (scout: ScoutSummary) => metAt.get(scout.id) ?? -Infinity;
  const shown = [...company].sort((a, b) => since(a) - since(b)).slice(0, PEOPLE_SHOWN);
  const nowMs = Date.now();
  const columns = shown.map((scout, i) =>
    walkedTo(personColumn(width, i), Math.floor((nowMs - since(scout)) / STEP_MS)),
  );
  useSteps(columns.some((column, i) => column < personColumn(width, i)));
  return columns;
}

/**
 * The mood as a string for the picture's memo: the moment, what stands in the cell, where each of
 * the company has got to, and what lies about.
 */
function moodKey(here: Here, people: readonly number[], nowMs: number): string {
  const mood: SceneMood = {
    ...momentOf(here.cell, nowMs),
    features: {
      ...(here.door ? { door: doorIsOpen(here.door) ? "open" : "locked" } : {}),
      ...(here.hearth ? { hearth: stageOf(here.hearth) } : {}),
      ...(here.fire ? { fire: fireOf(here.fire, nowMs).burning ? "burning" : "ashes" } : {}),
      people,
      things: kindsIn(here.room),
    },
  };
  return JSON.stringify(mood);
}

/** The picture of where the player stands, for the scene pane and the picture screen alike. */
export function ScenePicture({
  here,
  company,
  metAt,
  now,
  style,
  width,
  rows,
}: {
  here: Here;
  company: readonly ScoutSummary[];
  metAt: MetAt;
  now: number;
  style: PictureStyle;
  width: number;
  rows: number;
}) {
  const people = usePeople(company, metAt, width);
  return (
    <Picture
      cell={here.cell}
      biome={here.description.biome}
      width={width}
      rows={rows}
      mono={style === "mono"}
      moodKey={moodKey(here, people, now)}
    />
  );
}

/**
 * The picture, two pixels per row with the upper half block. Equal-color runs share a span.
 * Memoized on its props, the mood among them as a string, so it is painted only when something
 * in it changes.
 */
export const Picture = memo(function Picture({
  cell,
  biome,
  width,
  rows,
  mono,
  moodKey,
}: {
  cell: string;
  biome: Biome;
  width: number;
  rows: number;
  mono: boolean;
  moodKey: string;
}) {
  const painted = paintScene(cell, biome, width, rows * 2, JSON.parse(moodKey) as SceneMood);
  const scene = mono ? grayscale(painted) : painted;
  const lines: Run[][] = [];
  for (let y = 0; y < rows; y++) {
    const top = scene.pixels[y * 2] ?? [];
    const bottom = scene.pixels[y * 2 + 1] ?? [];
    const runs: Run[] = [];
    for (let x = 0; x < width; x++) {
      const fg = hex(top[x] ?? [0, 0, 0]);
      const bg = hex(bottom[x] ?? [0, 0, 0]);
      const last = runs[runs.length - 1];
      if (last && last.fg === fg && last.bg === bg) last.count++;
      else runs.push({ fg, bg, count: 1 });
    }
    lines.push(runs);
  }
  return (
    <box flexDirection="column">
      {lines.map((runs, y) => (
        <text key={y} wrapMode="none">
          {runs.map((run, i) => (
            <span key={i} fg={run.fg} bg={run.bg}>
              {"▀".repeat(run.count)}
            </span>
          ))}
        </text>
      ))}
    </box>
  );
});

const EMPTY_PLACES: ReadonlyMap<string, PlaceMark> = new Map();

/** "Exits: north (Jetty Island Landing), east, south, west." */
export function exitsText(cell: string, places: ReadonlyMap<string, PlaceMark>): string {
  const next = exits(cell);
  const parts = DIRECTIONS.map((d) => {
    const name = places.get(next[d])?.name;
    return name ? `${d} (${name})` : d;
  });
  return `Exits: ${parts.join(", ")}.`;
}

const NEARBY_SHOWN = 3;

/** "Nearby: Clark Park, 2 blocks south · Schack Art Center, a block east." */
export function nearbyText(cell: string, places: ReadonlyMap<string, PlaceMark>): string {
  const parts = nearbyPlaces(cell, places)
    .filter((n) => n.offset.blocks > 0)
    .slice(0, NEARBY_SHOWN)
    .map((n) => `${n.name}, ${whereaboutsText(n.offset)}`);
  return parts.length ? `Nearby: ${parts.join(" · ")}.` : "";
}

export const Scene = memo(function Scene({
  here,
  company,
  metAt,
  picture,
  style,
  now,
  places,
  hint,
  beacons = [],
  stand,
}: {
  here: Here;
  company: ScoutSummary[];
  metAt: MetAt;
  picture: { width: number; rows: number };
  style: PictureStyle;
  /** The moment, as the host's clock ticks it, so the sky turns while the player stands still. */
  now: number;
  /** The view's places: one map per move, so this memo holds across live deltas. */
  places: ReadonlyMap<string, PlaceMark> | undefined;
  /** What to try next, shown right under what it is about. */
  hint: string | null;
  /** Who lit the beacons burning here: "you", "Ada". */
  beacons?: readonly string[];
  /** What the scene says of a soup stand here. */
  stand?: string | undefined;
}) {
  const around = places ?? EMPTY_PLACES;
  const exitsLine = useMemo(() => exitsText(here.cell, around), [here.cell, around]);
  const nearbyLine = useMemo(() => nearbyText(here.cell, around), [here.cell, around]);
  const { description } = here;
  const place = here.where ? placeName(here.where) : "";
  const names = useMemo(() => company.map(nameOf), [company]);
  const things = useMemo(() => objectsIn(here.room).map(objectName), [here.room]);
  return (
    <box flexDirection="column" flexGrow={1} paddingLeft={1} paddingRight={1}>
      {style === "off" ? null : (
        <ScenePicture
          here={here}
          company={company}
          metAt={metAt}
          now={now}
          style={style}
          width={picture.width}
          rows={picture.rows}
        />
      )}
      <text marginTop={style === "off" ? 0 : 1}>
        <b>{description.name}</b>
        <span fg="#7a7a7a"> · {here.cell}</span>
        {place && here.where ? (
          <>
            <span fg="#ddd"> · {place}</span>
            {creditedAlready(here.where) ? null : (
              <span fg="#7a7a7a"> ({here.where.attribution})</span>
            )}
          </>
        ) : null}
      </text>
      <text wrapMode="word">{description.description}</text>
      {description.credit ? (
        <text fg="#7a7a7a" wrapMode="word">
          {description.credit}
        </text>
      ) : null}
      <text marginTop={1} fg="#9ad" wrapMode="word">
        {exitsLine}
      </text>
      {nearbyLine ? (
        <text fg="#9ad" wrapMode="word">
          {nearbyLine}
        </text>
      ) : null}
      <text fg="#c9a">
        {names.length === 0 ? "Nobody else is here." : `Here: ${names.join(", ")}.`}
      </text>
      {things.length > 0 ? (
        <text fg="#f5c542" wrapMode="word">
          {`You see ${things.join(", ")}.`}
        </text>
      ) : null}
      {here.door ? (
        <text fg="#e8a" wrapMode="word">
          {doorText(here.door)}
        </text>
      ) : null}
      {here.fire ? (
        <text fg="#e95" wrapMode="word">
          {fireText(fireOf(here.fire, now))}
        </text>
      ) : null}
      {here.hearth ? (
        <text fg="#e8a" wrapMode="word">
          {here.fire ? potText(here.hearth) : hearthText(here.hearth)}
        </text>
      ) : null}
      {here.wall ? (
        <text fg="#cb9" wrapMode="word">
          {wallText(here.wall)}
        </text>
      ) : null}
      {stand ? (
        <text fg="#fb7" wrapMode="word">
          {stand}
        </text>
      ) : null}
      {here.bank ? (
        <text fg="#f9c" wrapMode="word">
          {bankText(here.bank)}
        </text>
      ) : null}
      {beacons.length > 0 ? (
        <text fg="#ff6" wrapMode="word">
          {`${beacons.length === 1 ? "A beacon burns" : "Beacons burn"} here, lit by ${listText([...beacons])}.`}
        </text>
      ) : null}
      {here.discovered ? <text fg="#f5c542">You are the first to come this way.</text> : null}
      {hint ? (
        <text fg="#8c8" wrapMode="word">
          {`» ${hint}`}
        </text>
      ) : null}
    </box>
  );
});
