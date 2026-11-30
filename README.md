# Elsewhere

> Every block of the world is a room. Somebody has to walk into it first.

Elsewhere is a co-op text adventure laid over the real map, played in a terminal, either on your own computer or over SSH. You start near Everett, Washington, and walk the world a block at a time. Every place has a name, a picture and something to find. You cook at hearths with strangers, feed the animals, answer the troll's riddle, go through doors to other cities and put a coin in the week's piggy bank. Things exist exactly once, so what you take, somebody else can't.

![The game: a shore by day, the map with the players and characters nearby, a stray dog looking at your berries, and a troll seen three blocks away](doc/images/main.png)

Elsewhere runs on [Beacon](https://beacons.gg), and is also an example of building a game on it. Every place is a Beacon room, the rules live in room policies the server enforces, and a dungeon master keeps the world moving while nobody is around. Elsewhere has no game backend of its own.

## Play

The easiest way to play is on your own computer. Download Elsewhere for Windows, macOS or Linux from the [releases page](https://github.com/beacons-gg/games.elsewhere/releases) and run it in a terminal.

On Linux:

```sh
chmod +x elsewhere-linux-x64
./elsewhere-linux-x64
```

The downloads aren't signed yet, so macOS and Windows may ask you to approve them once. On macOS, run:

```sh
chmod +x elsewhere-darwin-*
xattr -d com.apple.quarantine elsewhere-darwin-*
```

On Windows, choose **More info**, then **Run anyway**.

The first time, Elsewhere creates your account and keeps it in a file on your computer. Back it up: in the game, enter `settings` then press **P** to show your 12 recovery words. To use the same account on another computer, set `ELSEWHERE_PHRASE` to those words the first time you start it there.

Walk with the arrow keys or `n`, `s`, `e` and `w`. The line under the place suggests what to try next, and `?` lists every command. Run `elsewhere --help` for other options.

![The pack: a brass lantern and a handful of berries, with the lantern's picture, its story and who made it](doc/images/pack.png)

### Play over SSH

Elsewhere also supports the old BBS tradition of door games: games hosted on a remote computer that you enter through a terminal connection. Connect to an Elsewhere host and play without downloading anything.

There's no public host yet, but anyone can run one (see [Run a host](#run-a-host)):

```sh
ssh -p 2222 <the host's address>
```

Your SSH key identifies your account. The host keeps an account for it, and `settings` then **P** shows its recovery words, so you can use the same account with the standalone download too.

Both ways in reach the same shared world. You don't need to run a host or a Beacon server to play.

## How it uses Beacon

Beacon holds the shared world and enforces the rules between players. Elsewhere supplies the game, its characters and the dungeon master, but has no separate game backend.

- **Places are Beacon rooms.** The world is divided into cells about 150 m across. The first player to walk into one places its room, using an ID every game works out the same way. Names, descriptions and pictures come from the cell's seed, or from a real place where the server knows one.
- **Things are signed items.** Each thing exists exactly once. When two players try to take the same thing at the same time, the server gives it to one of them.
- **Puzzles are room policies.** A locked door takes one iron key and then rewards each visitor once. A hearth lights when three things to eat go in, and feeds everyone who contributed. The server enforces these rules for every player.
- **The dungeon master is another player.** It's a daemon with its own Beacon account. It moves characters, leaves supplies at night, pins the day's news and draws the weekly lottery. It has no powers beyond what the server allows.
- **Identity travels with you.** Your Beacon account works across Beacon servers, and you can play on several servers at once.
- **Other games can join the world.** [Watchfire](https://github.com/beacons-gg/games.watchfire)'s fires appear on the map. You can warm your hands at one or hang a pot over it. By default, Elsewhere reads fires from the public Watchfire server, `9q72.beacons.gg`, without creating rooms there.

See [doc/policies.md](doc/policies.md) for the room policies and [doc/world.md](doc/world.md) for how the map becomes a world.

## Run a host

A host is a shared SSH entry point into Elsewhere. It lets people play through a terminal without installing the game themselves. Running one is optional: it connects to existing Beacon servers, and players using the standalone download reach the same world directly.

The host runs as a Docker image, with the SSH game on port `2222`. It stores the accounts used by its SSH players in Postgres, with each recovery phrase sealed using `ELSEWHERE_SECRET`.

```sh
cp .env.example .env
sed -i "s/^ELSEWHERE_SECRET=$/ELSEWHERE_SECRET=$(openssl rand -hex 32)/" .env
docker build -t elsewhere-host .
docker compose up -d host db
ssh -p 2222 localhost
```

Keep a secure backup of `ELSEWHERE_SECRET`. Without it, the host cannot open the accounts it stores.

The example configuration points at local Beacon servers. To join the shared world, set the Beacon servers and dungeon master in `.env`:

```sh
ELSEWHERE_BEACON_SERVERS=https://mnxr.beacons.gg,https://9q72.beacons.gg
ELSEWHERE_ROOMS_ON=https://mnxr.beacons.gg
ELSEWHERE_SEEN_ON=https://mnxr.beacons.gg
ELSEWHERE_DM_DID=did:key:z6MkmCpoHQ3h7P83pDdHpn8nXXwJkqs6H13AkEg4XYwBSLuS
```

The first server is Elsewhere's world. The second is the public Watchfire server, used for the Watchfire integration. Elsewhere reads its fires and lets players warm their hands at them, but creates no rooms there.

You only need your own dungeon master when running a world of your own. See [doc/own-world.md](doc/own-world.md) for setup instructions.

For all configuration options, see [`.env.example`](.env.example), [doc/host.md](doc/host.md) and [doc/dm.md](doc/dm.md).

## Develop

Requires Bun 1.3.14 or later and Docker. Everything installs from npm, including Beacon's SDK (`@beaconsgg/*`).

```sh
bun install
bun run dev:beacon     # Local Beacon servers on :3011 and :3012
bun run dev:places     # Places around the spawn, from the public Atlas volume
cp .env.example .env   # Set ELSEWHERE_SECRET: openssl rand -hex 32
bun run play           # Play on your own terminal
bun run host           # SSH host on :2222 (ssh -p 2222 localhost)
bun run dm             # Dungeon master (requires ELSEWHERE_DM_PHRASE)
bun run gate           # Typecheck, lint, format check and tests
```

The tests run offline against a fake Beacon server. To test two SSH players end to end against the local servers:

```sh
bun run apps/host/test/smoke.ts
```

External pull requests are not currently accepted, but issues and bug reports are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security issue privately, see [SECURITY.md](SECURITY.md).

## Docs

| Doc                              | What it covers                                                 |
| -------------------------------- | -------------------------------------------------------------- |
| [lore.md](doc/lore.md)           | The world's story: hearths, soup, doors and the lottery        |
| [world.md](doc/world.md)         | How the map becomes a world: cells, names, pictures and things |
| [policies.md](doc/policies.md)   | The room policies and rules Beacon enforces                    |
| [dm.md](doc/dm.md)               | The dungeon master, characters, supplies, news and lottery     |
| [host.md](doc/host.md)           | SSH hosting, accounts, settings and sessions                   |
| [play.md](doc/play.md)           | The standalone game, player files and releases                 |
| [own-world.md](doc/own-world.md) | Setting up your own world and dungeon master                   |
| [decisions.md](doc/decisions.md) | The decisions behind the game, with their dates                |

## Credits

City names and positions from [GeoNames](https://www.geonames.org) (CC BY 4.0). Place names from [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL). Each download lists the software inside it in the `THIRD-PARTY-NOTICES.txt` beside it.

## License

[Apache License 2.0](LICENSE). NorthCtrl LLC holds the copyright, as [NOTICE](NOTICE) says.
