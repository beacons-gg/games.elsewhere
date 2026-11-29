/**
 * The bulletin board as a screen: the day's notice first, older ones below, the way a door game
 * shows the daily news. Any key goes back. The title is plain text: an `ascii-font` on a screen
 * opened from a typed command left the key input unfocused.
 */
import {
  count,
  WINNERS_AGAIN,
  winText,
  type Given,
  type NoticeBirth,
  type Win,
} from "@elsewhere/game";
import { Keys } from "./Keys.js";

/** How many of the month's givers the board shows; `givers` lists the rest. */
const GIVERS_ON_BOARD = 3;
/** How many of last week's winners the board shows; `winners` lists the rest. */
const WINNERS_ON_BOARD = 3;

export function Bulletin({
  notices,
  givers,
  winners,
}: {
  notices: readonly NoticeBirth[];
  /** This month's soup givers, most first. */
  givers: readonly Given[];
  /** Last week's lottery wins, best first: the headline. */
  winners: readonly Win[];
}) {
  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      borderStyle="double"
      borderColor="#f5c542"
      padding={1}
    >
      <text fg="#f5c542">
        <b>THE BULLETIN</b>
      </text>
      {winners.length > 0 ? (
        <box flexDirection="column" marginBottom={1}>
          <text fg="#f5c542">
            <b>★ LAST WEEK'S LUCKY WINNERS ★</b>
          </text>
          {winners.slice(0, WINNERS_ON_BOARD).map((w, i) => (
            <text key={i} fg="#fb7" wrapMode="word">
              {winText(w)}
            </text>
          ))}
          <text fg="#9ad" wrapMode="word">
            {`${winners.length > WINNERS_ON_BOARD ? `And ${winners.length - WINNERS_ON_BOARD} more. ` : ""}${WINNERS_AGAIN}`}
          </text>
        </box>
      ) : null}
      {givers.length > 0 ? (
        <text fg="#fb7" wrapMode="word">
          {`This month's kindest: ${givers
            .slice(0, GIVERS_ON_BOARD)
            .map((g) => `${g.name}, ${count(g.bowls, "bowl", "bowls")}`)
            .join("; ")}. Try: givers`}
        </text>
      ) : null}
      {notices.length === 0 ? (
        <text fg="#7a7a7a">The board is bare. Nothing has been pinned here yet.</text>
      ) : (
        notices.map((n, i) => (
          <box key={n.day} flexDirection="column" marginTop={i === 0 ? 0 : 1}>
            <text fg="#9ad">{n.day}</text>
            {n.lines.map((line, j) => (
              <text key={j} fg={i === 0 ? "#ddd" : "#7a7a7a"} wrapMode="word">
                {line}
              </text>
            ))}
          </box>
        ))
      )}
      <box flexGrow={1} />
      <box flexDirection="row" height={1}>
        <Keys keys={[["any key", "back"]]} />
        {/* Keys reach the screen only through a focused input; this one is out of the way. */}
        <input focused width={1} />
      </box>
    </box>
  );
}
