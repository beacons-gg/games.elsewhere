/**
 * The help screens: their own screens, like a door game's, not lines in the history. Help is what
 * a player needs to start: what to do, the map's marks and the commands, with the ways to type
 * faster after them. The world screen, a key away, tells how the world works for whoever wants
 * more. Both are taller than a small terminal, so the text scrolls with the arrow keys.
 */
import type { ScrollBoxRenderable } from "@opentui/core";
import {
  COINS_PER_LEVEL,
  FEAST_COOKS,
  HEARTH_NEEDS,
  listText,
  PACK_CAPACITY,
  PACK_START,
  SOUP_LEVEL_MAX,
  standBowls,
} from "@elsewhere/game";
import type { RefObject } from "react";
import { COMMAND_GROUPS, COMMANDS, helpAlias } from "../commands.js";
import { PLACE_CREDITS } from "../place.js";
import { GLYPH, LEGEND } from "./MapPane.js";
import { ScrollPage } from "./ScrollPage.js";

const HEADING = "#9ad";
const TEXT = "#ddd";

function Heading({ children }: { children: string }) {
  return (
    <text marginTop={1} fg={HEADING}>
      {children}
    </text>
  );
}

/** Lines that each start with a mark, as a short list. */
function Points({ lines }: { lines: readonly string[] }) {
  return (
    <box flexDirection="column">
      {lines.map((line) => (
        <box key={line} flexDirection="row">
          <text fg={HEADING}>{"• "}</text>
          <text fg={TEXT} wrapMode="word" flexGrow={1} flexShrink={1}>
            {line}
          </text>
        </box>
      ))}
    </box>
  );
}

/** What to do first, in a few lines. */
const START = [
  "Walk with n s e w or the arrow keys. The map shows what is around you.",
  "Pick up what you find: take <thing>. Things to eat grow everywhere.",
  `At a hearth ${GLYPH.hearth.ch}, cook <thing> puts it in the pot; cook alone opens your pack to choose. ${HEARTH_NEEDS} things make soup; then eat.`,
  "Give soup away to the animals and characters you meet: give opens your pack, to choose what and who.",
  "Or say it: give cat soup 3, give Long Lane soup to the dog. A soup goes by its level or its place.",
  `Find a key and a door ${GLYPH.door.ch}. Unlock it, go through, and you are in another city.`,
  "The line under the picture suggests what to try next.",
];

/** The ways to type faster. */
const TYPING = [
  "Tab finishes a command or a name. On an empty line it types the suggestion.",
  "↑ ↓ with something typed: earlier commands that begin the same way.",
  "Ctrl+R or history: every command you typed. Enter runs one again.",
  "!! runs your last command again; !cook the last that began with cook.",
  "<thing> must be given; [thing] may be left out. A thing goes by any word of its name.",
  "The gray words after a command are other words for it. Whispers are never kept.",
];

export function Help({ scroll }: { scroll: RefObject<ScrollBoxRenderable | null> }) {
  const width = Math.max(...COMMANDS.map((c) => c.usage.length + helpAlias(c).length));
  const half = Math.ceil(LEGEND.length / 2);
  return (
    <ScrollPage
      scroll={scroll}
      keys={[
        ["↑ ↓", "scroll"],
        ["w", "the world"],
        ["any other key", "back"],
      ]}
    >
      <ascii-font text="ELSEWHERE" font="tiny" color="#f5c542" />
      <text fg={TEXT} wrapMode="word">
        Walk the real world, cook soup with others, and give it away.
      </text>
      <Heading>Getting started</Heading>
      <Points lines={START} />
      <Heading>The map</Heading>
      <box flexDirection="row">
        {[LEGEND.slice(0, half), LEGEND.slice(half)].map((column, i) => (
          <box key={i} flexDirection="column" width={34}>
            {column.map((mark) => (
              <text key={mark.what} wrapMode="none">
                <span fg={mark.fg}>{mark.ch}</span>
                <span fg={TEXT}>{` ${mark.what}`}</span>
              </text>
            ))}
          </box>
        ))}
      </box>
      {COMMAND_GROUPS.map((group) => (
        <box key={group.name} flexDirection="column">
          <Heading>{group.name}</Heading>
          {group.commands.map((c) => (
            <text key={c.usage} wrapMode="none">
              <span fg="#f5c542">{c.usage}</span>
              <span fg="#7a7a7a">{helpAlias(c).padEnd(width + 2 - c.usage.length)}</span>
              <span fg={TEXT}>{c.what}</span>
            </text>
          ))}
        </box>
      ))}
      <Heading>Typing faster</Heading>
      <Points lines={TYPING} />
      <Heading>Credits</Heading>
      <text fg={TEXT} wrapMode="word">
        {PLACE_CREDITS}
      </text>
    </ScrollPage>
  );
}

/** The levels of soup that make a stand. */
const STAND_LEVELS = Array.from({ length: SOUP_LEVEL_MAX }, (_, i) => i + 1).filter(
  (level) => standBowls(level) > 0,
);

/** How the world works, for a player who wants more than the help. */
const WORLD: [string, readonly string[]][] = [
  [
    "The world",
    [
      "There is no electricity. People live far apart, and they want to come together.",
      "The hearth is where the food and the light are, so it is where people meet.",
      "The only magic is travel, and it happens through doors.",
      "The map is the real world, cut into small cells. The first to walk into a cell finds it.",
      "A block is one cell of the map. Animals and characters tell how far in blocks, not miles or km.",
    ],
  ],
  [
    "Soup",
    [
      `A hearth's pot takes ${HEARTH_NEEDS} things to eat, from anyone. Everyone who put something in gets a bowl.`,
      "Cooked alone, a bowl is level 1. Cooked with someone else, it is level 2.",
      `Levels ${STAND_LEVELS[0] ?? SOUP_LEVEL_MAX} to ${SOUP_LEVEL_MAX} come only from the lottery.`,
      "Each hearth's soup is named for its place. Your cookbook keeps every bowl you ate, and with whom.",
      `${FEAST_COOKS} cooks or more filling one pot make a feast, and the news tells of it.`,
    ],
  ],
  [
    "Giving soup away",
    [
      "Animals, the dog and the troll take food. Animals always thank you; fed soup, one may show the way to a door or the piggy bank, or leave a coin.",
      "An animal answers a minute or two after it eats, in green. Walk on if you like: it finds you anywhere within a few km.",
      "A level 2 soup earns a key from an animal: cooking together is how doors open.",
      `A level ${listText(STAND_LEVELS.map(String), "or")} soup, given to an animal, becomes a soup stand of ${listText(
        STAND_LEVELS.map((l) => String(standBowls(l))),
        "or",
      )} free bowls that it runs.`,
      "Anyone may take one bowl from a stand, but not the one who set it up. It is gone when empty.",
      "The troll, fed soup, tells the answer to its riddle.",
      "Every soup given counts on the month's leaderboard (givers); a stand counts all its bowls.",
    ],
  ],
  [
    "Doors",
    [
      "Doors are the only way to travel. A key lies within a few blocks of each door.",
      "Whoever unlocks a door opens it for everyone, who may each take one thing from inside.",
      "The first through an open door picks the city it leads to, for a month or more. look door tells where.",
      "There is no way back but another door.",
    ],
  ],
  [
    "Piggy banks and the lottery",
    [
      "There is one piggy bank hidden in each area some 40 km across. Animals fed soup sometimes give clues to it.",
      "Your first coin in enters you in the week's draw. More coins raise the prize.",
      `A bank's level is one per ${COINS_PER_LEVEL} coins, up to ${SOUP_LEVEL_MAX}: the prize is a soup of that level.`,
      "When the week turns, one entrant of each bank wins. Take the prize with claim, from anywhere.",
      "The DM whispers the winner, and everyone hears who won: on arriving, on the board, from the peddler and the lamplighter. winners lists the last few weeks.",
    ],
  ],
  [
    "Weeks and days",
    [
      "Hearths are new each week, and pots start empty. An open door stays open, and leads to the same city, for a month or more.",
      "The troll asks a new riddle each day.",
      "Animals come back to the same area all week, so you meet the same gray cat again.",
    ],
  ],
  [
    "Your pack",
    [
      `It starts with ${PACK_START} slots and grows to ${PACK_CAPACITY}.`,
      "What you do earns stitches: hands warmed, a riddle answered, a feast, new ground, fish, bowls, doors and trades.",
      "Each slot costs as many stitches as the last, or more.",
    ],
  ],
  [
    "Beacons and whispers",
    [
      "beacon lights a light where you stand, for an hour, so others can find you.",
      "beacons lists the ones burning around. track <who> follows one: which way and how far shows under the history.",
      "whisper <who> <words> reaches a player you have met, wherever they are.",
    ],
  ],
];

export function World({ scroll }: { scroll: RefObject<ScrollBoxRenderable | null> }) {
  return (
    <ScrollPage
      scroll={scroll}
      keys={[
        ["↑ ↓", "scroll"],
        ["?", "help"],
        ["any other key", "back"],
      ]}
    >
      <ascii-font text="THE WORLD" font="tiny" color="#f5c542" />
      {WORLD.map(([title, lines]) => (
        <box key={title} flexDirection="column">
          <Heading>{title}</Heading>
          <Points lines={lines} />
        </box>
      ))}
    </ScrollPage>
  );
}
