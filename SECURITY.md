# Security

Please don't report a security problem in a public issue. Report it privately instead: on
GitHub, open the repository's **Security** tab, then **Report a vulnerability**. We'll answer
there, and say when a fix is out.

## What counts

- **The SSH host** (`apps/host`). Examples: reaching another player's session or account,
  reading the recovery phrases it keeps for players (sealed with `ELSEWHERE_SECRET`), getting
  around its session limits, or taking it down cheaply.
- **The game on your own computer** (`apps/play`, and the release downloads). Examples: leaking
  a player's recovery phrase or player file, letting text from the world (a name, a postcard, a
  whisper) take over the terminal, or running code it shouldn't.
- **The dungeon master** (`apps/dm`). Examples: making it write something it shouldn't, sign for
  you, or give a prize to the wrong player.
- **The release builds.** Anything that could put something into a download that isn't from
  this repository.

## What doesn't

- **Beacon itself.** The world lives on Beacon servers, which hold and enforce the rooms' rules
  ([`doc/policies.md`](doc/policies.md)). A problem in a Beacon server or its SDK goes to
  [beacons.gg](https://beacons.gg).
- **The rules the game keeps.** A few limits are counted by the game, not the server, so a
  changed game can go past them. That's known and on purpose, in a cooperative world:
  - the pack's size beyond the slots a player has bought (the server holds it to 30),
  - the day's casts of a fishing line,
  - the stitches a player has earned.
- **Finding things early.** The world is made from seeds in this source, so reading it can tell
  you where a door, a riddle's answer or the week's piggy bank is. It spoils the hunt, but it
  wins nothing: the lottery's draw is seeded by the dungeon master's signature, which nobody
  else can make.

## For players

Your twelve words (`phrase` in the game) are your account. Nobody working on Elsewhere will
ever ask for them. Don't paste them, or your player file, into an issue, a report or a chat.
