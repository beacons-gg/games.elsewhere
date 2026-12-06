[![Elsewhere: a co-op text adventure on the beacons.gg network](doc/images/header.png)](https://beacons.gg/games/elsewhere-mud)

> The world is a dungeon. Seems like a good time to make soup.

Elsewhere is a co-op text adventure played in a terminal, set across a world built from the real map. Explore, find supplies, meet wandering characters and other players, and discover the things hidden along the way.

At a hearth, three things make a pot of soup. Cook with someone else and you make something better. Give soup to the animals you meet, open doors with the keys you earn, and leave free bowls for whoever comes after you.

It's a shared world. Things exist once, places keep what you leave in them, and there's always someone or something out there to find.

![The game: a shore by day, the map with the players and characters nearby, a stray dog looking at your berries, and a troll seen three blocks away](doc/images/main.png)

Elsewhere is built on [Beacon](https://beacons.gg), an open server network for games played at real places. It's both a playable game and an example of what can be built with Beacon. See [Elsewhere on beacons.gg](https://beacons.gg/games/elsewhere-mud).

## Play

The easiest way to play is to download Elsewhere for Windows, macOS, or Linux from the [releases page](https://github.com/beacons-gg/games.elsewhere/releases). Run it in a terminal.

On Linux:

```sh
chmod +x elsewhere-linux-x64
./elsewhere-linux-x64
```

The macOS and Windows downloads are signed. On macOS, open the zip, then run:

```sh
./elsewhere-darwin-arm64
```

On an Intel Mac, it's `elsewhere-darwin-x64`.

On Windows, run `elsewhere-win32-x64.exe`. If Windows warns about a new download, choose **More info**, then **Run anyway**.

Move with the arrow keys or `n`, `s`, `e`, and `w`. Type `?` to see the available commands. The game also has hints to help you figure out what to do next.

Your first run creates your account and stores it on your computer. Keep a backup of your recovery words: in the game, enter `settings` and press **P** to show them. To play as the same account on another computer, set `ELSEWHERE_PHRASE` to those words the first time you run Elsewhere there.

![The pack: a brass lantern and a handful of berries, with the lantern's picture, its story and who made it](doc/images/pack.png)

### Play over SSH

Elsewhere also supports the old BBS tradition of door games: connect to a remote host and play through your terminal without downloading the game.

There isn't a public host yet, but anyone can run one. See [Run a host](#run-a-host).

```sh
ssh -p 2222 <host-address>
```

Your SSH key is your account on that host. Its recovery words work in the download too.

You don't need to run a host or a Beacon server to play. Both the standalone game and SSH players join the same shared world.

## A world worth exploring

- **Find your way.** Explore places drawn from the real map, with names, descriptions, and little scenes that change with the time and weather.
- **Gather and cook.** Find things to eat, catch fish, and bring ingredients to a hearth. Three things make a pot of soup, and everyone who contributed gets a bowl.
- **Cook together.** Share a pot with another player to make a better soup. Give soup to an animal and it might point you to a door or leave a coin. A better soup always earns a key.
- **Leave something behind.** Win the lottery and you get a special bowl. Give it to an animal and it sets up a soup stand, with free bowls for other players to find.
- **Find a way through.** Keys open iron doors, and an opened door stays open. The first person through chooses the city on the other side, and everyone who follows goes there too, for a month or more.
- **Meet the locals.** Animals wander the world, the peddler trades wares, the troll has a riddle, and a dog might follow someone who feeds it.

![A hearth on a quiet square at dusk: one of three things in the pot, and a green bottle lying nearby](doc/images/hearth.png)

The dungeon master keeps things going while players are away. It moves characters, leaves supplies, posts daily news, and runs the weekly lottery.

## Built on Beacon

Elsewhere runs on [Beacon](https://beacons.gg), a shared server network for games played at real places.

Beacon holds the shared world and enforces its rules. Elsewhere provides the game, its characters, and the dungeon master. There is no separate game backend.

- **Places are rooms.** The world is made of shared places. The first player to walk into one creates it, and everyone after shares it.
- **Things are shared items.** When two players reach for the same thing, Beacon makes sure only one gets it.
- **Rules are enforced by the server.** Hearths, doors, and other interactions use room policies, so every player follows the same rules.
- **Other games can be part of the world.** Watchfire's fires appear in Elsewhere. You can warm your hands at one or hang a pot over it.

## Run a host

A host lets people play Elsewhere over SSH without installing the game. It runs as a Docker container, with Postgres for SSH player accounts.

```sh
cp .env.example .env
```

Set `ELSEWHERE_SECRET` in `.env` to a random secret:

```sh
openssl rand -hex 32
```

The example configuration points at local Beacon servers. To join the shared world, also set these in `.env`:

```sh
ELSEWHERE_BEACON_SERVERS=https://mnxr.beacons.gg,https://9q72.beacons.gg
ELSEWHERE_ROOMS_ON=https://mnxr.beacons.gg
ELSEWHERE_SEEN_ON=https://mnxr.beacons.gg
ELSEWHERE_DM_DID=did:key:z6MkmCpoHQ3h7P83pDdHpn8nXXwJkqs6H13AkEg4XYwBSLuS
```

The first server is Elsewhere's world. The second is the public Watchfire server. Elsewhere reads its fires but creates no rooms there.

Then build and start the host:

```sh
docker build -t elsewhere-host .
docker compose up -d host db
```

Connect to it with your SSH key:

```sh
ssh -p 2222 localhost
```

Keep a secure backup of `ELSEWHERE_SECRET`. The host uses it to protect the recovery phrases for its SSH players.

See [doc/host.md](doc/host.md) for host configuration and [doc/own-world.md](doc/own-world.md) if you want to run a separate world of your own.

## Develop

Requires [Bun](https://bun.sh/) 1.3.14 or later and Docker.

```sh
bun install
bun run dev:beacon     # Local Beacon servers
bun run dev:places     # Import places around the development spawn
cp .env.example .env   # Then set ELSEWHERE_SECRET, as in Run a host
bun run play           # Play locally
bun run host           # Start the SSH host
bun run dm             # Run the dungeon master (needs ELSEWHERE_DM_PHRASE)
bun run gate           # Typecheck, lint, format check, and tests
```

The tests run offline against a fake Beacon server. For an end-to-end test with two SSH players:

```sh
bun run apps/host/test/smoke.ts
```

External pull requests are not currently accepted, but issues and bug reports are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security issue privately, see [SECURITY.md](SECURITY.md).

## Documentation

| Document                             | Description                                        |
| ------------------------------------ | -------------------------------------------------- |
| [doc/play.md](doc/play.md)           | The standalone game, player accounts, and releases |
| [doc/host.md](doc/host.md)           | SSH hosting, accounts, settings, and sessions      |
| [doc/own-world.md](doc/own-world.md) | Setting up your own world and dungeon master       |
| [doc/dm.md](doc/dm.md)               | How the dungeon master keeps the world moving      |
| [doc/world.md](doc/world.md)         | How the map becomes a world                        |
| [doc/policies.md](doc/policies.md)   | The rules enforced by Beacon room policies         |

## Credits

City names and positions from [GeoNames](https://www.geonames.org) (CC BY 4.0). Place names from [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL). Each download lists the software included in it in the `THIRD-PARTY-NOTICES.txt` beside it.

## License

[Apache License 2.0](LICENSE). NorthCtrl LLC holds the copyright, as documented in [NOTICE](NOTICE).
