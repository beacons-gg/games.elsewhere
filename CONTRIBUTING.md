# Contributing

Elsewhere isn't taking pull requests from outside contributors right now. Issues are welcome:
open one to report a bug or to propose a change. Report a security problem in private, as
[`SECURITY.md`](SECURITY.md) says. Never open a public issue for one.

## Reporting a bug

Say how you play (the download, with its `elsewhere --version`, or over SSH), your system and
terminal, what you did and what happened. A copy of the screen helps a lot.

Never put your twelve words (`phrase`), or your player file, in an issue.

## Proposing a change

Say what the problem is and the change you have in mind. A rule that matters between players
belongs in a room's policy, where the Beacon server enforces it, not only in the game
([`doc/policies.md`](doc/policies.md)). The server is game-agnostic, so a change to Beacon itself
goes to [beacons.gg](https://beacons.gg).

## Running it

The [README](README.md#running-it-locally) says how to run the game against a Beacon server of
your own, and the docs in [`doc/`](doc) say how each part works. `bun run gate` runs every check
CI runs: the typecheck, lint, format check and tests. The tests need no network.

## How a change is made

The maintainers work in these steps:

1. The gate passes (`bun run gate`).
2. A code review pass and a simplify pass, with their findings fixed.
3. The docs that describe the change move with it.
4. The change goes to `main`. A release is a `v*` tag, which builds the downloads
   (`.github/workflows/release.yml`).

## License

Elsewhere is under the [Apache License 2.0](LICENSE).
