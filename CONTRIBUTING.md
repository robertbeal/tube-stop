# Contributing

This is a **Bun stack**: Bun runs the app, the tests and every script, and `bun.lock` is the only lockfile. Use
`bun`, not `npm`, `pnpm` or `yarn`, which would add a lockfile and a different `node_modules`.

The tools that are not npm packages (Bun itself, actionlint, shellcheck, hadolint and commitlint) are pinned in `mise.toml`. Install [mise](https://mise.jdx.dev) once, then run `mise install` in the repo. CI uses the same file, so the versions match.

Run `bun run check` to run everything: actionlint, hadolint, shellcheck, typecheck, Biome lint, knip, rev-dep and all the tests. It is what CI runs, so it
should pass before you commit.

    bun run check      # actionlint + hadolint + shellcheck + typecheck + biome lint + knip + rev-dep + tests, for CI
    bun test           # all tests (stub yt-dlp, no network)
    bun run knip       # unused files, exports and dependencies
    bun run actionlint # GitHub workflows
    bun run hadolint   # the Dockerfile
    bun run shellcheck # the shell scripts and git hooks
    bun run rev-dep    # circular imports, orphan files, unused exports and dependencies, duplicated code
    bun run typecheck  # the app, the browser scripts (tsconfig.browser.json) and the service worker (tsconfig.worker.json)
    bun run format     # biome format and fix

`bun install` points git at the hooks in `.githooks/`. On commit it runs Biome on the staged files (format, safe fixes and lint, with warnings as errors) and re-stages what it fixed, and rejects messages that are not [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix(scope):`, `chore:`…) with [commitlint](https://github.com/conventionalcommit/commitlint) (`.commitlint.yaml`), because the commit type decides the release version. It also runs actionlint when a workflow file is staged, hadolint when the Dockerfile is and shellcheck when a shell script or hook is. On push it runs `bun run check`, so problems show up before CI.

Source is in `src/` (`main.ts` and `serve.ts` for startup, `admin/` for accounts, login and the admin page, `user/` for the child's pages and player, `sync/` for channel syncing and the download worker, `web/` for the Hono app and what the pages share, `shared/` for config, the database, yt-dlp and the rest); tests sit next to the code they test (`*.test.ts`), with the shared test setup in `tests/`.

**Building the image.** The image copies in a compiled app instead of compiling one, so make that first:

    bun build --compile --minify --target=bun-linux-x64-musl src/main.ts --outfile dist/tube-stop-linux-amd64-musl
    bun build --compile --minify --target=bun-linux-arm64-musl src/main.ts --outfile dist/tube-stop-linux-arm64-musl
    docker build -t tube-stop .

Add `--platform linux/amd64,linux/arm64` with `docker buildx build` for both architectures. `scripts/test-image.sh
tube-stop` then checks that the image runs. To build a standalone binary for this machine:
`bun build --compile --minify src/main.ts --outfile tube-stop`.

**Releasing is automatic.** Everything is built from `main`, and [semantic-release](https://semantic-release.gitbook.io)
works out the version from the commit messages ([conventional commits](https://www.conventionalcommits.org)), so
there are no tags to push by hand. With its standard rules:

| Commit pushed to `main` | Release |
|---|---|
| `fix:` or `perf:` | patch (0.2.0 → 0.2.1) |
| `feat:` | minor (0.2.0 → 0.3.0) |
| a `!` after the type (`feat!:`), or a `BREAKING CHANGE:` line | major (0.2.0 → 1.0.0) |
| anything else (`docs`, `ci`, `refactor`, `test`, `chore`…) | none: only the checks run |

`.github/workflows/release.yml` runs `bun run check` and asks semantic-release what the next version is. If there
is one, it compiles the four Linux binaries, builds the image, starts it (`scripts/test-image.sh`), pushes it to
`ghcr.io` as `1.2.3`, `1.2`, `1` (not for `0.x`) and `latest`, and creates the `v…` tag and GitHub release with the
binaries attached. A failure at any point stops there, before anything is tagged. Run the workflow by hand from the
Actions tab to retry.

`.github/workflows/pull-request.yml` runs the same `bun run check` on every pull request, checks that each commit message in it follows commitlint's rules, then compiles the binaries, builds the image and starts it with the same `scripts/test-image.sh`. It publishes nothing. Pull requests are merged by rebase only, so every commit in one lands on `main` with its message unchanged and semantic-release reads exactly what was checked. Allow only rebase merging in the repository settings, require linear history, and make the `check` and `image` jobs required in the branch protection settings so a pull request cannot merge without them.

The `yt-dlp` version is pinned at the top of the `Dockerfile`. Every night `.github/workflows/update-ytdlp.yml`
checks for a newer one and, if there is, commits `fix(deps): update yt-dlp to …` to `main`, which releases a new
version like any other fix.

**Changing the schema:** append a new migration in `src/shared/db/`; never edit an existing one.
