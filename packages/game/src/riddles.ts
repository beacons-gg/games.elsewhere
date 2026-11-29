/**
 * The troll's riddle: a puzzle whose answer is a thing. Each day the troll asks one riddle, the
 * same for everyone who follows the DM, and a player who hands it the thing the riddle means is
 * given something from the troll's hoard. The server holds the rule: the riddle room takes only
 * the answer's kind, only so many answerers, and pays each of them once from its pool. The room
 * carries the question as its name, so a session reads the riddle from the room it answers to.
 */
import type { Policy } from "@beaconsgg/protocol-types";
import { deterministicUlid, GAME_SLUG } from "./ids.js";
import { OBJECT_CLASS, type ObjectKindName } from "./objects.js";
import { drawPool, GRANT_POOL, REWARD_KINDS } from "./puzzles.js";
import { rng, seedOf } from "./seed.js";

export const RIDDLE_TYPE = `${GAME_SLUG}-riddle`;
/** How many things a day's riddle has to give, and so how many may answer. */
const RIDDLE_REWARDS = 6;

export interface Riddle {
  question: string;
  answer: ObjectKindName;
}

/** The riddles, one per thing the troll might ask for. Keys and lanterns are never the answer. */
const RIDDLES: readonly Riddle[] = [
  {
    answer: "mushroom",
    question: "What has a cap and no head, and comes up where nothing is sown?",
  },
  { answer: "stone", question: "What has been everywhere the water goes, and never took a step?" },
  { answer: "feather", question: "What falls and never breaks, and makes no sound in falling?" },
  { answer: "bottle", question: "What has a neck and no head, a mouth and no tongue?" },
  { answer: "coin", question: "What is passed from hand to hand and never worn away?" },
  {
    answer: "marble",
    question: "Round as the moon, small as a seed, lost under every bed?",
  },
  { answer: "medal", question: "What is given for a deed and worn for a day?" },
  {
    answer: "berries",
    question: "What stains the hand that takes it and sweetens the mouth?",
  },
  { answer: "fish", question: "What has scales and never weighs, fins and never flies?" },
  { answer: "stew", question: "What is three things, and one thing, and warm?" },
];

/** The day's riddle, the same for everyone who follows this DM. */
export function riddleOf(dmDid: string, day: string): Riddle {
  return rng(seedOf(`riddle:${dmDid}:${day}`)).pick(RIDDLES);
}

export function riddleUnique(dmDid: string, day: string): string {
  return deterministicUlid(`${GAME_SLUG}:riddle:${dmDid}:${day}`);
}

/** Only the answer goes in, from as many as there are rewards; whoever answered collects one. */
export function riddlePolicy(answer: ObjectKindName): Policy {
  return {
    type: RIDDLE_TYPE,
    ops: {
      contribute: { role: "public" },
      collect: { role: "contributor" },
      list: { role: "public" },
    },
    accept: { class: [OBJECT_CLASS], tags: { kind: [answer] }, capacity: RIDDLE_REWARDS },
    maxContributors: RIDDLE_REWARDS,
    grant: { op: "collect", from: GRANT_POOL, count: 1 },
  };
}

/** The day's rewards from the troll's hoard, with ids of the DM's and the day's. */
export function riddleRewards(
  dmDid: string,
  day: string,
): { unique: string; kind: ObjectKindName }[] {
  return drawPool(
    `hoard:${dmDid}:${day}`,
    `riddle:${dmDid}:${day}`,
    "hoard",
    RIDDLE_REWARDS,
    REWARD_KINDS,
  );
}
