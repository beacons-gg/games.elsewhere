/**
 * The command history as a picker (Ctrl+R, or `history`): the lines the player has typed, newest
 * first, narrowed to those holding what is typed; the arrows choose and Enter runs the line.
 * Enter with nothing in the list runs what was typed.
 */
import { useState } from "react";
import { matching } from "../history.js";
import { clampRow } from "./Keys.js";
import { PickerFrame } from "./Picker.js";

/** How many lines the list shows. */
const SHOWN = 15;

export interface HistoryPickerProps {
  history: readonly string[];
  /** What was typed on the command line when the picker opened: the list starts narrowed by it. */
  typed: string;
  onRun: (line: string) => void;
  onBack: () => void;
}

export function HistoryPicker({ history, typed, onRun, onBack }: HistoryPickerProps) {
  const [query, setQuery] = useState(typed);
  const [chosen, setChosen] = useState(0);
  const lines = matching(history, query).slice(0, SHOWN);
  const selected = clampRow(chosen, lines.length);

  const submit = (line0: string) => {
    const line = lines[selected] ?? line0.trim();
    return line ? onRun(line) : onBack();
  };

  return (
    <PickerFrame
      title="YOUR COMMANDS"
      intro="What you have typed, newest first. Type to narrow it; choose a line to run it again. On the command line, !! runs the last again, and the up arrow steps back through lines that begin with what you have typed."
      prompt="find> "
      placeholder="cook"
      initial={typed}
      onInput={(typed) => {
        setQuery(typed);
        setChosen(0);
      }}
      onSubmit={submit}
      rows={lines.map((l) => ({ key: l, label: l }))}
      selected={selected}
      note={
        lines.length === 0
          ? (["#7a7a7a", history.length ? "No command holds that." : "Nothing typed yet."] as const)
          : null
      }
      enter="run"
      onBack={onBack}
      onChoose={setChosen}
    />
  );
}
