# A world of your own

The shared world needs nothing from you: download the game and play. This page is for running a
separate world, with its own Beacon server, its own spawn and its own dungeon master. Players of
yours meet each other, not the shared world's players.

A world is four things, set up in this order:

1. A Beacon server that admits the game.
2. A spawn: where new players start.
3. A dungeon master, with an account of its own.
4. A way in for players: the download, pointed at your world, or an SSH host.

## 1. A Beacon server

Run one yourself from [beacon.server](https://github.com/beacons-gg/beacon.server) (the
[self-hosting guide](https://beacons.gg/docs/self-hosting) walks through it), or have
[Beacon Hosting](https://beacons.gg/hosting) run one for you. Elsewhere needs these server
settings:

| Setting                       | Why                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| `BEACON_GAMES`                | must admit `elsewhere-mud` (or be unset, to admit every game)                         |
| `BEACON_COVERAGE`             | where the world is: empty for the whole map, or geohash prefixes around your spawn    |
| `BEACON_MAILBOX=on`           | whispers, and the lottery's word to a winner                                          |
| `BEACON_PLACES=on`            | real place names and descriptions, where the server has them                          |
| `BEACON_WRITE_RATE_LIMIT_MAX` | raised, if you run an SSH host: every player on a host writes from the host's address |

Without places, every cell still gets a name and a picture from its seed. With them, a park or a
landmark takes its real name. Import places from a public Atlas volume in the
[operator console](https://console.beacons.gg). `apps/dm/dev/places.ts` (`bun run dev:places`)
shows the same import done with signed admin calls, against the dev server.

[`dev/beacon/compose.yaml`](../dev/beacon/compose.yaml) is a working server setup for
development, with every one of these settings.

## 2. A spawn

`ELSEWHERE_SPAWN` is the spawn, as `lat,lng`. It is where new players start, where the dungeon
master's board stands, and the middle of the area the dungeon master looks after. The default is
Everett, Washington. Give the DM, the host and the players' game the same spawn.

## 3. A dungeon master

The dungeon master walks the characters, leaves supplies at night, pins the day's news, sets up
the peddler's stall and the troll's riddle, answers the animals, and draws the weekly lottery.
It is a Beacon account like any player's. A world without one still works, but nothing moves in
it.

```sh
bun run dm:phrase     # prints a new ELSEWHERE_DM_PHRASE and its ELSEWHERE_DM_DID
```

Keep the phrase private and backed up. It is the DM's account: the board and every prize are
bound to it, and a new phrase is a new DM. The DID is public. Everything that plays in your world
names the DM by it.

Run it with the host's image, from the repository, with a `.env` that holds:

```sh
ELSEWHERE_BEACON_SERVERS=https://your.server
ELSEWHERE_SPAWN=47.979,-122.2021
ELSEWHERE_DM_PHRASE="..."
```

```sh
docker build -t elsewhere-host .
docker compose up -d dm
```

[dm.md](dm.md) has its other settings: how often it looks at the world, and how far around the
spawn.

## 4. A way in

**The download.** The released game plays the shared world, but the environment overrides that.
Players of your world start it with:

```sh
ELSEWHERE_BEACON_SERVERS=https://your.server
ELSEWHERE_DM_DID=did:key:...
ELSEWHERE_SPAWN=47.979,-122.2021
```

Or build the game with your world baked in, so players need to set nothing:
`ELSEWHERE_BUILT_SERVERS` and `ELSEWHERE_BUILT_DM_DID` at build time, as
[play.md](play.md#building) describes. A fork's release workflow takes them from repository
variables.

**An SSH host.** The README's [Run a host](../README.md#run-a-host) sets one up. Point it at your
world with the same three settings, and give it `ELSEWHERE_SECRET` as the README says.

## Watchfire's fires

Watchfire's fires show in your world too, if you add the public Watchfire server after your own
and keep players' rooms and presence on yours:

```sh
ELSEWHERE_BEACON_SERVERS=https://your.server,https://9q72.beacons.gg
ELSEWHERE_ROOMS_ON=https://your.server
ELSEWHERE_SEEN_ON=https://your.server
```

The game reads the fires there and warms hands at them, but makes no rooms on that server.
