import { describe, expect, test } from "bun:test";
import { createRecoveryPhrase } from "@beaconsgg/identity";
import { loadConfig } from "../src/config.js";

const DEV = {
  servers: "http://localhost:3011",
  roomsOn: "",
  seenOn: "",
  locked: "",
  dmDid: "",
  version: "dev",
};
const BUILT = {
  servers: "https://world.example",
  roomsOn: "https://world.example",
  seenOn: "https://world.example",
  locked: "seen",
  dmDid: "did:key:z6MkDm",
  version: "v1",
};

describe("the local client's config", () => {
  test("needs nothing: the build's servers and DM, the default spawn, the platform's home", () => {
    const dev = loadConfig({}, DEV);
    expect(dev.ELSEWHERE_BEACON_SERVERS).toEqual(["http://localhost:3011"]);
    expect(dev.ELSEWHERE_SPAWN).toEqual({ lat: 47.979, lng: -122.2021 });
    expect(dev.ELSEWHERE_DM_DID).toBeUndefined();
    expect(dev.ELSEWHERE_HOME).toBeUndefined();
    expect(dev.ELSEWHERE_PHRASE).toBeUndefined();
    const built = loadConfig({}, BUILT);
    expect(built.ELSEWHERE_BEACON_SERVERS).toEqual(["https://world.example"]);
    expect(built.ELSEWHERE_ROOMS_ON).toEqual(["https://world.example"]);
    expect(built.ELSEWHERE_SEEN_ON).toEqual(["https://world.example"]);
    expect(dev.ELSEWHERE_ROOMS_ON).toBeUndefined(); // empty: every server
    expect(built.ELSEWHERE_DM_DID).toBe("did:key:z6MkDm");
  });

  test("the environment says otherwise; an empty value is the build's again", () => {
    const c = loadConfig(
      {
        ELSEWHERE_BEACON_SERVERS: "https://a.example, https://b.example",
        ELSEWHERE_DM_DID: "did:key:z6MkAbc",
        ELSEWHERE_HOME: "/tmp/elsewhere",
        ELSEWHERE_PHRASE: "",
      },
      BUILT,
    );
    expect(c.ELSEWHERE_BEACON_SERVERS).toEqual(["https://a.example", "https://b.example"]);
    expect(c.ELSEWHERE_DM_DID).toBe("did:key:z6MkAbc");
    expect(c.ELSEWHERE_HOME).toBe("/tmp/elsewhere");
    expect(c.ELSEWHERE_PHRASE).toBeUndefined();
    const empty = loadConfig({ ELSEWHERE_BEACON_SERVERS: "", ELSEWHERE_DM_DID: "" }, BUILT);
    expect(empty.ELSEWHERE_BEACON_SERVERS).toEqual(["https://world.example"]);
    // servers of your own leave the build's lists behind: they named the build's servers
    const own = loadConfig({ ELSEWHERE_BEACON_SERVERS: "http://localhost:3011" }, BUILT);
    expect(own.ELSEWHERE_ROOMS_ON).toBeUndefined();
    expect(own.ELSEWHERE_SEEN_ON).toBeUndefined();
    expect(own.ELSEWHERE_LOCKED_SWITCHES).toBeUndefined();
    expect(empty.ELSEWHERE_LOCKED_SWITCHES).toEqual(["seen"]);
    expect(empty.ELSEWHERE_DM_DID).toBe("did:key:z6MkDm");
    expect(() => loadConfig({ ELSEWHERE_DM_DID: "nope" }, BUILT)).toThrow();
    expect(() => loadConfig({ ELSEWHERE_PHRASE: "not words" }, BUILT)).toThrow("ELSEWHERE_PHRASE");
    expect(
      loadConfig({ ELSEWHERE_PHRASE: ` ${createRecoveryPhrase()} ` }, BUILT).ELSEWHERE_PHRASE,
    ).toMatch(/^\S+( \S+){11}$/);
  });
});
