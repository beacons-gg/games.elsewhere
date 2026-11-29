/**
 * The history's lines: what the player did and what happened, newest last. Most are plain; a kind
 * that should not be missed stands out in a color of its own.
 */
import { GLYPH } from "./MapPane.js";

/** The kinds of line that stand out, and their colors. */
const KIND_FG = {
  /** An animal's answer to a feeding, which comes a while after: the animal's own color on the map. */
  answer: GLYPH.npc.fg,
  /** A lottery win, the player's own or another's: gold, like the board's headline. */
  cheer: "#f5c542",
} as const;

export type LineKind = keyof typeof KIND_FG;

/** A line of the history: its words, and its kind when it should stand out. */
export interface HistoryLine {
  text: string;
  kind?: LineKind | undefined;
}

/** The color a line is drawn in: its kind's, or else the screen's own. */
export function lineFg(line: HistoryLine | undefined, plain: string): string {
  return line?.kind ? KIND_FG[line.kind] : plain;
}

/** The last line of the history, as a screen without it shows it beneath. */
export function Note({ line }: { line: HistoryLine | undefined }) {
  return (
    <text height={1} fg={lineFg(line, "#9ad")} wrapMode="none">
      {line?.text ?? ""}
    </text>
  );
}
