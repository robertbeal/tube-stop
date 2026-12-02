# Agent instructions

Tube Stop is a Bun + Hono + `bun:sqlite` app. See `README.md` for what it does and how it is laid out.

## Tooling

- This is a **Bun stack**. Use `bun` for everything: `bun install`, `bun test`, `bun run <script>`.
- Bun, actionlint, shellcheck, hadolint and commitlint are installed by `mise` from `mise.toml`; run `mise install` if one is missing. Add new non-npm tools there, not as a global install.
- Never use `npm`, `pnpm` or `yarn`. They create a second lockfile and a different `node_modules`. `bun.lock` is the only lockfile; if another one appears, delete it and reinstall with `bun install --frozen-lockfile`.

## Before you finish

- Run `bun run check`. It runs actionlint, hadolint, shellcheck, the typecheck (the app, the browser scripts and the service worker), Biome lint, knip, rev-dep and all the tests, and it must pass.
- Fix what it reports. Do not loosen `biome.json`, `knip.json` or the `tsconfig*.json` files, or add `biome-ignore` comments, to make it pass. If a rule really is wrong for a file, say so and ask first.
- `bun run format` applies Biome's formatting and safe fixes.

## Rules

- Do not write comments, including JSDoc. `bun run check` fails on any comment in `src/` and `tests/` (`tests/comments.test.ts`). Make the code clear with names and types, and put anything worth knowing about behaviour in a test name.
- Code in `src/shared` must be used by more than one feature (`admin`, `user`, `sync`, `web`, or the entry files). Code used by one feature lives in that feature's folder. `tests/conventions.test.ts` enforces it.
- Do not commit unless asked. Commit messages are conventional commits (`feat:`, `fix:`, `chore:`…), because they decide the release version. The git hooks in `.githooks/` reject anything else on commit, lint staged files on commit and run `bun run check` on push, so never bypass the hooks with `--no-verify`.
- Do not add dependencies without asking.
- Never edit an existing database migration in `src/shared/db/`; append a new one.
- Tests sit next to the code they test (`*.test.ts`), with shared setup in `tests/`. They use a stub yt-dlp and no network.
