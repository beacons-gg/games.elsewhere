# Elsewhere

> Every block of the world is a room. Somebody has to walk into it first.

Elsewhere is a co-op text adventure laid over the real map, played in a terminal, either on your own computer or over SSH. You start near Everett, Washington, and walk the world a block at a time. Every place has a name, a picture and something to find. You cook at hearths with strangers, feed the animals, answer the troll's riddle, go through doors to other cities and put a coin in the week's piggy bank. Things exist exactly once, so what you take, somebody else can't.

![The game: a shore at midday, the map with the players and characters nearby, a stray dog looking at your berries, and a troll seen three blocks away](doc/images/main.png)

Elsewhere runs on [Beacon](https://beacons.gg), and it's also an example of building a game on it. Every place is a Beacon room, the rules live in room policies the server enforces, and a dungeon master keeps the world moving while nobody is in it. Elsewhere has no game backend of its own.

## Play

The easiest way to play is on your own computer. Download Elsewhere for Windows, macOS or Linux from the [latest release](https://github.com/beacons-gg/games.elsewhere/releases/latest) and run it in a terminal. On Linux:

```sh
chmod +x elsewhere-linux-x64
./elsewhere-linux-x64
```

The downloads aren't signed yet, so macOS and Windows ask once. On macOS, make it executable as above and run `xattr -d com.apple.quarantine elsewhere-darwin-*` before you start it. On Windows, choose **More info**, then **Run anyway**.

The first time, Elsewhere makes your account and keeps it in a file of your own. Back it up: in the game, `settings` then **P** shows your 12 recovery words. To play as yourself on another computer, set `ELSEWHERE_PHRASE` to them the first time you start it there. Run `elsewhere --help` for the rest.

Walk with the arrow keys or `n`, `s`, `e` and `w`. The line under the place always says what to try next, and `?` lists every command.

![The pack: a brass lantern and a handful of berries, with the lantern's picture, its story and who made it](doc/images/pack.png)

### Play over SSH

Elsewhere also runs on an SSH host, so you can play without downloading anything. There's no public host yet, but anyone can run one (see [Run a host](#run-a-host)):

```sh
ssh -p 2222 <the host's address>
```

Your SSH key is your login. The host keeps an account for it, and `settings` then **P** shows its recovery words, so you can take the account to the download too.

Both ways in reach the same shared world. You don't need to run a host or a Beacon server to play.

## How it uses Beacon

Everything that matters between players is held by Beacon servers, so the game needs no server of its own:

- **A place is a Beacon room.** The world is cut into cells about 150 m across. The first player to walk into one places its room, with an id every game works out the same way, so a cell never gets two. Names, descriptions and pictures come from the cell's seed, or from a real place where the server knows one.
- **Things are signed items.** A thing exists once. When two players take it at the same moment, the server gives it to one of them.
- **Puzzles are room policies.** A locked door takes one iron key and then rewards each visitor once. A hearth lights when three things to eat go in, and feeds everyone who gave. The server enforces these rules for every player, so a modified game can't break them.
- **The dungeon master is just another player.** It is a daemon with a Beacon account of its own. It walks the characters, leaves supplies at night, pins the day's news and draws the weekly lottery. It has no power the server doesn't give it.
- **Your identity is a Beacon account.** It works on every Beacon server, and you can play on several servers at once.
- **Other games can join in.** [Watchfire](https://github.com/beacons-gg/games.watchfire)'s fires show on the map, and you can warm your hands at one or hang a pot over it. By default the game reads them from the public Watchfire server, `9q72.beacons.gg`, where it makes no rooms of its own.

[doc/policies.md](doc/policies.md) has every room's policy, and [doc/world.md](doc/world.md) how the world is made from the map.

## Run a host

A host is an SSH entry point into Elsewhere. Running one is optional: it connects to existing Beacon servers, and players with the download reach the same world directly.

The host runs as one Docker image, with the SSH game on port `2222`. It keeps its players' accounts in its own Postgres, with each recovery phrase sealed by `ELSEWHERE_SECRET`.

```sh
cp .env.example .env
sed -i "s/^ELSEWHERE_SECRET=$/ELSEWHERE_SECRET=$(openssl rand -hex 32)/" .env
docker build -t elsewhere-host .
docker compose up -d host db
ssh -p 2222 localhost
```

Keep a secure backup of `ELSEWHERE_SECRET`. Without it, nobody can open the accounts the host keeps.

`.env.example` points at local Beacon servers. To join the shared world, set its servers and its dungeon master in `.env`:

```sh
ELSEWHERE_BEACON_SERVERS=https://mnxr.beacons.gg,https://9q72.beacons.gg
ELSEWHERE_ROOMS_ON=https://mnxr.beacons.gg
ELSEWHERE_SEEN_ON=https://mnxr.beacons.gg
ELSEWHERE_DM_DID=did:key:z6MkmCpoHQ3h7P83pDdHpn8nXXwJkqs6H13AkEg4XYwBSLuS
```

The first server is Elsewhere's. The second is the public Watchfire server, the default for the Watchfire integration: the game reads its fires and warms hands at them, but makes no rooms there. Only a world of your own needs a dungeon master of its own: [doc/own-world.md](doc/own-world.md) sets one up.

For every setting, see [`.env.example`](.env.example), [doc/host.md](doc/host.md) and [doc/dm.md](doc/dm.md).

## Develop

You'll need Bun 1.3.14 or later and Docker. Everything installs from npm, including Beacon's SDK (`@beaconsgg/*`).

```sh
bun install
bun run dev:beacon     # local Beacon servers on :3011 (the world) and :3012 (a members-only realm)
bun run dev:places     # the places around the spawn, from the public Atlas volume
cp .env.example .env   # then set ELSEWHERE_SECRET: openssl rand -hex 32
bun run play           # the game on your own terminal
bun run host           # or the SSH host on :2222 (ssh -p 2222 localhost)
bun run dm             # the dungeon master, with ELSEWHERE_DM_PHRASE set
bun run gate           # typecheck, lint, format check and tests
```

The tests run offline, over a fake Beacon server. `bun run apps/host/test/smoke.ts` plays two SSH players end to end against the local servers.

```text
packages/game     The world model, pure TypeScript: cells, seeds, names, policies, pictures
packages/player   What a player does, over the Beacon SDK: reading the world, moving, taking
packages/screen   What a player sees: the terminal screen (OpenTUI), its commands and hints
apps/play         The game on your own terminal, built as one executable per platform
apps/host         The SSH host and the accounts it keeps
apps/dm           The dungeon master
dev/beacon        Local Beacon servers for development
```

External pull requests are not currently accepted, but issues and bug reports are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security issue privately, see [SECURITY.md](SECURITY.md).

## Docs

| Doc                                  | What it covers                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------ |
| [lore.md](doc/lore.md)               | The world's story and shape: hearths, soup, doors, the lottery, and the words we use |
| [world.md](doc/world.md)             | How the world is made from the map: cells, names, pictures, things, and the pack     |
| [policies.md](doc/policies.md)       | Every room Elsewhere places, and the rules the Beacon server enforces on it          |
| [dm.md](doc/dm.md)                   | The dungeon master: its characters, supplies, news, stall, riddle, and lottery       |
| [host.md](doc/host.md)               | The SSH host: accounts, settings, servers, and how a session runs                    |
| [play.md](doc/play.md)               | The game on your own computer: the player's file, settings, and releases             |
| [own-world.md](doc/own-world.md)     | A world of your own: a Beacon server, a spawn, a dungeon master, and a way in        |
| [decisions.md](doc/decisions.md)     | The decisions behind the game, with their dates                                      |

## Credits

City names and positions from [GeoNames](https://www.geonames.org) (CC BY 4.0). Place names from [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL). Each download lists the software inside it in the `THIRD-PARTY-NOTICES.txt` beside it.

## License

[Apache License 2.0](LICENSE). NorthCtrl LLC holds the copyright, as [NOTICE](NOTICE) says.
