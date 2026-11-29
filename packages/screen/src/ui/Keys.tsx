import type { KeyEvent } from "@opentui/core";

/** Escape, however the terminal sends it. */
export const isEscape = (key: KeyEvent) =>
  key.name === "escape" || key.name === "esc" || key.sequence === "\u001b";

/** Enter, however the terminal names it. */
export const isEnter = (key: KeyEvent) => key.name === "return" || key.name === "enter";

/** The cursor of a list screen: where it rests, a pointer; elsewhere, its width in blanks. */
export function Pointer({ on }: { on: boolean }) {
  return <span fg={on ? "#f5c542" : "#7a7a7a"}>{on ? "▸ " : "  "}</span>;
}

/** A row of a list, however the list has changed under the cursor. */
export function clampRow(i: number, length: number): number {
  return Math.max(0, Math.min(i, length - 1));
}

/** A row of key hints, door-game style: [n s e w] walk  [look]  [?] help */
export function Keys({ keys }: { keys: readonly [string, string][] }) {
  return (
    <text wrapMode="none" flexShrink={0}>
      {keys.map(([k, label], i) => (
        <span key={k}>
          {i > 0 ? "  " : ""}
          <span fg="#f5c542">[{k}]</span>
          <span fg="#9a9a9a">{label ? ` ${label}` : ""}</span>
        </span>
      ))}
    </text>
  );
}
