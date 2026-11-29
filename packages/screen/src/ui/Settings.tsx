/**
 * The settings screen: one place for everything that is about the player rather than the world.
 * Keys pick an item; `n` opens the name for editing on the prompt line.
 */
import type { InputRenderable } from "@opentui/core";
import type { RefObject } from "react";
import type { PictureStyle } from "../picture.js";
import type { Units } from "../units.js";
import { Keys } from "./Keys.js";

const PICTURE_TEXT: Record<PictureStyle, string> = {
  color: "in color",
  mono: "in grays, for a plain terminal",
  off: "off",
};

export interface SettingsProps {
  /** The player's Beacon account. */
  did: string;
  name: string | null;
  units: Units;
  showMap: boolean;
  hints: boolean;
  picture: PictureStyle;
  /** The servers on the list: how many, how many the player's own, how many not answering. */
  servers: { all: number; own: number; down: number };
  /** True while the name is being typed on the prompt line. */
  naming: boolean;
  input: RefObject<InputRenderable | null>;
  onName: (name: string) => void;
}

/** "2, 1 of them yours, 1 not answering". */
function serversText(s: { all: number; own: number; down: number }): string {
  const parts = [String(s.all)];
  if (s.own) parts.push(`${s.own} of them yours`);
  if (s.down) parts.push(`${s.down} not answering`);
  return parts.join(", ");
}

export function Settings({
  did,
  name,
  units,
  showMap,
  hints,
  picture,
  servers,
  naming,
  input,
  onName,
}: SettingsProps) {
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
        <b>SETTINGS</b>
      </text>
      <text marginTop={1} wrapMode="none">
        <span fg="#f5c542">[n]</span>
        <span fg="#ddd"> name </span>
        <span fg="#9ad">{name ?? "a stranger"}</span>
        <span fg="#7a7a7a">{name ? "" : "  (nobody knows you yet)"}</span>
      </text>
      <text wrapMode="none">
        <span fg="#f5c542">[u]</span>
        <span fg="#ddd"> units </span>
        <span fg="#9ad">{units === "km" ? "meters and kilometers" : "feet and miles"}</span>
      </text>
      <text wrapMode="none">
        <span fg="#f5c542">[m]</span>
        <span fg="#ddd"> map </span>
        <span fg="#9ad">{showMap ? "shown" : "hidden"}</span>
      </text>
      <text wrapMode="none">
        <span fg="#f5c542">[h]</span>
        <span fg="#ddd"> hints </span>
        <span fg="#9ad">{hints ? "shown" : "hidden"}</span>
      </text>
      <text wrapMode="none">
        <span fg="#f5c542">[c]</span>
        <span fg="#ddd"> picture </span>
        <span fg="#9ad">{PICTURE_TEXT[picture]}</span>
      </text>
      <text wrapMode="none">
        <span fg="#f5c542">[s]</span>
        <span fg="#ddd"> servers </span>
        <span fg="#9ad">{serversText(servers)}</span>
      </text>
      <text marginTop={1} fg="#9ad">
        Account
      </text>
      <text wrapMode="word" fg="#ddd">
        Your SSH key is your login. Behind it is a Beacon account; its recovery phrase is the
        account itself, so keep it private. With it you can play from another host or app as the
        same person.
      </text>
      <text wrapMode="none">
        <span fg="#ddd"> account </span>
        <span fg="#9ad">{did}</span>
      </text>
      <text wrapMode="none">
        <span fg="#f5c542">[p]</span>
        <span fg="#ddd"> show the recovery phrase in the history</span>
      </text>
      <box flexGrow={1} />
      {naming ? (
        <box key="naming" flexDirection="row" height={1}>
          <text fg="#f5c542">{"name> "}</text>
          <input ref={input} focused onSubmit={onName} flexGrow={1} />
        </box>
      ) : (
        <box key="menu" flexDirection="row" height={1}>
          <Keys
            keys={[
              ["n", "name"],
              ["u", "units"],
              ["m", "map"],
              ["h", "hints"],
              ["c", "picture"],
              ["s", "servers"],
              ["p", "phrase"],
              ["q", "back"],
            ]}
          />
          {/* Keys reach the screen only through a focused input; this one is out of the way. */}
          <input ref={input} focused width={1} />
        </box>
      )}
    </box>
  );
}
