/**
 * Words whose command depends on who and what is here, made the command they mean before it is
 * acted on: `give`, the game's act of kindness, and `take` of a bowl at a soup stand.
 */
import {
  eats,
  isIngredient,
  nameMatches,
  objectKindOf,
  OBJECTS,
  type NpcName,
  type ObjectKindName,
} from "@elsewhere/game";
import type { Command, Taker } from "./commands.js";

/** What is here that `give` turns on. */
interface GiveContext {
  /** The NPC the words name, if any is here, or the pot chosen. */
  named: Taker | undefined;
  /** The NPCs here. */
  here: readonly NpcName[];
  /** Whether a pot here would take something to cook. */
  pot: boolean;
  /** The thing given, as the pack holds it, if it does. */
  thing: { birth: Record<string, unknown> } | undefined;
  /** What the troll's riddle wants today, while unanswered. */
  riddle: ObjectKindName | undefined;
}

/** Whether an NPC would eat a thing, when there is one. */
const fed = (npc: NpcName, thing: { birth: Record<string, unknown> } | undefined) =>
  thing !== undefined && eats(npc, thing);

/**
 * Who here would take a thing given, in the order `give` chooses among them: whoever would eat it
 * (but the troll, whose meal and whose riddle are told apart below), then the pot, which takes
 * something to cook, then the peddler, who trades anything, then the troll, which takes anything
 * as an answer. Each once, though two of a kind may stand here.
 */
export function takersOf(
  here: readonly NpcName[],
  thing: { birth: Record<string, unknown> } | undefined,
  pot: boolean,
): Taker[] {
  return [
    ...new Set<Taker>([
      ...here.filter((npc) => npc !== "troll" && fed(npc, thing)),
      ...(pot && thing !== undefined && isIngredient(thing) ? (["pot"] as const) : []),
      ...here.filter((npc) => npc === "peddler"),
      ...here.filter((npc) => npc === "troll"),
    ]),
  ];
}

/**
 * What `give <thing> [to who]` is: to the NPC named, or else the first here who would take it
 * (`takersOf`). The peddler trades; the troll takes the riddle's answer as an answer, eats what
 * it eats, and takes anything else as an answer too; the pot cooks it; anyone else is fed, and
 * named, so the session feeds that one.
 */
export function giveCommand(what: string, context: GiveContext): Command {
  const { named, here, pot, thing, riddle } = context;
  const to = named ?? takersOf(here, thing, pot)[0];
  if (to === "pot") return { kind: "cook", what };
  if (to === "peddler") return { kind: "trade", what };
  const kind = thing && objectKindOf(thing.birth);
  if (to === "troll" && (kind === riddle || !fed("troll", thing))) return { kind: "answer", what };
  return { kind: "feed", what, to };
}

/** `take` of a bowl, with none lying here and a soup stand here: a bowl from the stand. */
export function takeCommand(what: string, lyingHere: boolean, stand: boolean): Command {
  const bowl = nameMatches(what, "stew", OBJECTS.stew.name);
  return !lyingHere && stand && bowl ? { kind: "eat" } : { kind: "take", what };
}
