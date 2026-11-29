import { describe, expect, test } from "bun:test";
import { PhraseCipher } from "../src/crypto.js";
import { loadConfig } from "../src/config.js";

const SECRET = "00".repeat(31) + "ff";

describe("PhraseCipher", () => {
  test("round-trips and never repeats a ciphertext", async () => {
    const c = await PhraseCipher.fromHex(SECRET);
    const a = await c.seal("legal winner thank year");
    const b = await c.seal("legal winner thank year");
    expect(a).not.toBe(b);
    expect(a.startsWith("v1.")).toBe(true);
    expect(await c.open(a)).toBe("legal winner thank year");
    expect(await c.open(b)).toBe("legal winner thank year");
  });

  test("a different key cannot open it", async () => {
    const a = await PhraseCipher.fromHex(SECRET);
    const b = await PhraseCipher.fromHex("11".repeat(32));
    const sealed = await a.seal("x");
    await expect(b.open(sealed)).rejects.toThrow();
  });

  test("refuses a short secret", async () => {
    await expect(PhraseCipher.fromHex("abcd")).rejects.toThrow("32 bytes");
  });
});

describe("loadConfig", () => {
  const base = {
    ELSEWHERE_DATABASE_URL: "postgres://u:p@h/db",
    ELSEWHERE_SECRET: SECRET,
    ELSEWHERE_BEACON_SERVERS: "http://localhost:3011, https://beacon.example",
  };

  test("parses servers, spawn and defaults", () => {
    const c = loadConfig(base);
    expect(c.ELSEWHERE_BEACON_SERVERS).toEqual(["http://localhost:3011", "https://beacon.example"]);
    expect(c.ELSEWHERE_SPAWN).toEqual({ lat: 47.979, lng: -122.2021 });
    expect(c.ELSEWHERE_SSH_PORT).toBe(2222);
    // which servers take rooms and show players: unset is every one of them
    expect(c.ELSEWHERE_ROOMS_ON).toBeUndefined();
    expect(c.ELSEWHERE_SEEN_ON).toBeUndefined();
    const narrowed = loadConfig({
      ...base,
      ELSEWHERE_ROOMS_ON: "http://localhost:3011",
      ELSEWHERE_SEEN_ON: " http://localhost:3011 , ",
    });
    expect(narrowed.ELSEWHERE_ROOMS_ON).toEqual(["http://localhost:3011"]);
    expect(narrowed.ELSEWHERE_SEEN_ON).toEqual(["http://localhost:3011"]);
    // the switches players cannot turn on the host's servers: none unless set
    expect(c.ELSEWHERE_LOCKED_SWITCHES).toBeUndefined();
    expect(
      loadConfig({ ...base, ELSEWHERE_LOCKED_SWITCHES: "seen, rooms" }).ELSEWHERE_LOCKED_SWITCHES,
    ).toEqual(["seen", "rooms"]);
    expect(() => loadConfig({ ...base, ELSEWHERE_LOCKED_SWITCHES: "doors" })).toThrow(
      /ELSEWHERE_LOCKED_SWITCHES/,
    );
  });

  test("names every missing variable", () => {
    expect(() => loadConfig({})).toThrow(/ELSEWHERE_DATABASE_URL/);
    expect(() => loadConfig({})).toThrow(/ELSEWHERE_SECRET/);
  });

  test("rejects a bad spawn", () => {
    expect(() => loadConfig({ ...base, ELSEWHERE_SPAWN: "north" })).toThrow();
  });

  test("the DM to follow: given, or empty for none", () => {
    const did = "did:key:z6MksqsPdfsFZgiFLTk1PpJ8CkejVXSMTHhSfDesFVLfCMDs";
    expect(loadConfig(base).ELSEWHERE_DM_DID).toBeUndefined();
    expect(loadConfig({ ...base, ELSEWHERE_DM_DID: "" }).ELSEWHERE_DM_DID).toBeUndefined();
    expect(loadConfig({ ...base, ELSEWHERE_DM_DID: did }).ELSEWHERE_DM_DID).toBe(did);
    expect(() => loadConfig({ ...base, ELSEWHERE_DM_DID: "z6Mk" })).toThrow(/ELSEWHERE_DM_DID/);
  });
});
