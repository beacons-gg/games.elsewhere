/**
 * What to try next, from what is around the player. One line, the most useful thing first. A
 * player who knows the game turns it off in settings.
 */
import type { OpaqueItem } from "@beaconsgg/protocol-types";
import {
  capital,
  npcCalled,
  type NpcName,
  DOOR_TYPE,
  eats,
  doorGrantedTo,
  doorIsOpen,
  doorRewardsLeft,
  grantedTo,
  hasContributed,
  holds,
  FORAGE_TEXT,
  fireOf,
  hearthIsLit,
  isIngredient,
  kindsOf,
  kindWord,
  wordOf,
  objectKindOf,
  objectName,
  objectsIn,
  postcardsOn,
  warmedBy,
  whereabouts,
  whereaboutsText,
} from "@elsewhere/game";
import {
  bowlOwed,
  canHangPot,
  nearbyPlaces,
  type Fishing,
  type Here,
  type View,
} from "@elsewhere/player";

/** A hint: its line, and the command it suggests for Tab to type, where it suggests one. */
export interface Hint {
  text: string;
  command?: string;
}

/** A hint that ends "Try: <command>", with anything after the command said after it. */
function tryThis(lead: string, command: string, after = ""): Hint {
  return { text: `${lead} Try: ${command}${after}`, command };
}

export function hintFor(
  here: Here,
  pack: readonly OpaqueItem[],
  view: View | undefined,
  did: string,
  /** Whether the peddler is here and has not traded with this player this week. */
  peddler = false,
  /** Whether the dog is here. */
  dog = false,
  /** The troll here with a riddle this player has not answered: fed, it has told the answer. */
  troll: false | "riddle" | "fed" = false,
  /**
   * Fishing here: a line out, one ready to draw in, still water and a rod with casts left, or a
   * line left out elsewhere, with `away` the way back to it in words.
   */
  fishing?: Fishing,
  /** An animal here, which would eat anything. */
  animal?: NpcName,
): Hint {
  const said = (text: string): Hint => ({ text });
  if (fishing === "ready") return tryThis("Something tugs the line.", "fish");
  const holdsKey = holds(pack, "key");
  const door = here.door;
  if (door && doorIsOpen(door) && !doorGrantedTo(door, did) && doorRewardsLeft(door) > 0) {
    return tryThis("The door is open.", "open");
  }
  const hearth = here.hearth;
  const food = pack.find(isIngredient);
  if (canHangPot(here, Date.now())) {
    return food
      ? tryThis("A pot would hang well over it.", `cook ${wordOf(food)}`)
      : said("A pot would hang well over it. Something to eat would start a soup.");
  }
  if (here.fire && fireOf(here.fire, Date.now()).burning && !warmedBy(here.fire).includes(did)) {
    return tryThis("The fire is warm.", "warm");
  }
  if (hearth && !grantedTo(hearth, did)) {
    if (bowlOwed(hearth, did)) return tryThis("The pot is ready.", "eat");
    if (food) return tryThis("A hearth.", `cook ${wordOf(food)}`);
  }
  const lying = objectsIn<OpaqueItem>(here.room);
  const keyHere = lying.find((o) => objectKindOf(o.birth) === "key");
  if (door && !doorIsOpen(door)) {
    if (holdsKey) return tryThis("You have a key.", "unlock");
    if (keyHere) return tryThis("A key, and a door.", "take key");
  }
  if (lying[0]) {
    const word = wordOf(lying[0]);
    return tryThis("Something is lying here.", `take ${word}`, ` (${objectName(lying[0])})`);
  }
  const spare = kindsOf(pack).find((k) => k !== "key");
  if (peddler && spare) return tryThis("The peddler is here.", `trade ${kindWord(spare)}`);
  if (troll === "fed") return tryThis("The troll has eaten, and it is talkative.", "talk troll");
  if (troll) {
    const bowl = pack.find((o) => eats("troll", o));
    return bowl
      ? tryThis(
          `The troll is here, and it eyes your ${wordOf(bowl)}.`,
          `give troll ${wordOf(bowl)}`,
        )
      : tryThis("The troll is here, and it has a riddle.", "talk troll");
  }
  // The dog, or else an animal here not fed lately, eyeing something in the pack.
  const eater = dog ? "dog" : animal;
  const treat = eater && pack.find((o) => eats(eater, o));
  if (eater && treat) {
    const word = wordOf(treat);
    return tryThis(`${capital(npcCalled(eater))} is looking at your ${word}.`, `give ${word}`);
  }
  const wall = here.wall;
  if (wall && !hasContributed(wall, did)) {
    return postcardsOn(wall).length > 0
      ? tryThis("A postcard wall.", "read", ", then leave your own: write <words>")
      : tryThis("A bare wall, for postcards.", "write ", "<a few words for whoever comes next>");
  }
  if (door) {
    return doorIsOpen(door)
      ? tryThis("The door stands open, onto somewhere else.", "through")
      : said("This door wants an iron key. Keys lie within a few blocks of a door; keep looking.");
  }
  if (fishing === "out") return said("The line is out. Wait a while, then: fish");
  const away = typeof fishing === "object" ? fishing : undefined;
  if (away?.ready) return said(`Something tugs your line, ${away.away}. Go back to it and: fish`);
  if (fishing === "still") return tryThis("The water is still.", "fish");
  if (view) {
    const doors = [...view.features]
      .filter(([, room]) => room.type === DOOR_TYPE)
      .map(([cell]) => whereabouts(here.cell, cell))
      .filter((w) => w.blocks > 0)
      .sort((a, b) => a.meters - b.meters);
    if (doors[0]) {
      const where = whereaboutsText(doors[0]);
      return said(
        holdsKey
          ? `You have a key, and a door lies ${where}.`
          : `Someone found a door ${where}. Doors want keys.`,
      );
    }
    const place = nearbyPlaces(here.cell, view.places).find((n) => n.offset.blocks > 0);
    if (place) return said(`Try walking to ${place.name}, ${whereaboutsText(place.offset)}.`);
  }
  if (hearth && !hearthIsLit(hearth))
    return said(`A hearth wants three things to eat: ${FORAGE_TEXT}.`);
  if (away) return said(`Your line is out ${away.away}, marked ~ on the map.`);
  return said(
    "Walk with n s e w. On the map ◆ is a real place, ▣ a door, ▲ a hearth, ▤ a postcard wall.",
  );
}
