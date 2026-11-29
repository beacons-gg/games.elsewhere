# Policies

The rooms Elsewhere places and the rules the Beacon server enforces on them. Types carry the game
slug as a prefix (`elsewhere-mud-cell`), so discovery can ask for only this game's rooms.

| Type                  | Who may do what                                                                 | Why                                                                                  |
| --------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `elsewhere-mud-cell`  | anyone: `add`, `take`, `list`, `react`; capacity 50                             | the place itself; objects lie here; reactions are one per player per target          |
| `elsewhere-mud-pack`  | the owner's DID only: `contribute`, `take`; anyone: `list`; capacity 8          | what a player carries; the capacity is the carry limit, and anyone may peek          |
| `elsewhere-mud-jar`   | anyone: `add`, `take`, `list`; one class of item; closes when empty             | a pile that disappears once looted                                                   |
| `elsewhere-mud-door`  | anyone: `contribute` (only an iron key, one), `collect`, `list`; a grant pays one reward per account while a key is in | the first puzzle: whoever brings the key opens it for everyone |
| `elsewhere-mud-board` | the DM's DID only: `add`, `take`; anyone: `list`; notices only; capacity 14           | the bulletin at the spawn: one notice a day, read with `news`                       |
| `elsewhere-mud-stall` | anyone: `contribute` (any object, as many givers as wares), `list`; contributors: `collect`; a grant pays one ware per account | the peddler's trade: give a thing, take a ware, once a week |
| `elsewhere-mud-riddle` | anyone: `contribute` (the answer's kind only, six answerers), `list`; contributors: `collect`; a grant pays each account once from the hoard | the troll's riddle of the day, carried as the room's name: hand it the thing it means, take something from its hoard |
| `elsewhere-mud-feeding` | anyone: `contribute` (one piece of food) while `fresh`; `list`; phases `fresh` then `stale` twenty minutes after placement, then closed | a feeding of the dog, placed by the feeder where they stand; the DM follows the newest fresh one's placer |
| `elsewhere-mud-bank` | anyone: `contribute` (coins only, 15 at most), `list`; the DM's DID only: `take`; closed when empty | a piggy bank for a week: each coin in, the first entering its giver in the draw; the DM empties it at the draw |
| `elsewhere-mud-prize` | the DM's DID only: `add`; the winner's DID only: `take`; anyone: `list`; closed when empty | a winner's lottery prizes for a week: a soup of each bank's level they won |
| `elsewhere-mud-winners` | the DM's DID only: `add`; anyone: `list`; records of wins only | a week's lottery winners, at the spawn: one record per prize soup, with who won, their name, the level, the place, and the coins and players in the bank |
| `elsewhere-mud-doorway` | anyone: `add` (one link at most), `list` | where a door leads this week: the first through adds the city, and the room refuses a second |
| `elsewhere-mud-stand` | anyone: `collect`, `list`; the DM's DID only: `take`; a grant pays each account one bowl from the pool; closed when empty | a soup stand: the DM's sign and the bowls, at the cell where an animal was given a soup of level 3 or more |
| `elsewhere-mud-leaderboard` | the DM's DID only: `add`; anyone: `list`; records of soup given only | the month's soup givers, at the spawn: one record per soup given, summed per player |
| `elsewhere-mud-feeding-animal` | the feeder only: `contribute` while `fresh`; the DM's DID only: `add`; the DM and the feeder: `take`; anyone: `list`; food, a key, a coin and an answer only, four at most; closed when empty | a feeding of one of the DM's animals, named for the animal's scout: the player's food goes in, the DM answers with any gift and an answer record and takes the food, the player takes the rest |
| `elsewhere-mud-hearth` | anyone: `contribute` (things to eat only, six givers at most), `list`; contributors: `collect`; once the pot holds three, a grant pays one bowl per account, level 1 from the `solo` pool when one cook's marks are all that is in the pot, level 2 from the common pool otherwise | the altar of three, as cooking: three things from anyone light it, everyone who gave eats |
| `elsewhere-mud-wall` | anyone: `contribute` (postcards only), `list`; capacity 40; the DM the placer's host follows: `take` | the postcard wall: a line in a player's own words for whoever comes by; the DM can take one down |

What the server gives us, and what it does not:

- **One room per cell.** The deterministic id makes placement exclusive.
- **Objects exist once.** A contested `take` has one winner.
- **Carry limits.** `accept.capacity` on the pack is enforced.
- **One per player.** Grant pools pay each account once; reactions are one per player per target;
  a contributor claims once. There is no per-player cap on `take`, so loot never depends on one.
- **Phases.** Clock offsets from placement, checked on every op. Night passages and weekly
  dungeons need no daemon.
- **No randomness, no GPS, no server-side game logic.** Pools are pre-shuffled at placement; the map
  is a board; everything else runs in the client.

The locked door is the first puzzle template. The door's policy is
`accept: { class: ["object"], tags: { kind: ["key"] }, capacity: 1 }` and
`grant: { op: "collect", from: "rewards", count: 1, when: { count: [{ var: "contents" }] } }`:
verified on a real server, a non-key is refused `denied`, a second key `full`, and every account
collects one reward once. Which cells have a door, which cells near it hold a key, and what the
door pays all come from the seed; the first player to arrive places the door with its rewards.
The peddler's stall is the second: `collect` has `role: "contributor"`, so only an account that
has given something may collect; the grant pays each account one ware from the pool, once; and
`maxContributors` equals the wares, so nobody gives for nothing. The DM places one stall a week
beside the board, stocked from the seed. The trade needs the peddler beside the player, which the
server cannot see, so that part of the rule is the host's.
The hearth is the third, an altar of three: both grant rules' `when` start with
`{ ">=": [{ count: [{ var: "contents" }] }, 3] }`, so nobody is paid until the pot holds three
things, `collect` is for contributors only, and `maxContributors` equals the bowls, so nobody
gives for nothing. The first player to arrive places it with six level 2 bowls in the common pool
and one level 1 bowl in `solo` (`initialPools`), as with doors. The server cannot count the cooks
in a pot, so each cook marks what they put in with `match.levels.cook` (`cookMark`, a number from
their DID): the pot was cooked alone when `count(contents, cook)` is `count(contents)` and
`max(contents, cook)` is `min(contents, cook)`, and `solo` pays; otherwise the common pool pays,
so a thing put in unmarked counts as another cook. Each pool pays an account once, so a cook who
took the level 1 bowl could draw a level 2 one after someone joined; the game does not ask.
Verified against the dev server. A cell holds at most one puzzle room: one roll of the seed (`featureAt`) says which.
A feeding is the first room with a clock: `lifecycle.phases` `["fresh", "stale"]` and a derived
`staleAt` of `placedAt` plus twenty minutes, so the server, not the DM, says how long the dog
stays loyal, and any DM reads the same answer.
The postcard wall is the fourth. A card is an item the writer mints, `{ kind: "postcard", text,
from, day }` with `match.class: "postcard"`, contributed to the wall, so the server records who
pinned it. `take` names the DM's DID when the placer's host follows a DM, and is absent when it
follows none: nobody else can take a card down. One card per player per wall is the session's
rule. Every card is read back through `plainText`, never trusted beyond its shape.
Doors and hearths are renewed each week: their ids carry the week (`doorUnique(cell, week)`,
`hearthUnique(cell, week)`), so a new week's room is placed by its first visitor with a new pool.
A door is placed with a key already in the lock when last week's door stood open. Walls are not
renewed. Last week's rooms stay on the server and are passed over (`isStaleFeature`).
Still to come: narrow ledge (capacity 1), night passage (phases), scales (the shipped pot
policy), quest board, weekly dungeon.
