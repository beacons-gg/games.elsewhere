/**
 * How a scout is spoken of: a player by the name they chose, a character by the name the game
 * gives it. A character's name comes from its signed config, never from the mutable label.
 */
import type { ScoutSummary } from "@beaconsgg/protocol-types";
import { NPCS, npcOf, plainText } from "@elsewhere/game";

/** A player's chosen name, made plain for the terminal; undefined when it has none. */
function chosen(scout: ScoutSummary): string | undefined {
  return (scout.name && plainText(scout.name)) || undefined;
}

export function nameOf(scout: ScoutSummary): string {
  const npc = npcOf(scout);
  return npc ? NPCS[npc].name : (chosen(scout) ?? "a stranger");
}

/** What the history says when a scout walks into the player's cell. */
export function arrivalOf(scout: ScoutSummary): string {
  const npc = npcOf(scout);
  return npc ? NPCS[npc].passing : `${chosen(scout) ?? "Someone"} arrives.`;
}

/** What the history says of a character the player finds already here. Nothing for a player. */
export function presenceOf(scout: ScoutSummary): string | undefined {
  const npc = npcOf(scout);
  return npc ? NPCS[npc].here : undefined;
}
