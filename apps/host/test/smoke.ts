/**
 * A manual end-to-end check: start the host against the dev Beacon server, connect two SSH
 * clients, walk one of them, and print what each saw. Not a unit test; run it by hand:
 *
 *   bun run apps/host/test/smoke.ts
 *
 * Needs the dev stack (`bun run dev:beacon`). The two players' keys are made in test/keys on the
 * first run (ignored by git).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Client, utils } from "ssh2";
import { loadConfig } from "../src/config.js";
import { startHost } from "../src/server.js";

const config = loadConfig({
  ...process.env,
  // Fixed too: the players below dial the loopback whatever .env binds the host to.
  ELSEWHERE_SSH_HOST: "127.0.0.1",
  ELSEWHERE_SSH_PORT: "2299",
  ELSEWHERE_DATABASE_URL:
    process.env.ELSEWHERE_DATABASE_URL ?? "postgres://elsewhere:elsewhere@127.0.0.1:5433/elsewhere",
  // Fixed, not from .env: the two test players' phrases in the dev database were sealed with it.
  ELSEWHERE_SECRET: "11".repeat(32),
  ELSEWHERE_BEACON_SERVERS: process.env.ELSEWHERE_BEACON_SERVERS ?? "http://localhost:3011",
  ELSEWHERE_HOST_KEY_PATH: "/tmp/elsewhere-smoke-host-key",
});

const running = await startHost(config);
console.log(`host up on ${running.port}`);

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const plain = (s: string) =>
  s
    .replace(new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, "g"), "")
    .replace(new RegExp(`${ESC}\\][^${BEL}]*${BEL}`, "g"), "");

function play(name: string, keyFile: string, lines: string[], ms: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    const out: Buffer[] = [];
    conn
      .on("ready", () => {
        conn.shell(
          { term: "xterm-256color", cols: 100, rows: 32 },
          { env: { COLORTERM: "truecolor" } },
          (err, stream) => {
            if (err) return reject(err);
            stream.on("data", (d: Buffer) => out.push(d));
            let t = 1500;
            for (const line of lines) {
              setTimeout(() => stream.write(line + "\r"), t);
              t += 1200;
            }
            setTimeout(() => {
              stream.end();
              conn.end();
            }, ms);
          },
        );
      })
      .on("close", () => resolve(Buffer.concat(out).toString("utf8")))
      .on("error", reject)
      .connect({
        host: "127.0.0.1",
        port: running.port,
        username: name,
        privateKey: readFileSync(keyFile),
      });
  });
}

const keys = new URL("./keys/", import.meta.url).pathname;
mkdirSync(keys, { recursive: true });
for (const name of ["alex", "bo"]) {
  const file = `${keys}${name}`;
  if (!existsSync(file)) {
    writeFileSync(file, utils.generateKeyPairSync("ed25519", { comment: name }).private, {
      mode: 0o600,
    });
  }
}
const [a, b] = await Promise.all([
  play("alex", `${keys}alex`, ["drop lantern", "i", "take lantern", "look lantern", "n"], 11000),
  play("bo", `${keys}bo`, ["who", "look"], 7000),
]);

for (const [who, text] of [
  ["alex", a],
  ["bo", b],
] as const) {
  const t = plain(text);
  console.log(`\n===== ${who}: ${text.length} bytes =====`);
  // The screen is drawn with cursor moves, so print the distinct words that reached the client.
  const seen = [
    "Elsewhere",
    "Exits",
    "stranger",
    "You go north",
    "Nobody else",
    "Here:",
    "known as Alex",
    "first to come",
    "map",
    "in your pack",
    "You leave a brass lantern",
    "You carry",
    "You take a brass lantern",
    "dented",
    "pack is full",
    "server said no",
    "didn't work",
    "could not enter",
    "presence:",
    "can't",
  ].filter((w) => t.includes(w));
  console.log("saw:", seen.join(" | "));
}
await running.close();
process.exit(0);
