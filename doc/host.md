# The host

`apps/host` is the SSH server players connect to. It is a Beacon client, not a Beacon server: it
holds no game authority, and a different host (a native app, an NPC bot) plays the same game with
the same `@elsewhere/player` package.

## Login

A public key is required; there are no passwords and no key-less logins. The key's fingerprint maps
to a row in the host's Postgres that holds the recovery phrase of a Beacon account, sealed with
AES-256-GCM under `ELSEWHERE_SECRET`. The first login creates the account. `phrase` in the game
reveals the phrase, so a player can move to another host or a native app. The settings screen (`settings`) holds the display name, the
units, the map, the hint line, the picture (in color, in grays for a plain terminal, or off),
and the phrase. `picture` opens the picture of the place as its own screen, as big as the
terminal allows; the picture follows the cell's own hour and the day's weather, and shows what
stands here (see [`world.md`](world.md), The picture). The pack screen (`i`) shows what the player
carries, with a picture and the story of the chosen thing; `d` there drops it where they stand,
and Enter (or `g`) gives that very one. When more than one here would take it (`takersOf`), a
line under the pack asks who; at a hearth the pot is one of them, for something to cook. `give`
alone opens the same screen to choose, and so does `cook` alone, where Enter puts the thing in
the pot. Typed, a thing is
picked by the words that fit it best (`findObject`): its kind, a word of its name, and for a soup
the place it was made and its level (`give cat soup 3`, `give Long Lane soup`). With several
alike, the lowest level goes, so a plain `soup` never gives away the one that would make a stand.
The commands and their other words are one list (`COMMAND_GROUPS` in
`packages/screen/src/commands.ts`): help shows each with its first alias, and the parser takes
every word listed, so the two never disagree. A few words go where the rest of the line points:
`put <thing> in` the pot cooks it, in the piggy bank banks it, in the door unlocks it (the
bank takes only coins and the door only keys, and say so), and anywhere else drops it; `use` a key unlocks, a rod fishes, a coin banks; `read board` is the news
and `read cookbook` the cookbook. `give [thing] [to who]` is the game's act of kindness, and the one
word for it (`feed` still works): food to whoever would eat it, the riddle's answer to the troll,
a trade with the peddler (`packages/screen/src/route.ts`), which names the NPC it chose so the
session feeds that one.
`collect` takes a door's share owed here, or else claims the lottery prizes waiting.
`unlock` opens the door and takes the opener's share at once (the session does both); `open` is
for a door already open. `eat` is its own command: a hearth's bowl owed, or else one from a stand.
`take bowl` at a soup stand takes one, as `eat` does. `around` lists the beacons and the piggy
banks with coins beyond the map.
The commands typed are a history, newest first, each once (`packages/screen/src/history.ts`):
Ctrl+R or `history` opens it as a picker (type to narrow, choose, Enter runs the line again);
with something typed, the up and down arrows step through earlier lines that begin with it (on
an empty line they still walk); `!!` runs the last line again and `!cook` the last that began
"cook". A hundred lines are kept with the player's settings (the host's row, the local client's
file), never a whisper and never `quit`. They are kept in memory and saved at most every thirty
seconds, and on leaving, so typing never waits on a write. One account playing twice at once
keeps whichever session saved last.
Tab completes the word being typed (`packages/screen/src/complete.ts`): the command word, and
after it a name that fits the command (a thing here for `take`, one in the pack for `drop`, a
character for `talk`, a player met for `whisper`). When several fit it fills in what they share
and lists them. On an empty line it types the command the hint at the foot suggests.
`news` opens the bulletin board the DM writes (see [`dm.md`](dm.md)), with last week's lottery
winners and the month's three kindest givers at its head; `winners` (also `won`, `lottery`) lists
the lottery's winners of the last four weeks; `givers` (also
`leaderboard`, `top`) lists this month's soup givers, most first, with the month's total; `eat`
at a soup stand takes a bowl from it; `bank` puts a coin in the piggy bank here (the first enters the
week's draw, more sweeten it), `banks` lists the banks around with coins in them, and `claim`
takes a lottery prize won, from anywhere. On arrival, a winner whose prize waits gets a screen of
their own (Enter claims it), and everyone else gets a gold line naming last week's winners; the
history also says so when a notice is pinned. A whisper from the DM, such as its
congratulations to a winner, shows in gold. The world's characters show as `☻` on the map, `look` names the ones
here, `look troll` describes one, `talk troll` gets a line or a rumor of the nearest door, and
`trade <thing>` with the peddler here swaps a thing for one of the week's wares, and
`give troll <bowl>` gives the troll a bowl of something cooked, after which `talk troll` gives the
riddle's answer away for the day. `fish` by the shore or in a marsh casts a line with a rod from
your pack, over open water only (not on a door or the like, nor where something lies), and `fish`
again a while later draws it in. A line left behind is marked `~` on the map, and the hint says
how to walk back to it. `i` shows the pack with how many slots the player has and how many stitches the next one wants.
`cookbook` opens your cookbook (`recipes`, its old name, still does): a page per bowl you have ladled, what the pot held and with whom.
`cook <thing>` (or `give <thing>`, with nobody else here to take it) at a hearth here puts something to eat in the pot (`eat` ladles out your bowl
once it is lit), and `give <thing>` with the dog here wins its company for a while, and `answer <thing>` with the
troll here answers its riddle of the day (`talk troll` asks it until you have answered, then
the troll is back to its rumors) for something from its hoard. There is no `warp`: doors are the only way across the world (`doc/lore.md`). `through`
(also `enter`, `go through`) at an open iron door goes to the cell at the heart of the city the
door leads to this week; the first through chooses it, by name (`through Portland, Oregon,
United States`, the biggest of a name otherwise) or, with no name, on the door's picker,
Watchfire's picker brought over: the list of cities follows the prompt line as it is typed,
biggest first, the arrows choose and Enter goes; Escape comes back. The player's scout appears
there rather than walking. The list is GeoNames' `cities15000` (CC BY 4.0), the one Watchfire
builds for its city picker, kept in `packages/player/data` and loaded on first use. On starting,
the history says where in the world the player is, the way a door names a city ("You are
elsewhere: Portland, Oregon, United States."): from the servers' reverse geocoding (Beacon's
`/geocode`, OpenStreetMap's names), or, where no server can name the spot, from the same city
list ("near Portland, ..." or "130 km west of Corvallis, ..."). Walking into another city or
neighborhood says so ("You come into Gresham.", "You leave Portland behind."), and `where`
says the place with its neighborhood, the hour and weather there, and the point. The scene's
top line shows the geocoded name in full. OpenStreetMap's and GeoNames' credits are on the
arrival screen and in help, as OSM's attribution guidelines allow for games (a splash screen or
credits page); a geocode from any other source shows its own credit beside the name. `warm` warms
your hands at a watchfire burning here, once per fire. `servers` shows the Beacon servers you
play on (see below). `whisper <who> <words>` (`tell`, `msg`) sends a private message to a player
you have seen this session, by the name they go by (a unique prefix will do) or by their
account; it waits in their mailbox if they are away and is said when they next arrive
("While you were away, bo whispered: ..."). See [`world.md`](world.md) under Whispers.
`write <words>` (`pin`) pins a postcard on a wall here, one per player per wall, and `read`
(`cards`, `postcards`) reads the wall's cards, newest first. `beacon` (`signal`) lights a beacon
where the player stands, or moves it there, for an hour; `beacon out` puts it out; `beacons`
lists the ones burning around, nearest first. `track <who>` (`follow`) follows one, the nearest
with no name: the line under the history shows its arrow, whose it is, which way and how far, in
place of the step, until `track off` or it goes out. Someone else's beacon is said once in the
history when it is first seen. See [`world.md`](world.md) under Features and Beacons. `?` opens help: how to start, the map's marks with their colors, every command, and the
ways to type faster. `w` there opens the world screen, how the world works in more depth. Both
scroll with the arrow keys on a small terminal.
They are named from
their signed config, never from the label a scout carries.

Losing `ELSEWHERE_SECRET` loses every wallet on the host. Back it up with the database.

## Configuration

Everything comes from the environment, listed in `.env.example`:

| Variable                   | What                                                                       |
| -------------------------- | -------------------------------------------------------------------------- |
| `ELSEWHERE_SSH_HOST/PORT`  | where to listen; `0.0.0.0` in a container                                  |
| `ELSEWHERE_HOST_KEY_PEM`   | the SSH host key, or `ELSEWHERE_HOST_KEY_PATH` where one is kept            |
| `ELSEWHERE_DATABASE_URL`   | the host's Postgres                                                        |
| `ELSEWHERE_SECRET`         | 32 bytes as hex; seals recovery phrases                                    |
| `ELSEWHERE_BEACON_SERVERS` | the host's Beacon servers, most trusted first; every player plays on them  |
| `ELSEWHERE_ROOMS_ON`       | which of them take players' new rooms; unset is all of them                |
| `ELSEWHERE_SEEN_ON`        | which of them players are seen on; unset is all of them                    |
| `ELSEWHERE_LOCKED_SWITCHES`| switches players cannot turn on them: `rooms`, `seen`; unset is none       |
| `ELSEWHERE_SPAWN`          | where new players start, `lat,lng`                                         |
| `ELSEWHERE_IDLE_TIMEOUT`   | close a session after this long with no input                              |
| `ELSEWHERE_MAX_SESSIONS`   | players at once                                                            |
| `ELSEWHERE_DM_DID`         | the dungeon master to follow: whose characters show, whose board `news` reads  |

## Running

`bun run host` from the repository root, which is where `.env` is read from (Bun loads `.env`
from the working directory, so the entry point is named from the root and not from a per-app
script). The image runs the same command.

## Sessions

`@opentui/ssh` gives each SSH shell its own renderer in one process. The host mounts a React tree on
it (`packages/screen/src/ui/App.tsx`), folds the player session's events into state, and turns typed commands into
session calls (`src/commands.ts`). Cell diffing keeps a session to a few KB a second.

Sessions on the same list of servers share one `WorldReader`, so a busy area is read once for
everyone and the host stays under Beacon's per-address read limits. Each session has a map socket
per server whose coverage touches its view, re-pointed on every move, and a room socket for the
cell it stands in and the puzzle room there.

Presence is a scout. Every move reports a walk from the old cell to the new one, to every server
the player may write to that covers the new cell; everyone reading the map sees it move, and the
player counts as arrived at once. Going through a door or a login is an appearance, not a walk.

The history is also a ticker for the view: a player or character seen moving within it ("bo is
seen two blocks north", at most once in thirty seconds per scout, so a walker is not a line per
step), new ground found while the player watched ("Someone has found new ground, a block east:
Jetty Island Landing"), an iron door, a hearth or a postcard wall come upon, and a watchfire lit in a cell the
view already showed. The session says what appeared (`found`, `lit`); the host decides the words
and the pace.

## Servers

Every player plays on the host's servers (`ELSEWHERE_BEACON_SERVERS`), and may add their own.
The servers screen (`servers`, or `[s]` from settings) lists them with where the player stands
on each: name, host, coverage (`everywhere` or so many areas), and `open`, `member`, `asked to
join`, `declined`, `members only` or `private`; `●` marks a server the player may write to, `○`
one they only watch. Under them it lists the servers the beacons.gg directory says host
Elsewhere (`directoryServers` in `packages/player`, `GET https://beacons.gg/api/v1/servers?game=`),
less the ones the player has; Enter adds one, `a` adds a typed address, `d` removes one of the
player's, shift with the arrows moves a server up or down the player's order (the host's too,
which cannot be removed), `r` and `s` turn rooms and seen on and off for a server where the host
has not locked them (what each means is in `doc/world.md`,
Servers), `j` asks a members-only server's operator to let the player in. Adding a server
verifies its signed descriptor, whatever the directory said, and saves the address on the
player's row (a JSON list in `players.servers`). The typed forms do the same: `servers add
<address>`, `servers remove <address>`, `servers join <address> [note]`. A server that does not
answer at login is listed as such and left out until it does; a request to join shows `asked to
join` until its operator answers. Changing the list takes effect at once: the session moves its sockets
and scout and enters the cell again. How reads and writes are split across servers is in
[`world.md`](world.md) under Servers; the host's own servers cannot be removed by a player. A
write refused with `notMember` or `uncovered` (none of the player's servers covers the place) is
said in those words, pointing at `servers`.

## Tests

- `bun test apps/host`: the cipher and the config (`crypto.test.ts`). The screen's own tests are
  in `packages/screen`: the parser (`commands.test.ts`), the hints, and the screen itself
  (`app.test.tsx`), rendered with OpenTUI's test renderer against a fake Beacon and driven with
  mock keys.
- `bun run apps/host/test/smoke.ts`: the real host against the dev Beacon server, two SSH clients.

## Deploying

The host is one image plus a Postgres, and the same image runs the DM. `Dockerfile` builds it,
`compose.yaml` runs a prebuilt image, and every setting is an environment variable listed in
`.env.example`. The README's "Run a host" gives the commands and the settings for the shared
world.

The image runs as a non-root user with `/data` for the host key. Postgres and the Beacon server
are separate services. To deploy with Dokploy, push the image to a registry Dokploy can pull
from and name it in `ELSEWHERE_IMAGE`. Dokploy takes the compose file and the env as they are.
