/**
 * The first thing seen. While the world is entered, the scene pane holds the start cell's own
 * picture with a watchfire burning and a figure walking across it, the name of the game under
 * that, and a line that says the world is being arrived at. It is the listing's banner, drawn by
 * the same painter as every room, at the cell's own hour and weather.
 */
import { PLACE_CREDITS } from "../place.js";
import { biomeOf, EDGE, type SceneMood } from "@elsewhere/game";
import type { PictureStyle } from "../picture.js";
import { momentOf, Picture, useSteps } from "./Scene.js";

/** The listing's line, shortened. */
const TAGLINE = "A co-op text adventure on the beacons.gg network.";

export function Arriving({
  cell,
  style,
  picture,
  now,
}: {
  cell: string;
  style: PictureStyle;
  picture: { width: number; rows: number };
  now: number;
}) {
  const tick = useSteps(true);
  const { width, rows } = picture;
  // The figure walks in from past the left edge and out past the right, then comes round again.
  const walker = EDGE + (tick % (width - 2 * EDGE));
  const mood: SceneMood = {
    ...momentOf(cell, now),
    features: { fire: "burning", people: [walker] },
  };
  const dots = ".".repeat(Math.floor(tick / 4) % 4);
  return (
    <box flexDirection="column" flexGrow={1} paddingLeft={1} paddingRight={1}>
      {style === "off" ? null : (
        <Picture
          cell={cell}
          biome={biomeOf(cell)}
          width={width}
          rows={rows}
          mono={style === "mono"}
          moodKey={JSON.stringify(mood)}
        />
      )}
      <box marginTop={1}>
        <ascii-font text="ELSEWHERE" font="tiny" color="#f5c542" />
      </box>
      <text fg="#ddd">{TAGLINE}</text>
      <text marginTop={1} fg="#7a7a7a">{`Arriving${dots}`}</text>
      <box flexGrow={1} />
      <text fg="#555" wrapMode="word">
        {PLACE_CREDITS}
      </text>
    </box>
  );
}
