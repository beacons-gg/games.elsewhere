/**
 * Take a postcard down from a wall, as the DM. `bun run dm:takedown <cell>` lists the wall's
 * cards; `bun run dm:takedown <cell> <card>` takes one down, named by the start of its id. Only a
 * wall placed by a host that follows this DM lets it, and the card is gone for everyone.
 */
import { walletFromMnemonic } from "@beaconsgg/identity";
import type { OpaqueItem } from "@beaconsgg/protocol-types";
import { listIn, postcardOf, wallUnique } from "@elsewhere/game";
import { connectServers, createElsewhereClient, objectOps, WorldReader } from "@elsewhere/player";
import { loadConfig } from "./config.js";

const [cell, card] = process.argv.slice(2);
if (!cell) {
  console.error("usage: bun run dm:takedown <cell> [card]");
  process.exit(2);
}
const config = loadConfig();
const client = createElsewhereClient();
const servers = await connectServers(client, config.ELSEWHERE_BEACON_SERVERS);
const wallet = walletFromMnemonic(config.ELSEWHERE_DM_PHRASE);
const world = new WorldReader(client, servers);
const wall = await world.resolveAny(wallUnique(cell));
if (!wall) {
  console.error(`No wall has been placed at ${cell}.`);
  process.exit(1);
}
const role = wall.policy.ops.take?.role;
const mine = Array.isArray(role) && role.includes(wallet.account.did);
// Every item on the wall, readable card or not: a malformed one takes room all the same.
const items = listIn<OpaqueItem>(wall.state, "contents");
if (!card) {
  if (items.length === 0) console.log("The wall is bare.");
  for (const item of items) {
    const c = postcardOf(item);
    console.log(
      c
        ? `${item.unique}  ${c.day}  ${c.from ?? "unsigned"}  ${c.by ?? "?"}\n  ${c.text}`
        : `${item.unique}  (not a readable postcard)  ${item.owner ?? "?"}`,
    );
  }
  if (!mine) console.log("This DM may not take cards down from this wall.");
  process.exit(0);
}
const wanted = card.toUpperCase();
const matches = items.filter((i) => i.unique.startsWith(wanted));
if (matches.length !== 1) {
  console.error(
    matches.length
      ? `${card} names ${matches.length} cards; give more of the id.`
      : `No card ${card}.`,
  );
  process.exit(1);
}
if (!mine) {
  console.error(
    "This wall was placed by a host that follows another DM, or none; it cannot be done.",
  );
  process.exit(1);
}
const found = matches[0]!;
try {
  await objectOps(client, wallet, (id) => world.originOf(id)).take(wall, found.unique);
} catch (err) {
  console.error(`The server refused: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
console.log(`Taken down: ${postcardOf(found)?.text ?? found.unique}`);
process.exit(0);
