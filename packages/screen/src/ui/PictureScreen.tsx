/**
 * The picture as its own screen: the room's scene as big as the terminal allows, with the
 * room's name under it. Any key goes back.
 */
import type { ScoutSummary } from "@beaconsgg/protocol-types";
import type { Here } from "@elsewhere/player";
import type { PictureStyle } from "../picture.js";
import { Keys } from "./Keys.js";
import { ScenePicture, type MetAt } from "./Scene.js";

export function PictureScreen({
  here,
  company,
  metAt,
  style,
  size,
  now,
}: {
  here: Here;
  company: ScoutSummary[];
  metAt: MetAt;
  style: PictureStyle;
  size: { cols: number; rows: number };
  now: number;
}) {
  // The border, the padding, the name with its margin and the keys take seven rows.
  const width = Math.max(20, size.cols - 4);
  const rows = Math.max(4, size.rows - 7);
  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      borderStyle="double"
      borderColor="#f5c542"
      padding={1}
    >
      <ScenePicture
        here={here}
        company={company}
        metAt={metAt}
        now={now}
        style={style}
        width={width}
        rows={rows}
      />
      <text marginTop={1} wrapMode="none">
        <b>{here.description.name}</b>
        <span fg="#7a7a7a"> · {here.cell}</span>
      </text>
      <box flexGrow={1} />
      <box flexDirection="row" height={1}>
        <Keys keys={[["any key", "back"]]} />
        {/* Keys reach the screen only through a focused input; this one is out of the way. */}
        <input focused width={1} />
      </box>
    </box>
  );
}
