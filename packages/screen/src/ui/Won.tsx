/**
 * The winner's own screen, shown on arriving while a lottery prize waits for them: the win made
 * much of, door-game style, in gold. Enter claims the prize; any other key, later.
 */
import { winText, type Win } from "@elsewhere/game";
import { Keys } from "./Keys.js";

const GOLD = "#f5c542";

export function Won({ wins, name }: { wins: readonly Win[]; name: string | undefined }) {
  const who = name?.trim() || wins.find((w) => w.name)?.name;
  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      borderStyle="double"
      borderColor={GOLD}
      padding={1}
      alignItems="center"
    >
      <text fg={GOLD}>
        <b>★ ★ ★ YOU WON THE PIGGY BANK! ★ ★ ★</b>
      </text>
      <box height={1} />
      <text fg="#fb7" wrapMode="word">
        {who ? `Congratulations, ${who}!` : "Congratulations!"}
      </text>
      <box height={1} />
      {wins.length > 0 ? (
        wins.map((w, i) => (
          <text key={i} fg="#ddd" wrapMode="word">
            {winText(w)}
          </text>
        ))
      ) : (
        <text fg="#ddd" wrapMode="word">
          You won last week's draw. Your prize soup is waiting.
        </text>
      )}
      <box height={1} />
      <text fg="#9ad" wrapMode="word">
        Everyone in the world hears of it: on the board, as they arrive, and from the peddler.
      </text>
      <box flexGrow={1} />
      <box flexDirection="row" height={1}>
        <Keys
          keys={[
            ["Enter", "claim it now"],
            ["any key", "later (claim)"],
          ]}
        />
        {/* Keys reach the screen only through a focused input; this one is out of the way. */}
        <input focused width={1} />
      </box>
    </box>
  );
}
