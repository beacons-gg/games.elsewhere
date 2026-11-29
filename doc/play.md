# The local client

`apps/play` is Elsewhere on the player's own terminal: one executable, no SSH and no host between
them and the world. It draws the same screen as the host (`packages/screen`) over the same player
session (`packages/player`); only who keeps the account differs. The dungeon master stays a daemon
of the world's operator, and the client follows it like any host would.

```sh
bun run play                     # from source, against the dev stack
bun run build:play               # one executable for this machine, in dist/
elsewhere --where                # where the player's file is
```

## The player's file

The SSH host keeps a Beacon account behind each key. The local client keeps it in a file of the
player's own, `player.json`, with their settings beside it:

| Field         | What                                                                   |
| ------------- | ---------------------------------------------------------------------- |
| `phrase`      | the recovery phrase: the account itself                                |
| `displayName` | the name they go by, or null                                           |
| `units`       | `km` or `mi`                                                           |
| `hints`       | whether the hint line shows                                            |
| `picture`     | `color`, `mono` or `off`                                              |
| `servers`     | the player's own Beacon servers, as they added them                    |
| `serverOrder` | every server's place in their order, as origins, once they moved one   |
| `serverUse`   | rooms and seen per server, by origin, where the player chose           |
| `homeCell`    | where they were last, to start there next time                         |
| `recipes`     | the cookbook: a page per bowl ladled, newest first                     |
| `tally`       | counts of what the player has done, which the pack grows by            |

The file lives where the platform keeps an application's own files: `$XDG_CONFIG_HOME/elsewhere`
(or `~/.config/elsewhere`) on Linux, `~/Library/Application Support/elsewhere` on macOS,
`%APPDATA%\elsewhere` on Windows; `ELSEWHERE_HOME` names another directory. It is written
readable by the player alone (mode 0600, the directory 0700), whole and in place. The first run
makes a new account, or takes the phrase in `ELSEWHERE_PHRASE` to play as someone the player
already is: the same account as on an SSH host, whose settings screen shows the phrase. The
phrase is the account, so the file is to be kept as a password would be; the host's custody,
with phrases sealed in Postgres, is the other answer to the same question.

## Configuration

Nothing is required. The build bakes in the world's servers and its dungeon master (below); the
environment can say otherwise:

| Variable                   | Default                       | What                                           |
| -------------------------- | ----------------------------- | ---------------------------------------------- |
| `ELSEWHERE_BEACON_SERVERS` | the build's                   | Beacon servers, comma-separated, most trusted first |
| `ELSEWHERE_ROOMS_ON`       | the build's                   | which of them take new rooms; unset is all     |
| `ELSEWHERE_SEEN_ON`        | the build's                   | which of them the player is seen on; unset is all |
| `ELSEWHERE_LOCKED_SWITCHES` | the build's                  | switches the player cannot turn on them; unset is none |
| `ELSEWHERE_DM_DID`         | the build's                   | the dungeon master followed                    |
| `ELSEWHERE_SPAWN`          | `47.979,-122.2021`            | where a new player starts                      |
| `ELSEWHERE_HOME`           | the platform's place          | the directory of the player's file             |
| `ELSEWHERE_PHRASE`         |                               | a phrase to play as, on the first run only     |

A run from source with none of these set plays on the dev stack (`http://localhost:3011`) with no
dungeon master. The built executable reads the real environment alone, never a `.env` file in
the directory it is run from.

## Building

`apps/play/build.ts` makes the executable with Bun's compiler for the machine it runs on. OpenTUI
draws through a native library that comes as one package per platform
(`@opentui/core-linux-x64` and seven more); the one for the platform at hand is installed and is
embedded in the executable, and the build resolves the others to nothing, since OpenTUI imports
only the one it runs on. Cross-compiling would need the other platforms' packages installed, so
releases are built on each platform's own runner instead.

The world's servers, its dungeon master and a version are baked in from the build's environment:

```sh
ELSEWHERE_BUILT_SERVERS=https://world.example,https://fires.example \
ELSEWHERE_BUILT_ROOMS_ON=https://world.example \
ELSEWHERE_BUILT_SEEN_ON=https://world.example \
ELSEWHERE_BUILT_LOCKED_SWITCHES= \
ELSEWHERE_BUILT_DM_DID=did:key:z6Mk... \
ELSEWHERE_BUILT_VERSION=v0.1.0 \
bun run build:play --outfile dist/elsewhere
```

`.github/workflows/release.yml` builds on Linux (x64 and arm64), macOS (arm64 and x64) and
Windows (x64) when a `v*` tag is pushed, and attaches the executables to a GitHub release. Each
executable has a `-THIRD-PARTY-NOTICES.txt` beside it, which the build writes: the license of
every package inside it, OpenTUI's native library's dozen among them. The
Windows build carries file details (title, publisher, description, version) and the icon in
`apps/play/assets/icon.ico` (the listing's icon, scaled with nearest-neighbor), since Defender's
machine-learning check flags bare unsigned executables; it still flagged v0.1.0 as
`Contebrew`, and signing (Azure Artifact Signing) is the lasting fix; run
by hand from the Actions tab, it only keeps them as artifacts. The servers and the DM come from the repository variables
`ELSEWHERE_BUILT_SERVERS`, `ELSEWHERE_BUILT_ROOMS_ON`, `ELSEWHERE_BUILT_SEEN_ON`,
`ELSEWHERE_BUILT_LOCKED_SWITCHES` and `ELSEWHERE_BUILT_DM_DID`, or repository secrets of the
same names (none of them is secret; a variable wins where both are set).

## Tests

`bun test apps/play`: the player's file (where it lives per platform, the first run, a given
phrase, settings round-tripping, a file that is not a player's) and the config. The screen's own
tests are in `packages/screen`. A built executable is checked by hand against the dev stack:
run it with `ELSEWHERE_HOME` pointing at a scratch directory, walk, go through a door, quit, and read the file
back.
