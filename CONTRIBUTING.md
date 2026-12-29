# Contributing

## Setup

You need Node 22 or newer.

```sh
npm ci
npm test
```

Tests use saved history in `fixtures/` and never touch the network.

## Pull requests

- Open them against the **default branch** of this repository.
- Put `Closes #N` in the description, where `N` is the issue you are working on.
- Add a test for what you change. `npm run typecheck` and `npm test` must pass.
- Keep one pull request to one issue.

## Rules that must hold

- Never ask for, accept or log a secret key.
- Do not log or store addresses or statements.
- Never guess a price. When there is none, say "no price found".
- No paid services: everything must run on free tools.

## Adding a fixture

```sh
npm run fixture -- some-name G...
```

This replaces addresses and transaction hashes, but the amounts stay real. Use an
account you own, or one you have permission to use.
