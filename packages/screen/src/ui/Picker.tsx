/**
 * The frame both pickers share, the door's cities and the command history: a title, a few words
 * on what it is for, a prompt line that filters as it is typed, the list with the chosen row
 * pointed at, and the keys. The picker behind it decides what the list holds.
 */
import { useKeyboard } from "@opentui/react";
import { clampRow, isEscape, Keys, Pointer } from "./Keys.js";

export interface PickerFrameProps {
  title: string;
  intro: string;
  prompt: string;
  placeholder: string;
  /** What the prompt line starts with. */
  initial?: string;
  onInput: (typed: string) => void;
  onSubmit: (typed: string) => void;
  /** The rows of the list, each with a key of its own. */
  rows: readonly { key: string; label: string }[];
  selected: number;
  /** A line under the list: why it is empty, say, in a color. */
  note?: readonly [string, string] | null;
  /** What Enter does, as the keys line says. */
  enter: string;
  /** Escape. */
  onBack: () => void;
  /** The arrows moved the chosen row: to this one, kept within the list. */
  onChoose: (row: number) => void;
}

export function PickerFrame(props: PickerFrameProps) {
  useKeyboard((key) => {
    if (isEscape(key)) return props.onBack();
    const step = key.name === "up" ? -1 : key.name === "down" ? 1 : 0;
    if (step) props.onChoose(clampRow(props.selected + step, props.rows.length));
  });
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
        <b>{props.title}</b>
      </text>
      <text fg="#ddd" wrapMode="word">
        {props.intro}
      </text>
      <box flexDirection="row" height={1} marginTop={1}>
        <text fg="#f5c542">{props.prompt}</text>
        <input
          focused
          value={props.initial ?? ""}
          placeholder={props.placeholder}
          onInput={props.onInput}
          onSubmit={props.onSubmit}
          flexGrow={1}
        />
      </box>
      <box flexDirection="column" marginTop={1} flexGrow={1}>
        {props.rows.map((r, i) => (
          <text key={r.key} wrapMode="none">
            <Pointer on={i === props.selected} />
            <span fg={i === props.selected ? "#fff" : "#ddd"}>{r.label}</span>
          </text>
        ))}
        {props.note ? <text fg={props.note[0]}>{props.note[1]}</text> : null}
      </box>
      <box flexDirection="row" height={1}>
        <Keys
          keys={[
            ["↑↓", "choose"],
            ["enter", props.enter],
            ["esc", "back"],
          ]}
        />
      </box>
    </box>
  );
}
