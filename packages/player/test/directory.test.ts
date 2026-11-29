import { describe, expect, test } from "bun:test";
import { DIRECTORY_URL, directoryServers } from "../src/directory.js";
import { serverLabel } from "../src/servers.js";

const answer = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("the beacons.gg directory", () => {
  test("lists the servers hosting the game, as it names them, skipping what it cannot", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(
        JSON.stringify({
          servers: [
            {
              origin: "https://a.example",
              host: "a",
              name: "Alpha",
              coverage: ["c2"],
              accessLevel: "request",
              ready: true,
            },
            { origin: "https://b.example", host: "b", ready: false },
            { host: "no-origin" },
            null,
          ],
        }),
      );
    }) as unknown as typeof fetch;
    const list = await directoryServers(fetchImpl);
    expect(urls).toEqual([`${DIRECTORY_URL}?game=elsewhere-mud`]);
    expect(list.map(serverLabel)).toEqual(["Alpha", "b"]);
    expect(list).toEqual([
      {
        origin: "https://a.example",
        host: "a",
        name: "Alpha",
        coverage: ["c2"],
        accessLevel: "request",
        online: true,
      },
      {
        origin: "https://b.example",
        host: "b",
        coverage: [],
        accessLevel: "open",
        online: false,
      },
    ]);
  });

  test("a directory that does not answer is an error, not an empty list", async () => {
    await expect(directoryServers(answer(503, {}))).rejects.toThrow("the directory answered 503");
    expect(await directoryServers(answer(200, {}))).toEqual([]);
  });
});
