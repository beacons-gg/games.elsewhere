/**
 * The map pane: the 9 by 15 cells around the player. Explored cells are drawn, unexplored are
 * fog. Real places, features, beacons, other players and the world's characters are marked, and
 * the player is in the middle. A feature nobody has come upon this week shows dimmed where the
 * ground is known or near enough to see; a beacon beyond the map is an arrow at its edge.
 */
import { cellOf, featureAt, HEARTH_TYPE, summaryIsLit, WALL_TYPE } from "@elsewhere/game";
import { scoutCell, type View } from "@elsewhere/player";
import { memo } from "react";
import { ARROWS, edgeMarks } from "../beacons.js";
import { MAP_WIDTH } from "./Scene.js";

/** Nine rows of cells plus the border. */
export const MAP_HEIGHT = 11;
/** How far the player sees a feature that nobody has come upon, in cells. */
const SIGHT = 2;

interface Glyph {
  ch: string;
  fg: string;
}

export const GLYPH = {
  you: { ch: "@", fg: "#f5c542" },
  player: { ch: "☺", fg: "#c9a" },
  npc: { ch: "☻", fg: "#8c8" },
  door: { ch: "▣", fg: "#e8a" },
  /** A hearth not lit is yellow; lit, it burns red. */
  hearth: { ch: "▲", fg: "#ec5" },
  lit: { ch: "▲", fg: "#f54" },
  wall: { ch: "▤", fg: "#cb9" },
  stand: { ch: "♨", fg: "#fb7" },
  fire: { ch: "*", fg: "#e95" },
  place: { ch: "◆", fg: "#9ad" },
  /** A piggy bank with coins in it, or the arrow to one further off. */
  bank: { ch: "¤", fg: "#f9c" },
  /** A beacon, or the arrow to one further off. */
  beacon: { ch: "✦", fg: "#ff6" },
  /** The player's fishing line, left out where they walked away from it. */
  line: { ch: "~", fg: "#6cf" },
  explored: { ch: "·", fg: "#6a8" },
  fog: { ch: " ", fg: "#333" },
} as const satisfies Record<string, Glyph>;

/** A feature the seed puts in a cell, before anyone has come upon it this week. */
const UNSEEN_FG = "#777";

/** The map's marks, as help lists them, in the colors the map draws them in. */
export const LEGEND: readonly (Glyph & { what: string })[] = [
  { ...GLYPH.you, what: "you" },
  { ...GLYPH.player, what: "another player" },
  { ...GLYPH.npc, what: "a character or an animal" },
  { ...GLYPH.place, what: "a real place" },
  { ...GLYPH.explored, what: "ground someone has walked" },
  { ...GLYPH.door, what: "a door" },
  { ...GLYPH.hearth, what: "a hearth, not lit" },
  { ...GLYPH.lit, what: "a hearth, lit" },
  { ...GLYPH.stand, what: "a soup stand" },
  { ...GLYPH.wall, what: "a postcard wall" },
  { ...GLYPH.bank, what: "a piggy bank with coins in" },
  { ...GLYPH.bank, ch: ARROWS[1], what: "a piggy bank off the map, that way" },
  { ...GLYPH.beacon, what: "a beacon" },
  { ...GLYPH.beacon, ch: ARROWS[1], what: "a beacon off the map, that way" },
  { ...GLYPH.fire, what: "a watchfire" },
  { ...GLYPH.line, what: "your fishing line, left out" },
  { ...GLYPH.line, ch: ARROWS[1], what: "your line off the map, that way" },
  { ch: GLYPH.door.ch, fg: UNSEEN_FG, what: "gray: not found yet this week" },
];

/** What the map draws in a cell: `near` when it is within sight of the player. */
export function glyphFor(view: View, cell: string, here: string, near: boolean): Glyph {
  if (cell === here) return GLYPH.you;
  if ((view.players.get(cell)?.length ?? 0) > 0) return GLYPH.player;
  // A stand's keeper stands at it: the stand is the thing to see.
  if (view.stands.has(cell)) return GLYPH.stand;
  if ((view.npcs.get(cell)?.length ?? 0) > 0) return GLYPH.npc;
  const feature = view.features.get(cell);
  if (feature) {
    if (feature.type === WALL_TYPE) return GLYPH.wall;
    if (feature.type !== HEARTH_TYPE) return GLYPH.door;
    return summaryIsLit(feature.summary) ? GLYPH.lit : GLYPH.hearth;
  }
  if (view.fires.has(cell)) return GLYPH.fire;
  const explored = view.rooms.has(cell);
  const unseen = (explored || near) && featureAt(cell);
  if (unseen) return { ch: GLYPH[unseen].ch, fg: UNSEEN_FG };
  if (view.places.has(cell)) return GLYPH.place;
  if (explored) return GLYPH.explored;
  return GLYPH.fog;
}

export const MapPane = memo(function MapPane({
  view,
  here,
  tracked,
  line,
}: {
  view: View | undefined;
  here: string;
  /** The beacon followed, by id: drawn over any other on the same edge cell. */
  tracked: string | undefined;
  /** The cell of the player's line, when it is out somewhere they walked away from. */
  line?: string | undefined;
}) {
  if (!view) return <box width={MAP_WIDTH} />;
  const center = {
    row: Math.floor(view.rows.length / 2),
    col: Math.floor((view.rows[0]?.length ?? 0) / 2),
  };
  // Marks over the map, each layer over the one before: banks, beacons (the one followed last),
  // and the player's own line over all, theirs to go back to.
  const beacons = [...view.beacons].sort(
    (a, b) => Number(a.id === tracked) - Number(b.id === tracked),
  );
  const layers: [string[], Glyph][] = [
    [view.banks.map((b) => cellOf(b.location)), GLYPH.bank],
    [beacons.map(scoutCell), GLYPH.beacon],
    [line ? [line] : [], GLYPH.line],
  ];
  const marks = new Map<string, Glyph>();
  for (const [cells, glyph] of layers) {
    for (const m of edgeMarks(cells, here, glyph.ch)) {
      marks.set(`${m.row},${m.col}`, { ch: m.ch, fg: glyph.fg });
    }
  }
  return (
    <box
      flexDirection="column"
      width={MAP_WIDTH}
      height={MAP_HEIGHT}
      borderStyle="rounded"
      borderColor="#444"
      title="map"
    >
      {view.rows.map((row, y) => (
        <text key={y} wrapMode="none">
          {row.map((cell, x) => {
            const near = Math.abs(y - center.row) <= SIGHT && Math.abs(x - center.col) <= SIGHT;
            const mark = cell === here ? undefined : marks.get(`${y},${x}`);
            const g = mark ?? glyphFor(view, cell, here, near);
            return (
              <span key={x} fg={g.fg}>
                {`${g.ch} `}
              </span>
            );
          })}
        </text>
      ))}
    </box>
  );
});
