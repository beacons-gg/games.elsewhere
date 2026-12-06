# The world

How Elsewhere makes a world out of the map without anyone writing it. The code is `packages/game`,
and everything here is a pure function of its inputs, so every client agrees.

## Cells are rooms

The world is the geohash grid at precision 7 (`CELL_PRECISION`): about 150 m on a side at the
equator, narrower toward the poles. A cell's four edge neighbors are its exits. They are computed
from the cell's own bounds (`step`, `exits`), so they are right at every latitude, wrap across the
antimeridian, and stop at the poles.

A map view is the 9x9 square around the player (`viewCells`), row-major from the north-west, which
is the order the map pane draws it in.

## Ids are deterministic

A cell's room always has the same `unique`: a ULID-shaped id derived from `elsewhere-mud:cell:<cell>`
with SHA-256 (`cellUnique`). So the first player to place it wins on the server, a different player
gets `conflict` and reads the winner's room, and the same player placing again gets their room back.
Two clients never make two rooms for one cell, and no registry is needed. Packs and player scouts use
the same scheme keyed by the account's DID.

## Everything comes from a seed

`seedOf(text)` is FNV-1a; `rng(seed)` is mulberry32. A cell's biome, name, prose and picture are all
drawn from seeds built from the cell id, so any two clients generate the same room before it exists
on any server, and a server with no places at all still has a complete world.

## Names fall through a ladder

`describeCell(cell, place?)` returns the room's name, prose, biome and where the name came from.

1. A real place in the cell, when a server knows one: its name, its category (which picks the
   biome), and its description with credit when it has one. The player package finds places with
   `WorldReader.placeIn`, reading only `park`, `nature`, `landmark`, `history`, `culture` and
   `wildlife`, never `surveillance` or `transport`.
2. Otherwise a generated name ("the Gray Moor") and prose from the biome's openers and a detail.

A gazetteer tier ("the hills north of Boise") is planned between the two.

## The picture

`paintScene(cell, biome, width, height, mood)` is a small pixel scene: a sky gradient, a skyline,
ground, sometimes water, a few props. The mood is the moment: the cell's own solar hour
(`cellHour`), which darkens the sky toward night with stars and a moon and warms it at dawn and
dusk; the day's weather over the area (`weatherAt`, rolled once a day per precision-4 cell:
clear, overcast, rain with streaks, fog); and what stands in the cell, drawn in: an iron door
(lit at the frame when open), a stone hearth (a flame and smoke when lit), a watchfire (flickering
when burning, ashes when out), a figure for each other player or character here (`people`, a
column along the ground each, three at most; the screen walks each in from the left edge from
when they arrived in the player's cell, `walkedTo`, and they stand there after, the earliest
leftmost) and a small picture of each thing
lying here (`things`, three at most, on the ground to the right). The
host paints it two pixels per terminal row with the upper half block, in color or in grays
(`grayscale`), and `picture` shows it as big as the terminal allows. Where a place has a photo
(not built yet), the photo replaces the scene. While the world is entered, the scene pane shows
the start cell's picture with a watchfire burning and a figure walking across it, the name of the
game under that and a line that says so (`Arriving`), for three seconds at least so it is seen
when the world answers at once; the listing's banner is the same picture.

## Features: doors, hearths, walls

About one cell in 32 holds a feature (`featureAt`, one roll of the seed): an iron door (one cell
in 100), a stone hearth (one in 60) or a postcard wall (one in 200). The first player to walk into
the cell places it. The map draws a placed door `▣`, a hearth `▲` (yellow, then red once its pot
holds three, read from the summary the server puts on it), a wall `▤`. A feature nobody has come upon
this week is drawn gray on ground someone has walked, and within two cells of the player, so a
walk turns them up.

Doors and hearths are renewed each week (`weekOf`, turning at midnight UTC going into a
Thursday): the week is in their ids, so the week's first visitor places a fresh one, a door with
new rewards, a hearth with a cold pot and new bowls. A door whose room stood open in any of the
last four weeks (`DOOR_HOLD_WEEKS`, `heldWeeks`) is placed with a key already in its lock, so an
opened door stays open as long as someone comes by within four weeks of the last. Last week's rooms stay on their servers and are passed over (`isStaleFeature`).

A postcard wall is never renewed. A player pins a postcard (`write <words>`): up to 120
characters in their own words, signed with the name they go by and the day, one per player per
wall, readable by everyone at once (`read`). The words are made plain (`plainText`) when written
and again when read, so no escape sequence or control character reaches a terminal. The DM the
placer's host follows may take a card down (`bun run dm:takedown <cell> [card]`).

## Doors lead elsewhere

Doors are the only way across the world. `through` at an open iron door goes where it leads
(`goThrough`). Where it leads is a link record in the door's doorway (`doorway.ts`): a room
of its own beside the door, new each week as the door is, that takes one record (`capacity: 1`,
anyone may `add`). The first through with no link yet chooses a city, by name or on the picker,
and adds the link; a second pick made at the same moment is refused as full, and that player
goes where the first chose. `look door` reads the same doorway (`doorLeads`) and says where the
door leads, or that nobody has chosen yet. A link is a city's label and its point, made plain when read
(`linkOf`). The doorway is placed on the door's own server, so players whose server lists
differ find the same one. A city named by text must begin as typed, and a name several cities
share must say which (`through Portland, Maine`): the pick holds a month or more. A pick holds
for four full weeks after the week it was chosen in (`DOOR_HOLD_WEEKS`): when this week's doorway
is not placed yet, the game reads the doorways of the last four weeks (`heldLink`), and the
newest link there that has not run out is where the door leads. The week's first through places
the week's doorway with that link in it, minted by them with the week it was chosen in (`since`),
and goes there, so it holds however many weeks nobody came. A week nobody went through, or one
jammed, is passed over; a newer pick that has run out ends it, and the next through chooses again.
Older games, which do not carry a pick over, still read it from this week's doorway once placed.
The door must be this week's and open: a stale door leads nowhere. A doorway holding something
that is no link is jammed until the week turns, and the jam is not carried over. Anyone could place next week's doorway early and fill it: the game trusts its players
there as it does elsewhere. There is no way back but another door.

## Beacons

A beacon is how players find each other: `beacon` lights one where the player stands. It is a
scout that does not move, reported where the player's presence goes, for 58 minutes (a server
keeps a report an hour at most); lighting it again moves it, and `beacon out` puts it out.
Sessions look for beacons around them every 90 seconds and on moving into another precision-4
cell: discovery for scouts only, in that coarse cell and the eight around it (about 100 km
across), shared for ninety seconds by every session on a host in that area. One that burns in view is `✦` on the
map; one beyond it is an arrow at the map's edge, pointing to it. A beacon is told of once where
it is new, and `beacons` lists them nearest first, with which way, how far and for how long. A
session keeps others' beacons in one set, which the map's deltas and two reads keep: the view's
read is the judge of the view, and the wide look of the rest. So a beacon the player walks away
from stays, and after a door the wide look drops the old place's.

## Animals

Besides its four characters, the DM sends animals to wherever players are: a gray cat, a red
squirrel, a gull, a brown rabbit, a crow, a gray heron (`ANIMALS`, each at home in some biomes). They
share the characters' table (`NPCS`), so a session names them, draws them `☻`, tells of them
passing and answers `look` and `talk` the same way, and shows one only when the DM's account
reported it. How the DM sends and walks them is in [`dm.md`](dm.md); why, in
[`lore.md`](lore.md).

An animal eats anything to eat. `give <thing>` with one here places a feeding room of the
player's own in the cell (`animalFeedingRoomSpec`, named for the animal's scout, one per player,
animal and twenty minutes) with the food in it, and the game says the thanks will follow. On its
next round the DM answers in the room (`animalAnswer`, seeded by the feeding's id): the animal's
thanks always, and for something raw nothing more; for a soup, two times in five a word of the
nearest door in view, two times in five a clue to the week's piggy bank (`bankClue`), and a
quarter of the time a coin; for a soup of level 2, an iron key. The DM adds any gift and a record of
what the animal did (`ANSWER_CLASS`, minted by the DM, which alone may add to the room), then takes
the food. The player's game finds its feedings on the server, around where it is
(`collectAnswers`: the area and those beside it), every thirty seconds after a feeding until
none is waiting, and with the slow look every ninety; finding an answer, it takes the gifts into
the pack and the record out, says what the animal did, with what it left, as one
line in the animal's own color (`History.tsx`: it comes a while after, so it should not be
missed), and the room, empty, closes. The area is precision 5, about 3 km east to west and 5 km
north to south here, so a player is found at least an area's width from where they fed, and the
DM looks again each round at the areas players were last in and those beside them. A game closed
before the answer came finds it when the player is next nearby: the DM answers only around
players, so it answers then. Only the feeder may put anything in, one thing per feeding; an
answer counts only with the id derived from the feeding's and the DM as its minter, and the
gifts are known by their ids, so nobody else can answer for an animal. The DM answers a feeding
of any animal it kept there that week, even one since withdrawn.

## Soup stands

A soup of level 3, 4 or 5 (one the DM made: the lottery's; a bowl a player minted counts as level
2 at most, `trustedSoupLevel`) given to an animal becomes a soup stand of 5, 10 or 20 bowls where
the animal stood (`stand.ts`). The player's game says the stand is coming and names, in the
feeding, the cell of the newest dish in the player's cookbook (`feedingName`): a cell, not words,
so the DM names the dish itself and no player's text reaches the sign. One already minding an
open stand says no, and so does anyone but an animal; should one get a second soup fit for a
stand anyway, the DM answers it as a soup cooked together. On its round the DM places the stand room
(`standSpec`, its id from the feeding's) with a sign (who keeps it, who gave it, the soup: "bo's
Long Lane soup", `standSoup`) and its bowls in the pool, level 1, of the stand cell's dish; answers
the feeding with `standAnswer`; and counts all the bowls on the leaderboard at once. The keeper is
reported standing still at the stand, neither walked nor withdrawn, while bowls are left; when
the last is gone the DM takes the sign down, the empty room closes, and the keeper walks again.
`eat` at a stand takes a bowl: the server pays each account once, and the giver's game takes
none; at a hearth that owes the player a bowl, `eat` ladles that first. Only stands the DM placed
count: a session and the DM skip any other room of the type. The map shows a stand `♨`.

## Piggy banks and the lottery

Each 4-character geohash area (about 40 by 20 km) hides one piggy bank a week, in a cell the seed
picks anywhere in it (`bankCell`). The first player into that cell sets it up (`bankSpec`): coins
only, fifteen at most (as many as still raise it), anyone may put one in, only the DM may take them out, and it closes when
empty. A game counts a bank only if the DM may empty it: one placed with another policy at the
id is not the area's. `bank` puts a coin from the pack in:
the first enters the player in the week's draw, each after sweetens it; the level is the coins
in it, three a level up to five (`bankLevel`). An animal fed a soup sometimes looks off toward
the area's bank: the walk there, a leg north or south and one east or west, in blocks
(`walkText`), since the DM cannot know whether the player counts in miles or kilometers; exact
under twenty blocks, past that the nearest five, "about" unless exact (`bankClue`), as it
sometimes tells of a door. Spoken to,
an animal tells of doors, and a third of the time looks as if a soup would get the bank out of it
(`soupNudge`): soup is the way to its clues. A bank with
coins in it shows on the map from far off: the same wide look that finds beacons reads the banks
around (`banksNear`), drawn `¤` in view and as an arrow at the edge beyond, and `banks` lists
them. When the week turns the DM looks at a quarter of the world each round for the banks of the
two weeks gone that still hold coins (`apps/dm/src/lottery.ts`), picks a winner from the entrants
(`drawWinner`, seeded by the DM's signature of the bank, so the same pick however often it looks
and nobody without the DM's key can tell it beforehand), adds a soup of the bank's level to the
winner's prize room for that week (`prizeSpec`: one per winner and week, which only the DM adds
to and only the winner takes from), and takes the coins out, so the empty bank closes. A bank
whose soup is in a prize already is only emptied, never drawn again. Once a whole sweep of the
world finds nothing due, the DM stops looking until the next week turns. `claim` takes the player's prizes from wherever they are, reading the prize rooms of
the last weeks by their ids.

Each win is made much of. Before taking the coins out, the DM adds a record of it to that week's
winners at the spawn (`winnersSpec`, one per DM and week, which only the DM adds to): who won,
the name their signed profile gives, the level, the name of the bank's place, and the coins and
players in the bank (`winBirth`). The record's id comes from the prize soup's (`winUnique`), so a
win is told once however often the DM looks. Then it whispers the winner (`cheerWhispers`). The
same look that finds banks finds the DM's prize rooms too: one whose soup has no record, such as
a prize drawn before wins were told of, gets its record then, without the coins it no longer
knows. A game reads last week's winners by id (`winsOn`) as it enters. A winner whose prize
waits sees a screen of their own on arriving; everyone gets gold lines (`arrivalNews`). The board shows
the winners at its head, the peddler and the lamplighter sometimes pass on the best win
(`winGossip`), and `winners` lists the last four weeks.

## The leaderboard

Each month the DM keeps a room at the spawn (`leaderboardSpec`, one per DM and month, the DM
alone adding to it) with a record for each soup given away: who gave it, the name they went by,
and how many bowls it counts (`givenBirth`; one for a soup fed to an animal). The DM writes the
record after the animal's answer and before it eats the food, so a failure never holds up the
answer and is tried again next round. The record's id comes from the feeding's (`givenUnique`),
and the DM (`apps/dm/src/leaderboard.ts`) reads the month's board once and keeps the set of
records on it: a server keeps a second copy of an item added twice, so it must not be asked to.
A soup fed to the dog or the troll counts one too: each round the DM reads their fresh feedings
in the survey (`isFeedingOf` with the character), and records each bowl in one by the feeding's
id and the bowl's. A feeding gone stale is not read again, so the work stays with the last twenty
minutes of feedings. A board takes five thousand records. `standingsOn` sums
the records per account, counting only those the DM minted; `givers` shows the top ten, the
player's own place below them, and the month's total.

## Food

Four things to eat grow in the world, each at home in a biome: mushrooms in woods and on moors,
berries on hills and in woods, herbs in town and marsh, fish by the shore and in marsh. The
scatter of a cell draws by its biome (`pickKind(r, biome)`), so foraging where a thing grows finds
it four times as often. Three things to eat light a hearth, and a bowl comes out; the bowl is a
thing like any other, to carry, drop or trade.

A bowl is a soup with a level (`soupLevelOf`, from `level` in its birth; see
[`lore.md`](lore.md)): 1 when the cook had the pot to themselves, 2 when someone else put something
in too, and 3 to 5 only from the lottery. A bowl from before levels reads as 1. Its name says it,
"a bowl of Long Lane soup (level 2)", and ladling says what it means. Each hearth is placed with
both kinds of bowl in two pools, and the server's rule picks the pool by the cooks' marks on what
is in the pot ([`policies.md`](policies.md)).

Every hearth has a dish of its own, named for the world's own name for its cell (the generated
one, never the map's, so the name can be had from a cell alone) and the lie of the land
(`dishName`):
"Long Lane soup" in town, a chowder by the shore, a broth in the hills, a pottage on the moor, a
hotpot in the marsh, a stew in the woods. A bowl is named for where it was ladled, which its
birth says, so a pack of bowls from different hearths is a collection. What went into a bowl is
not on it: the pot's bowls are minted when the hearth is placed, before anyone has cooked. It is
the cook's to remember, so ladling writes a page in their cookbook (`recipeOf`): the dish, the
kinds in the pot as it stood, the other givers by name where the cook knew them and counted
where not, and the day.
The cookbook is the player's own (the host's row, the local client's file), read with `cookbook`.

A full pot (six things) from three cooks or more is a feast (`hearthIsFeast`): the hearth text
and the picture say so, the bowls' pages are marked, the ticker tells of a feast laid within
view (a hearth new to the view is read once for whether it is a feast already, and a hearth's
delta is read back to know), and the DM's notice names the place and the cooks it saw, once:
the notice carries which feasts have been told of, since a pot never empties. Nothing more is enforced: the server's rule is the hearth's, and a feast is what
the world makes of a hearth that rule has filled.

A bowl has a use beyond the pack: `give troll soup` gives it to the troll, which eats only
something cooked (`eats`, the diet on the character; the dog eats anything), through a feeding room of the
troll's own (`feedingType` and `feedingUnique` name the character for all but the dog, so the
DM's reading of the dog's feedings, by type, never sees it). Fed, the troll gives the day's answer away: `talk troll` names the
thing the riddle means, for the rest of the day.

Fishing (`fishing.ts`) is the slow thing to do by the water. With a rod, a ware the peddler
sometimes carries (never scattered: a new kind that lay about would change what every seed
scatters for clients on the older build), a player at a shore or marsh cell casts a line
and comes back to it a minute and a half later; what comes up is the cell's, the day's and the
cast's to say by seed (`catchOf`, three casts in five; a cast is its slot of the day, so a
session that restarts cannot cast the same one twice), and a catch is a small fish the player
mints into their own pack. Five casts per cell per day, as far as a session knows. A line goes out only over open water: not where a door, hearth, wall, soup stand,
piggy bank or burning fire stands, nor where something lies on the ground (`inTheWay`; things
lying there can be taken first, while the pack has room). The rod is asked for before any of
that. Walking away leaves the line behind, and the map marks it `~`, or with an arrow at the edge
when it is out of view; once nothing nearer to hand wants saying, the hint gives the way back to
it, as a walk in blocks when near and in the player's units when far, and says when something
tugs it. Casting somewhere else winds the old line in, with its catch if it had been out its
while. A line is drawn in without the rod, and its catch is its own day's, so a
line out over midnight is not the new day's first cast.

## The pack

A player's pack is a Beacon room of their own, placed with their first step, whose policy lets
only them put things in or take them out. Its capacity is signed into the room when it is placed
and cannot change after, so the room is placed at the most a pack ever holds (`PACK_CAPACITY`, 30)
and the game keeps to the size the player has bought: twelve to begin with (`PACK_START`), one
more each time their stitches pay the next slot's cost, which rises as the pack grows (`slotCost`:
1, 1, 2, 2, 3, 4 ... 20 for the last, about 155 in all, roughly a month of daily play). Stitches
are earned by doing, at a rate per kind (`STITCH_RATE`): hands warmed and a riddle answered earn
one each, a feast earns two, and the rest earn one every so many times, every second door, every
third bowl or trade, every fifth fish, every hundredth cell of new ground (a cell is about 150 m
across, and new ground means no one had stood there before, so a hundred is a real walk, and
scarcer near cities). The session keeps the count of each kind (the tally) and reports it as it
goes; the tally lives with the player's settings (the host's row, the local client's file). `take`
and anything that lands in the pack keep to the bought size, with the rest falling at the player's
feet as a full room's would; like the day's casts, this is the game's rule and not the server's,
which a cooperative world can bear.

The pack screen (`i`) lists its things sorted by type (`sortPack`): soup, the best first, then
things to cook, keys and coins, tools, keepsakes, and anything the game does not know, each group
under a heading (`PACK_GROUPS`). A thing that came into the pack in the last two minutes is marked
new (`PACK_NEW_MS`). Nothing on the server says when a thing came in, so the session notes when it
first sees each one (`packArrivedAt`): what was in the pack at its first look counts as old, and a
thing that leaves and comes back is new again.

## Watchfires

[Watchfire](https://github.com/beacons-gg/games.watchfire) is another game on Beacon. Where both games
share a server, Elsewhere reads Watchfire's fires (discovery with `games: ["watchfire-door"]`) and
shows them: `*` on the map, and in the scene how many logs burn on one. A player may hang a pot
over a burning fire, which places Elsewhere's own hearth in that cell when the seed gave it no
puzzle room. One thing is done to the fire itself: `warm` leaves a reaction of Watchfire's kind
`warm` on the fire's kindling log, the one op its policy opens to every game (`games: ["*"]`),
once per account per fire by the server's rule; the scene counts the hands warmed there. Nothing
else is ever written to a fire.

## Servers

A player plays on a list of Beacon servers, the host's own and any they add (`servers add`), in
an order that is their priority. The host's come first, in the host's order, until the player
moves them: `servers up|down` (shift with the arrows on the screen) moves any server that
answered, the host's too. The host's servers cannot be removed, only moved. Once the player has moved something, the whole order is saved as origins (`serverOrder`), apart from their own list (`servers`), so a server the host retires drops out rather than becoming one the player added. A server the host adds later goes above the saved order, one the player adds goes below it, and a move steps past servers that did not answer, which keep their places (`packages/screen/src/order.ts`).
One of the player's own above one of the host's means that where both have a room for a cell,
the player sees their own server's, not the one everyone else sees; the servers screen and the
move say so. Reads fan out to every server and are merged: the first server
in the list that has a room for a cell wins the cell on the map, so where two servers cover the
same ground, both may hold a room for a cell and one is shown. A room lives on the server that
minted its id (the `@host` part), and every op on it goes there, whatever else is set: a thing
taken from a room on one server goes into a pack on another, since items are signed and carry no
server, and `warm` at a Watchfire fire goes to the fire's own server.

A server is on the list once. Connecting a list (`connectEach`) passes over an address already
had: another spelling of one before it, one written twice, one that answers as a server already
connected, and, for the player's own, any of the host's. The first place a server is named wins,
so a player who added a server before the host made it one of its own sees it as the host's. Their
saved list is left as it is, so the server comes back as theirs if the host drops it.

What a player uses each server for, beyond reading it, is two switches per server (`ServerUse`:
`rooms` and `seen`), set on the servers screen (`r`, `s`) or typed (`servers rooms|seen <server>
on|off`). Only the switches the player set are kept, by origin, in their settings (`serverUse`),
so the host's defaults keep applying to the rest; a server removed takes its choices with it. The
session reads the choice live beside the player's standing on each server (`use` on
`ServerStanding`), never on the server record itself, so the host's shared reader is kept. Both
switches are on at every server unless chosen or set otherwise:

- **rooms**: the server may take the rooms the player creates. A new room (a cell's, a puzzle's,
  the pack, a feeding) goes to one server: of the player's servers that take their rooms and admit
  their writes, the one whose coverage fits the cell most closely, the earlier in the list on a
  tie, as Beacon's own routing chooses (`coveringServer`). So a city server below the world's in
  the list still wins inside its patch, and two world-wide servers are settled by the order.
- **seen**: the player's presence is reported there, so others on that server see them, and their
  profile and mailbox may live there. Presence goes to every such server that covers the cell, and
  is withdrawn from a server the walk has left. Seen on no server, a player has no mailbox and no
  profile anywhere, so whispers to them fail: the switch is being a player on that server, not
  only showing on its map.

The servers screen says this in plain words: a key for both switches above the list, a line under
it with what the switches mean for the chosen server, and a warning when either is off on every
server (rooms off everywhere means no new place can be opened; seen off everywhere means no one
sees or can whisper to the player). Turning a switch by name says the same in the history.

A player may write to a server that admits the game (`game:elsewhere-mud` in its capabilities, or
no game list) and, where it enforces a members list (`access:members`), that has them as a
member; `servers join <address>` asks a `request` server's operator. A server that does not
admit the game refuses every write, reactions included, so a server whose fires are to be warmed
must admit the game; the switches are what keep it read-only otherwise. A map socket is open per
server whose coverage touches the view. `servers.ts` in the player package holds the routing.

The host sets the switches for its own servers with two lists beside the server list
(`ELSEWHERE_ROOMS_ON`, `ELSEWHERE_SEEN_ON`; the local client bakes the same from
`ELSEWHERE_BUILT_ROOMS_ON` and `ELSEWHERE_BUILT_SEEN_ON`), a list left unset meaning every
server; a player's own choice on a server overrides the host's default for it, unless the host
locks that switch (`ELSEWHERE_LOCKED_SWITCHES`: `rooms`, `seen` or both, unset by default so
players choose; the client bakes `ELSEWHERE_BUILT_LOCKED_SWITCHES`). A locked switch on the
host's servers is the host's default whatever the player chose; the screen shows it in blue and
offers no key for it, and the typed form says the host keeps it. The lock is for the host's own
servers only; on servers the player added, both switches stay theirs. The public
world is two servers: `mnxr.beacons.gg`, Elsewhere's own, first and alone in both lists, and
`9q72.beacons.gg`, Watchfire's, read for its fires and warmed at, where no room is made and no
player is seen unless they choose to be. The DM is simpler: it writes to the first server of
its list. This is Vestige's model (an ordered registry, placement by coverage then priority,
scout reporting as a per-server choice) in Elsewhere's terms, and nothing in Beacon's protocol
marks a server as one game's rather than another's.

## Whispers

A whisper is a message over Beacon's mailbox, so it reaches a player who is not in the world. A
player's mailbox lives on the first of their servers that keeps one and takes their writes, and
their signed profile names it (`services: [{ type: "mailbox", endpoint }]`) with their display
name, published to every server they may write to on the first arrival and when the name
changes, superseding whatever profile they held. To whisper, the session fetches the recipient's
best profile from its servers, reads the mailbox entry and sends there, whichever server that is;
a player whose profile names no mailbox takes none. The body is the game's own, a small JSON
record `{ k: "whisper", t }` of at most 200 characters, which fits a server's default 256-byte
limit; anything else in the mailbox is left alone. The session listens on the mailbox host's
live channel, reads what waited since the last session on arrival and after a reconnect, and
takes each whisper off the server once it has been said. The server never reads a body, but its
operator could: a whisper is private from other players, not from the world.

## Policies

`policies.ts` holds the room policies the game places. A policy is signed at placement and frozen,
and the server enforces it for every client, so this file is the game's rules. See
[`policies.md`](policies.md).
