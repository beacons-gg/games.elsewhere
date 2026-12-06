# The dungeon master

`apps/dm` is a daemon that makes the world move when nobody is in it. It is a Beacon client like
the host, with an account of its own, and it has no authority the server does not give it: every
character it walks is a scout anyone could report, every supply it leaves is an `add` any player
could make, and the board it writes on is a room whose policy names its account.

## What it does, every tick

1. **Survey.** Discovery for the game's rooms in the coarse (precision 5, about 5 km) cells around
   the spawn: which cells have been explored and which doors have been found. Coarse cells match
   finer rooms by prefix, so a few cells cover a city.
2. **Walk the characters.** Each character in `NPCS` (`packages/game/src/npcs.ts`) has a loop for
   the week over the explored cells, derived from the seed and the week number, and a place on it
   derived from the clock. The DM reports each as a scout with a signed config
   `{ kind: "npc", npc }`, walking from the cell it is leaving to the next. Players see them on the
   map as `☻`, in the company line, and as a line in the history when one walks in. Two DMs, or a
   DM that restarts, report the same scouts in the same places. A host follows one DM by its DID
   (`ELSEWHERE_DM_DID`; the DM prints it on start), and a session shows a character only when
   that account reported it, so nobody else can put a troll on the map.
3. **Leave supplies, once a night.** The night turns at the spawn's solar midnight (UTC shifted an
   hour per fifteen degrees of longitude). `supplyDrops` picks a few explored cells for the day
   and a thing for each, with ids derived from the cell and the day. A cell that already holds
   the day's drop is skipped, and a refused drop is tried again next tick, so nothing is left
   twice and nothing is lost to one refusal.
4. **Pin the notice, once a day.** The DM's board at the spawn (`elsewhere-mud-board`, its id from
   the DM's DID and the cell, placed on first use) takes one notice a day: how many places have been walked and how many since
   the previous notice (yesterday, or the day it names), which doors stand open, what the night
   left, any feast (a full pot from three cooks or more, with the cooks the survey saw), and
   where each character was seen. The previous notice carries its counts, so the DM
   keeps no state of its own. A full board loses its oldest notice first. Players read it with
   `news`; the host finds the board at its own spawn, wherever the player logged off.

5. **Set up the stall, once a week.** A stall room beside the board, stocked with the week's
   wares. A player who is with the peddler gives a thing (`trade`) and
   takes a ware; the server lets only a contributor collect and pays each account once.

6. **Set the riddle, once a day.** A riddle room beside the board whose name is the day's
   question and whose `accept` takes only the kind it means, with six things from the troll's
   hoard in its pool. A session reads the room once a day: `talk troll` asks what the room says,
   `answer <thing>` hands the thing over and takes what the troll gives. The notice asks it too.
7. **Tend the dog.** `give <thing>` with the dog in the player's cell places a feeding room
   there with the food in it, fresh for twenty minutes by the server's clock. Each round the DM
   reads the feedings in its survey, takes the newest fresh one, and walks the dog one cell
   toward its placer instead of along its loop, while they are abroad and in the survey. The
   notice says whom it follows. Nothing about this is kept in the DM: a restart, or a second
   DM, reads the same rooms and agrees.

8. **Send the animals** (`apps/dm/src/animals.ts`). Each round the DM looks for players: a
   quarter of the world (eight of the 32 one-letter geohash cells), so all of it every four
   rounds, and the areas players were in last round with those beside them, so one who walks on
   is not lost. The look is one discovery query of scouts per server, at most 256 cells. In each
   area (a precision 5 cell, about 5 km) with a player in it, the DM keeps six animals
   (`ANIMALS_PER_AREA`, `animalsOf`: the same six all week, of kinds at home at the area's
   center). One new to the map starts 4 to 10 cells from the player (`animalStart`); each round
   every animal steps a cell, mostly straight on (`animalStep`). Once it is more than 8 cells
   (`ANIMAL_ROAM_CELLS`) from the nearest player in its area it heads their way seven steps in
   ten, and it turns back once it is 24 cells from its area's center. Each is a scout reported with an hour to live (58 minutes; a server keeps one an hour
   at most). An area with nobody in it is let go: its animals are no longer reported and stand
   where they were until their reports run out; at the week's turn, last week's animals around a busy
   area are withdrawn as the new ones come. Where an animal is, and its heading, lives on the server
   alone: each round reads every animal's last leg from its scout, so a DM that restarts carries
   on. An animal steps only once its last step has had its time (two minutes), however often the
   DM ticks. The same round answers the feedings of its animals around the areas with players
   (`answerFeedings`): the animal's thanks, perhaps a word of a door, a coin, and for a soup cooked
   together a key, each write with an id from the feeding's, so a half-made answer is finished
   next round and never made twice. The DM remembers the feedings it answered while they stand. An animal's id carries the DM's account, since a server lets only the account that
   first reported an id report it again.

9. **Draw the lottery** (`apps/dm/src/lottery.ts`). When the week turns, the same quarter of
   the world a round is searched for last week's piggy banks with coins in them. For each, the
   DM picks a winner, puts a soup of the bank's level in their prize room, and then makes much
   of it: a record in the week's winners at the spawn, named from the winner's signed profile,
   and a whisper to them. Then it takes the coins out. A win that cannot be told holds up no
   draw: the same look finds the DM's prize rooms, and one whose soup has no record gets it
   then. The log names the winner. The leaderboard and the winners share one way of keeping
   records (`apps/dm/src/records.ts`): read the room once, add each record once. Once a whole sweep finds nothing due, the lottery rests until the next
   week turns.

A failure in one duty is logged and the others go on. On shutdown the DM withdraws its scouts:
its characters, and the animals it was walking.

## Running it

```sh
bun run dm:phrase                       # a recovery phrase for the DM account; keep it
ELSEWHERE_DM_PHRASE="..." bun run dm    # against ELSEWHERE_BEACON_SERVERS, like the host
```

In the deployed stack the `dm` service in `compose.yaml` runs the host's image with the DM's entry
point and the same `.env`. One DM per world is enough; a second is harmless.

| Variable               | What                                                            | Default         |
| ---------------------- | --------------------------------------------------------------- | --------------- |
| `ELSEWHERE_DM_PHRASE`  | the DM's recovery phrase; the board is bound to this account   | required        |
| `ELSEWHERE_BEACON_SERVERS` | servers to read from; fixtures and characters go to the first, whatever the host's rooms list says | required |
| `ELSEWHERE_SPAWN`      | `lat,lng` of the spawn: where the board stands, the survey's center | Everett, WA |
| `ELSEWHERE_DM_TICK`    | how often it surveys and moves the characters                   | `2m`            |
| `ELSEWHERE_DM_REACH`   | coarse cells around the spawn the survey covers                 | `1` (3 by 3)    |

A new phrase is a new DM: it places a board of its own, and hosts that follow the old DID keep
reading the old board, so change the phrase and the DID together. Keep the phrase with the host's
secret.

## Taking a postcard down

Postcards are in players' own words, and walls placed by a host that follows a DM let that DM
take one down. With the DM's environment set:

```sh
bun run dm:takedown c23nb4x            # list the cards on the wall in that cell
bun run dm:takedown c23nb4x 0A4V66     # take one down, by the start of its id
```

The card is gone for everyone. A wall placed by a host that follows another DM, or none, cannot
be cleared this way.

## Write budgets

A Beacon server budgets writes per client address (120 a minute by default,
`BEACON_WRITE_RATE_LIMIT_MAX`) as well as per account. Every player on a host writes from the
host's address, so a world server that hosts play against needs that budget raised for them; the
dev server in `dev/beacon/compose.yaml` sets it high. The host keeps its side down: a held arrow
key steps no faster than one cell per `STEP_MS`, and presence is reported at most once every few
seconds, the latest cell winning. The DM's own writes are a round's: two reports per area with a
player in it, so twenty busy areas are forty writes a round.

## Still to come

Quest boards, the weekly dungeon and night passages (rooms with clock phases the DM places per
day or week), and scout travel between towns.
