# Contributing

Elsewhere isn't taking pull requests from outside contributors right now. Issues are welcome:
open one to report a bug or to propose a change. Report a security problem in private, as
[`SECURITY.md`](SECURITY.md) says. Never open a public issue for one.

## Reporting a bug

Open an issue with the bug form. It asks how you play (the download, with its
`elsewhere --version`, or over SSH), your terminal, and what happened. A screenshot of the
terminal helps a lot.

Never put your 12 recovery words (`settings`, then **P**), or your player file, in an issue.

## Proposing a change

Say what the problem is and the change you have in mind. A rule that matters between players
belongs in a room's policy, where the Beacon server enforces it, not only in the game
([`doc/policies.md`](doc/policies.md)). The server is game-agnostic, so a change to Beacon itself
goes to [beacons.gg](https://beacons.gg).

## Running it

The [README](README.md#develop) says how to run the game against a Beacon server of
your own, and the docs in [`doc/`](doc) say how each part works. `bun run gate` runs every check
CI runs: the typecheck, lint, format check and tests. The tests need no network.

## How a change is made

The maintainers work in these steps:

1. The change is made on a branch off `main`.
2. The gate passes (`bun run gate`).
3. A code review pass and a simplify pass, with their findings fixed.
4. The docs that describe the change move with it.
5. The change goes up as a pull request. `main` takes changes only that way: CI's gate has to
   pass, and the pull request is squashed into one commit.
6. A release is a `v*` tag on `main`, which builds the downloads
   (`.github/workflows/release.yml`).

## License

Elsewhere is under the [Apache License 2.0](LICENSE).
