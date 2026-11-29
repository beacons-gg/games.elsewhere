import { walletFromMnemonic } from "@beaconsgg/identity";
import { connectServers, createElsewhereClient } from "@elsewhere/player";
import { loadConfig } from "./config.js";
import { DungeonMaster } from "./dm.js";

const config = loadConfig();
const client = createElsewhereClient();
const servers = await connectServers(client, config.ELSEWHERE_BEACON_SERVERS);
const wallet = walletFromMnemonic(config.ELSEWHERE_DM_PHRASE);
const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

const dm = new DungeonMaster({
  client,
  servers,
  wallet,
  spawn: config.ELSEWHERE_SPAWN,
  reach: config.ELSEWHERE_DM_REACH,
  log,
});
log(`elsewhere dm   ${dm.did}`);
log(`world          ${servers.map((s) => s.origin).join(", ")}`);

let running = false;
const tick = async () => {
  if (running) return;
  running = true;
  try {
    const r = await dm.tick();
    log(
      `tick  explored ${r.explored}  walking ${r.walked.join(" ") || "nobody"}  animals ${r.animals.reported} in ${r.animals.areas} areas, ${r.animals.answered} fed  drawn ${r.drawn}  supplied ${r.supplied}${r.pinned ? "  pinned the notice" : ""}${r.fixtures.map((f) => `  set up the ${f}`).join("")}`,
    );
  } catch (err) {
    log(`tick failed: ${String(err)}`);
  } finally {
    running = false;
  }
};
await tick();
const timer = setInterval(() => void tick(), config.ELSEWHERE_DM_TICK);

const stop = () => {
  clearInterval(timer);
  log("withdrawing the characters");
  void dm.stop().finally(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
