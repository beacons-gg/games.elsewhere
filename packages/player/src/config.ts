/**
 * The environment fields every Elsewhere process shares, as zod schemas to compose into an app's
 * own, and one way of reading them so every process reports a bad value the same way.
 */
import { walletFromMnemonic } from "@beaconsgg/identity";
import { parseLatLng } from "@elsewhere/game";
import { normalizeServerUrl } from "@beaconsgg/client-sdk";
import { z } from "zod";

/** An optional variable: absent or empty means not set, since an env file keeps empty lines. */
export function unset<T extends z.ZodType>(schema: T) {
  return z.preprocess((v) => (v === "" ? undefined : v), schema.optional());
}

/** A recovery phrase that opens an account. */
export const recoveryPhraseSchema = z
  .string()
  .trim()
  .min(1)
  .superRefine((phrase, ctx) => {
    try {
      walletFromMnemonic(phrase);
    } catch (err) {
      ctx.addIssue({ code: "custom", message: String(err) });
    }
  });

/** A Beacon account's DID. */
export const didSchema = z.string().startsWith("did:key:");

/** A comma-separated list, trimmed, empties dropped. */
const commaList = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** Beacon servers, comma-separated, most trusted first. */
export const beaconServersSchema = z
  .string()
  .transform(commaList)
  .pipe(z.array(z.string().url()).min(1));

/** Server addresses, comma-separated, possibly none, as origins: a list that narrows something. */
export const addressListSchema = z
  .string()
  .transform((s) => commaList(s).map((x) => normalizeServerUrl(x) ?? x));

/** A player's choice on a server: either switch, or both. */
export const useChoiceSchema = z.object({
  rooms: z.boolean().optional(),
  seen: z.boolean().optional(),
});
export type UseChoice = z.infer<typeof useChoiceSchema>;
/** The player's choices by origin: only the servers and switches they chose. */
export const serverUseSchema = z.record(z.string(), useChoiceSchema);

/** The two things a player uses a server for, beyond reading it. */
export const SWITCHES = ["rooms", "seen"] as const;
export type Switch = (typeof SWITCHES)[number];

/** The switches a host keeps on its own servers, comma-separated: `rooms`, `seen`, both, or none. */
export const lockedSwitchesSchema = z
  .string()
  .transform(commaList)
  .pipe(z.array(z.enum(SWITCHES)));

/** A point as `lat,lng`. */
export const latLngSchema = z.string().transform((s, ctx) => {
  try {
    return parseLatLng(s);
  } catch (err) {
    ctx.addIssue({ code: "custom", message: String(err) });
    return z.NEVER;
  }
});

/** Where new players start, and where the board stands. Everett, WA by default. */
export const spawnSchema = z.string().default("47.979,-122.2021").pipe(latLngSchema);

/** Parse the environment with a schema, or throw one message that names every bad field. */
export function loadEnv<T extends z.ZodType>(
  label: string,
  schema: T,
  env: Record<string, string | undefined> = process.env,
): z.infer<T> {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`${label} config:\n${lines.join("\n")}`);
  }
  return parsed.data as z.infer<T>;
}
