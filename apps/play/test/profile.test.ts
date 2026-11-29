import { describe, expect, test } from "bun:test";
import { createRecoveryPhrase, walletFromMnemonic } from "@beaconsgg/identity";
import { emptyTally } from "@elsewhere/game";
import { mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { openProfile, profilePath, renameRetrying, saveProfile } from "../src/profile.js";

const scratch = () => mkdtemp(join(tmpdir(), "elsewhere-play-"));

describe("the player's file", () => {
  test("lives where the platform keeps such things, or where ELSEWHERE_HOME says", () => {
    const under = (...parts: string[]) => join(...parts, "elsewhere", "player.json");
    expect(profilePath("/tmp/x")).toBe(join("/tmp/x", "player.json"));
    expect(profilePath(undefined, "linux", { XDG_CONFIG_HOME: "/cfg" })).toBe(under("/cfg"));
    // an empty XDG_CONFIG_HOME is as good as none, as the spec says
    expect(profilePath(undefined, "linux", { XDG_CONFIG_HOME: "" })).toBe(
      under(homedir(), ".config"),
    );
    expect(profilePath(undefined, "darwin", {})).toBe(
      under(homedir(), "Library", "Application Support"),
    );
    expect(profilePath(undefined, "win32", { APPDATA: "C:\\Users\\a\\AppData\\Roaming" })).toBe(
      under("C:\\Users\\a\\AppData\\Roaming"),
    );
    expect(profilePath(undefined, "win32", { APPDATA: "" })).toBe(
      under(homedir(), "AppData", "Roaming"),
    );
  });

  test("the first run makes an account and keeps it for the next, readable by the player alone", async () => {
    const path = join(await scratch(), "deeper", "player.json");
    const first = await openProfile(path, undefined);
    expect(first.profile).toMatchObject({
      displayName: null,
      units: "km",
      hints: true,
      picture: "color",
      servers: [],
      homeCell: null,
      recipes: [],
      tally: emptyTally(),
    });
    if (process.platform !== "win32") expect((await stat(path)).mode & 0o777).toBe(0o600);
    const again = await openProfile(path, createRecoveryPhrase()); // ignored on a later run
    expect(again.wallet.account.did).toBe(first.wallet.account.did);
    expect(again.profile.phrase).toBe(first.profile.phrase);
  });

  test("a phrase given on the first run is the account played as", async () => {
    const path = join(await scratch(), "player.json");
    const phrase = createRecoveryPhrase();
    const { wallet } = await openProfile(path, phrase);
    expect(wallet.account.did).toBe(walletFromMnemonic(phrase).account.did);
  });

  test("settings saved are settings read back; a file that is not a player's is refused", async () => {
    const path = join(await scratch(), "player.json");
    const { profile } = await openProfile(path, undefined);
    profile.displayName = "alex";
    profile.units = "mi";
    profile.servers = ["http://localhost:3012"];
    profile.homeCell = "c23nb62w";
    profile.recipes = [
      {
        dish: "Long Lane soup",
        cell: "c23nb62w",
        ingredients: ["herb"],
        cooks: ["bo"],
        strangers: 0,
        day: "2026-11-20",
      },
    ];
    await saveProfile(path, profile);
    expect((await openProfile(path, undefined)).profile).toEqual(profile);
    expect(JSON.parse(await readFile(path, "utf8")).displayName).toBe("alex");
    // a file from before American English: its "colour" picture is read as "color"
    await writeFile(path, JSON.stringify({ ...profile, picture: "colour" }));
    expect((await openProfile(path, undefined)).profile.picture).toBe("color");
    await writeFile(path, JSON.stringify({ phrase: "nope" }));
    await expect(openProfile(path, undefined)).rejects.toThrow("is not a player's file");
  });

  test("saves at once land one at a time, the last one last, with no scratch file left", async () => {
    const dir = await scratch();
    const path = join(dir, "player.json");
    const { profile } = await openProfile(path, undefined);
    // a bowl ladled saves the cookbook and the tally together; here, twenty saves at once
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => {
        profile.displayName = `name ${i}`;
        return saveProfile(path, profile);
      }),
    );
    expect(JSON.parse(await readFile(path, "utf8")).displayName).toBe("name 19");
    expect((await readdir(dir)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  test("a rename Windows refuses while the file is busy is tried again; other errors are not", async () => {
    const busy = (code: string) => Object.assign(new Error(code), { code });
    let calls = 0;
    await renameRetrying("a", "b", async () => {
      if (++calls < 3) throw busy("EPERM");
    });
    expect(calls).toBe(3);
    // a file that is not there is not busy: it fails at once
    calls = 0;
    const missing = renameRetrying("a", "b", async () => {
      calls++;
      throw busy("ENOENT");
    });
    await expect(missing).rejects.toThrow("ENOENT");
    expect(calls).toBe(1);
    // busy for good: it gives up after its tries
    calls = 0;
    const stuck = renameRetrying(
      "a",
      "b",
      async () => {
        calls++;
        throw busy("EBUSY");
      },
      3,
    );
    await expect(stuck).rejects.toThrow("EBUSY");
    expect(calls).toBe(3);
  });
});
