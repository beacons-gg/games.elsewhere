/**
 * Import places into the dev Beacon server (`dev/beacon/compose.yaml`), as the world server has
 * them: the Everett area from the public `us-west` Atlas volume, the categories the game reads,
 * no photos.
 *
 *   bun run dev:places          # BEACON_URL=... for a server other than :3011
 *
 * It signs the admin ops with the dev operator wallet that the compose file names. Dev only, so
 * it lives outside `src`, which the image carries.
 */
import { createClient } from "@beaconsgg/client-sdk";
import { encode, neighbors } from "@beaconsgg/geo";
import { walletFromMnemonic } from "@beaconsgg/identity";
import type { PlaceAtlasPreview, PlaceSnapshot } from "@beaconsgg/protocol-types";
import { GAME_SLUG } from "@elsewhere/game";
import { spawnSchema } from "@elsewhere/player";
import { io } from "socket.io-client";

const SERVER = process.env.BEACON_URL ?? "http://localhost:3011";
const LATEST_URL = "https://beacon-r2.northctrl.dev/us-west/latest.json";
/** Around the spawn, as the DM and the host take it (`ELSEWHERE_SPAWN`): Everett unless set. */
const SPAWN = spawnSchema.parse(process.env.ELSEWHERE_SPAWN);
const CATEGORIES = ["park", "nature", "landmark", "history", "culture", "wildlife"];
const OPERATOR = "legal winner thank year wave sausage worth useful legal winner thank yellow";

// The server wants the volume's version directory (it reads <url>/manifest.json); latest.json
// names it.
const res = await fetch(LATEST_URL);
if (!res.ok) throw new Error(`${LATEST_URL}: ${res.status}`);
const latest = (await res.json()) as { version: string };
const volume = LATEST_URL.replace(/latest\.json$/, latest.version);

const client = createClient({ game: GAME_SLUG, connect: io });
const { origin } = await client.addServer(SERVER);
const operator = walletFromMnemonic(OPERATOR);
const admin = <T>(op: string, path: string, params: Record<string, unknown>) =>
  client.postSigned<T>(origin, path, operator, { op, params });

const area = encode(SPAWN, 4);
const cells = [area, ...neighbors(area)];

const { preview } = await admin<{ preview: PlaceAtlasPreview }>(
  "places.atlas.inspect",
  "/places/admin/atlas/inspect",
  { url: volume },
);

const { snapshot } = await admin<{ snapshot: PlaceSnapshot }>(
  "places.atlas.import",
  "/places/admin/atlas/import",
  {
    url: volume,
    publisher: preview.publisher,
    cells,
    categories: CATEGORIES,
    options: { importPhotos: false, requireName: true },
  },
);
console.log(`importing ${cells.length} areas around the spawn from ${volume}`);

for (let i = 0; i < 120; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const { snapshots } = await admin<{ snapshots: PlaceSnapshot[] }>(
    "places.snapshots.fetch",
    "/places/admin/snapshots/fetch",
    { id: snapshot.id },
  );
  const [run] = snapshots;
  if (run?.status === "done") process.exit(0);
  if (run?.status === "failed")
    throw new Error(`the import failed: ${run.error ?? "no reason given"}`);
}
console.error("still importing after four minutes; the server finishes it on its own");
process.exit(1);
