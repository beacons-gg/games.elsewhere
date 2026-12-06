/**
 * The pack, as its own screen: a slot bar, a row per thing, sorted by type under a heading per
 * group, with what came in the last two minutes marked new, and a picture of the chosen one with
 * its description and who made it. The arrows choose; Enter or `g` gives it to whoever here would
 * take it (the pot of a hearth too), asking who when more than one would, or, opened by `cook`,
 * puts it in the pot; `d` drops it where you stand. The history is not
 * on this screen, so its last line is.
 */
import type { OpaqueItem } from "@beaconsgg/protocol-types";
import {
  OBJECTS,
  count,
  describeObject,
  objectKindOf,
  objectName,
  PACK_GROUP_NAMES,
  packGroupOf,
  type PackProgress,
} from "@elsewhere/game";
import { type HistoryLine, Note } from "./History.js";
import { Keys, Pointer } from "./Keys.js";

export interface InventoryProps {
  /** What the pack holds, sorted by type (`sortPack`). */
  items: readonly OpaqueItem[];
  /** The things come into the pack lately, by id, marked new. */
  fresh: ReadonlySet<string>;
  selected: number;
  /** How many things the pack holds now, and how many stitches the next slot wants. */
  progress: PackProgress;
  /** The last line of the history. */
  note: HistoryLine | undefined;
  /** The terminal's width, in columns. */
  cols: number;
  /** Who here would take the thing chosen to give, as they are called, and which is chosen. */
  toWhom: { takers: readonly string[]; chosen: number } | undefined;
  /** What Enter does with the thing chosen: gives it, or puts it in the pot here. */
  verb: "give" | "cook";
}

/** Who made a thing: their handle when they chose one, else the end of their key. */
function madeBy(by: { id: string; handle?: string | undefined }): string {
  return by.handle ?? `…${by.id.slice(-8)}`;
}

/** The list's width, in columns, whatever is in it; never more than half the terminal. */
const LIST_MIN = 30;
const LIST_MAX = 50;

/** An item's one-character picture for the list. */
function glyphOf(item: OpaqueItem): string {
  const kind = objectKindOf(item.birth);
  return kind ? OBJECTS[kind].glyph : "?";
}

const NEW_TAG = " new";

export function Inventory({
  items,
  fresh,
  selected,
  progress,
  note,
  cols,
  toWhom,
  verb,
}: InventoryProps) {
  const { slots, next } = progress;
  const chosen = items[selected];
  const kind = chosen ? objectKindOf(chosen.birth) : undefined;
  const look = kind ? OBJECTS[kind] : undefined;
  const used = items.length;
  // The list is as wide as its longest line (pointer, glyph, name), so a soup's name and level
  // show whole, and no wider than leaves room for the picture beside it.
  const lines = items.map((item) => `${glyphOf(item)} ${objectName(item)}`);
  const listWidth = Math.min(
    LIST_MAX,
    Math.floor(cols / 2),
    Math.max(LIST_MIN, ...lines.map((l) => l.length + 3 + NEW_TAG.length)),
  );
  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      borderStyle="double"
      borderColor="#f5c542"
      padding={1}
    >
      <text wrapMode="none">
        <span fg="#f5c542">
          <b>YOUR PACK</b>
        </span>
        <span fg="#7a7a7a">{`   ${used} of ${slots} slots  `}</span>
        <span fg="#9ad">{"▓".repeat(Math.min(used, slots))}</span>
        <span fg="#444">{"░".repeat(Math.max(0, slots - used))}</span>
        <span fg="#7a7a7a">
          {next === null
            ? "   as big as a pack gets"
            : `   ${count(next, "stitch", "stitches")} to the next slot`}
        </span>
      </text>
      <box flexDirection="row" marginTop={1} flexGrow={1}>
        <box flexDirection="column" width={listWidth}>
          {used === 0 ? (
            <text fg="#7a7a7a">Nothing but lint.</text>
          ) : (
            items.flatMap((item, i) => {
              const on = i === selected;
              const group = packGroupOf(item);
              const prev = items[i - 1];
              const heading =
                !prev || packGroupOf(prev) !== group ? (
                  <text key={`group:${group}`} fg="#7a7a7a" wrapMode="none">
                    {PACK_GROUP_NAMES[group]}
                  </text>
                ) : null;
              const row = (
                <text key={item.unique} wrapMode="none">
                  <Pointer on={on} />
                  <span fg={on ? "#fff" : "#ddd"}>{lines[i]}</span>
                  {fresh.has(item.unique) ? <span fg="#7fd67f">{NEW_TAG}</span> : null}
                </text>
              );
              return heading ? [heading, row] : [row];
            })
          )}
        </box>
        <box flexDirection="column" flexGrow={1} paddingLeft={2}>
          {look
            ? look.art.map((line, i) => (
                <text key={i} fg="#f5c542" wrapMode="none">
                  {line}
                </text>
              ))
            : null}
          {chosen ? (
            <text marginTop={1} fg="#ddd" wrapMode="word">
              {describeObject(chosen)}
            </text>
          ) : null}
          {chosen?.mintedBy ? (
            <text fg="#7a7a7a" wrapMode="word">{`Made by ${madeBy(chosen.mintedBy)}`}</text>
          ) : null}
        </box>
      </box>
      {toWhom ? (
        <text height={1} wrapMode="none">
          <span fg="#9ad">Give it to: </span>
          {toWhom.takers.map((who, i) => (
            <span key={who}>
              <Pointer on={i === toWhom.chosen} />
              <span fg={i === toWhom.chosen ? "#fff" : "#ddd"}>{`${who}  `}</span>
            </span>
          ))}
        </text>
      ) : (
        <Note line={note} />
      )}
      <box flexDirection="row" height={1}>
        <Keys
          keys={
            toWhom
              ? [
                  ["←→", "who"],
                  ["enter", "give"],
                  ["q", "back"],
                ]
              : [
                  ["↑↓", "choose"],
                  ["enter", `${verb} it`],
                  ["d", "drop it here"],
                  ["q", "back"],
                ]
          }
        />
        {/* Keys reach the screen only through a focused input; this one is out of the way. */}
        <input focused width={1} />
      </box>
    </box>
  );
}
