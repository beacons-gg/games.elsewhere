import { loadConfig } from "./config.js";
import { startHost } from "./server.js";

const config = loadConfig();
const running = await startHost(config);
console.log(`elsewhere host  ssh://${running.host}:${running.port}`);
for (const fp of running.fingerprints) console.log(`host key        ${fp}`);

const stop = () => {
  console.log("closing");
  void running.close().finally(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
