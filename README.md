# Tube Stop

A curated, ad-free, comment-free YouTube viewer for kids. A parent allows whole channels
or single videos; the child can only browse and watch what is allowed. There is no search.

This is the Bun + Hono + `bun:sqlite` version. It starts with a fresh database and is **not
compatible with the data of the earlier Go version**.

## How it works

**Curation.** Each video has a rule:

| Rule | Meaning |
|---|---|
| `allow` | Watchable on its own, even if its channel is not allowed. Set by pasting a video URL. |
| `inherit` | Watchable while its channel is allowed. Set for videos found by channel sync. |
| `block` | Hidden, even if its channel is allowed. |

Pasting a channel URL allows the channel; its 50 newest videos are synced hourly
(`SYNC_INTERVAL`) and on demand. Videos are shown newest first by upload date. For channel
listings YouTube only gives an approximate date (accurate to the day), which is enough for
ordering; videos with no known date follow the dated ones.

**Removing.** In the admin list, *Remove* on a video from an allowed channel blocks it
(and deletes its files) so the next sync cannot bring it back; the button is labelled
"Remove (stays hidden)". Any other video is deleted outright. Removing a *channel* hides its
videos and deletes their watch-once cache files, but keeps kept files (use *Stop keeping* on those by hand).

**Recently added.** The child's home page starts with a *Recently added* row of the last 10 things a parent
added: each video allowed on its own, and, for each channel allowed, only its newest video, picked when the
channel is first synced (so a channel with a long back catalogue does not fill the row). Later uploads on a
channel do not count, and removing a channel then allowing it again counts as new. If the picked video is
blocked or removed, or watched while *Hide watched* is on, it leaves the row and nothing takes its place.
The row is left out when a channel is picked and when it is empty, it has no *See all* page, and it is not
part of the *Pinned only* view. Videos added before this was kept have no date, so the row starts empty and
fills as things are added.

**Lists are paged:** 24 videos per page for the child ("More videos"), 100 per page in the admin.

**Playing.** Everything plays from a local file so seeking, speed control and A-B loop work.

- **Watch once.** The first time a video is opened, a 720p copy is downloaded to `CACHE_DIR`
  and the page shows "getting ready" until it can play. Copies not played for
  `CACHE_TTL_DAYS`, or beyond `CACHE_MAX_GB` (least recently played first), are deleted hourly.
- **Kept.** A parent can press *Keep* on a video in the admin list: it is downloaded at up to `KEEP_MAX_HEIGHT` into
  `MEDIA_DIR/<channel>/<date> - <title> [id].mp4` with a `.jpg` thumbnail, and kept until *Stop keeping*.
  Point Jellyfin at `MEDIA_DIR` (read-only) to watch kept videos there too. Stopping deletes the files.

**Thumbnails** are served from this app (`/thumb/{id}`): a kept video's own picture if it
has one, otherwise a copy fetched from YouTube once and saved in `DATA_DIR/thumbs`, so the child's
browser never contacts YouTube. They are deleted when a standalone video is removed.

Opening a page never changes anything; the page's script asks for the download
(`POST /api/videos/{id}/prepare`) and reports plays (`POST /api/videos/{id}/played`).

**Pinning to a device.** The child's pages are an installable web app that can work away from the server.
Open it once at home, then use the browser's *Install app* / *Add to Home screen*. On a video's page, the
child presses **📌 Pin** to keep that video on *this* device, and **Unpin** to free the room again. Each device
has its own pins, so a tablet and a laptop can hold different videos. This is separate from *Keep* in the
admin area, which keeps a copy on the server.

- A pinned video is downloaded to the browser's storage. If the server has no file for it yet, it fetches one
  first (the same wait as pressing play on a new video). It carries on if the child leaves the page.
- Pinned videos play from the device even at home, so they start at once, and seeking, speed and A-B loop work
  as usual. They also play when the server cannot be reached.
- **📌 Pinned only** (beside *Hide watched*) narrows any list to the pinned videos, topic by topic, and can be
  combined with *Hide watched*. It is remembered on the device. Because pins belong to the device, the browser
  draws that list itself, from details it refreshes from the server (title, topics, channel, whether watched)
  each time a page opens. Pinned cards carry a "📌 Pinned" badge.
- **Without a connection the pages stay as they were.** A blue bar slides down across the top of every page to
  say there is no connection, and goes away by itself when the server can be reached again. Everything the child
  could browse a moment ago is still there, and any video opens. Only playing fails: a video that is not pinned
  shows "This video isn't pinned. Pin it at home to watch it anywhere." in the player. Pinned videos play as
  normal. The hide-watched button is disabled, as it changes a setting on the server.
- To make that work, the device keeps the pages the child has browsed and their thumbnails (with the server out
  of reach, or slow to answer for over 3 seconds, the kept copy is shown), and each time the home page opens it
  also keeps the first page of every topic, *More videos* and *Recently watched*. It remembers the name and
  picture of every video it has been shown, so a video's page opens even if it never was. A page that was never
  kept (a channel, or page 2 of a list) says so instead of failing.
- Plays and "watched" marks made offline are sent to the server the next time it is reachable.
- Each time a page opens and the server answers, the device asks which of its pins are still allowed: a video
  the parent has blocked or removed is deleted from the device.
- A device keeps at most `OFFLINE_MAX_GB` of pinned videos (and no more than 90% of the room the browser says is
  free). When it is full, pinning says so and nothing is deleted by itself: unpin a video first.
- On a touch device held sideways, the video fills the screen and the pin button is out of the way: turn it
  upright to pin.

This needs a secure address: `https://`, or `localhost`. Browsers do not offer service workers on plain
`http://` to other machines. Pins live in the browser's own storage, which it may clear if the device runs short
of space; pinning asks the browser to keep it, and installing the app makes that more likely. Do not use a
private window, and do not let the browser clear site data when it closes (Firefox-based browsers such as
LibreWolf and IronFox can do this: add an exception for the site).

## Run

Once it is running, the child's view is at http://localhost:8080/ and the admin area at
http://localhost:8080/admin. Settings are environment variables, listed under [Settings](#settings).

### Docker

    services:
      tube-stop:
        image: ghcr.io/robertbeal/tube-stop:latest
        restart: unless-stopped
        user: "4217:4217"   # the owner of ./tube-stop on the host
        ports:
          - "8080:8080"
        volumes:
          - ./tube-stop:/app
        environment:
          CACHE_MAX_GB: 20
          KEEP_MAX_HEIGHT: 1080

Everything is kept under `/app`: `data/` (the database and thumbnails), `media/` (kept videos, one
folder per channel: point Jellyfin here, read-only) and `cache/` (watch-once copies, deleted automatically).
To put one somewhere else, mount it over its folder, for example `./videos:/app/media`. Keeping them under one
mount is the simplest, and lets files move between the folders instantly.

The app never runs as root. By default it runs as user 1000, but set `user:` to the owner of the folder you
mount (as above, using your own numbers: `ls -ldn tube-stop` shows them). If the folder does not exist, Docker
creates it owned by root, and the app stops with `cannot open the database in /app/data: EACCES`: create it
first with `mkdir tube-stop && chown 4217:4217 tube-stop`. With a named volume instead of a host folder
(`tube-stop:/app`), Docker gives the app ownership itself and you can leave out `user:`.

The image has the app, `ffmpeg` and `yt-dlp`, for `amd64` and `arm64`. Pick a tag:

| Tag | Use it to |
|---|---|
| `latest` | follow the newest release |
| `1.2` | stay on one minor version, and get its fixes |
| `1.2.3` | stay on exactly one version |

YouTube changes often, so a new `yt-dlp` is released as a new version of the app within a day. Pull again (or use
something like Watchtower) to get it. The image says which `yt-dlp` it has in its `yt-dlp.version` label.

### Binary

Each GitHub release has the app compiled into one executable, about 50 MB to download, with a `SHA256SUMS`
file. Use the `amd64` or `arm64` one for your machine, or the `-musl` one on Alpine (after
`apk add libstdc++ libgcc`). Install `yt-dlp` and `ffmpeg` and put them on `PATH`, then run `./tube-stop`.
`./tube-stop reset-admin` works too.

### From source

Requires [Bun](https://bun.sh), `yt-dlp` and `ffmpeg` on `PATH`.

    bun install
    bun start

## Admin accounts

**First run.** There is no default password. While no admin account exists, `/admin` leads to a
setup page, and the app prints a one-time **setup code** (like `7K2P-Q9XM`) in its log. Enter the
code plus a username and password to create the account; this proves you can read the server's
log, so a stranger on your network cannot claim the account first. After that the setup page
disappears for good (it returns 404).

**Passwords** (at least 8 characters) are never stored: only a salted hash is. Logging in with an unknown username takes as long as a wrong password
and gives the same message, so accounts cannot be discovered. Change your password from the admin
page; that signs out every other login.

**Sessions** are a random token in a cookie (HttpOnly, SameSite=Strict, and Secure when served over
HTTPS), last `ADMIN_SESSION_DAYS`, and are kept in memory, so a restart logs you out. Five wrong
passwords or setup codes in a minute refuse further attempts for a minute. The password still
travels in clear text over plain HTTP, so put the app behind HTTPS (a reverse proxy that sets
`X-Forwarded-Proto: https`) if it is reachable beyond your LAN.

**Forgotten password.** On the machine running the app, with the same `DATA_DIR`:

    bun src/main.ts reset-admin

This deletes the admin account (videos, channels and settings are kept). Open `/admin` again and
the app prints a fresh setup code. In the container: `docker exec <container> tube-stop reset-admin`.

## Settings

| Env | Default |
|---|---|
| `HOST` | `0.0.0.0` |
| `PORT` | `8080` |
| `DATA_DIR` / `MEDIA_DIR` / `CACHE_DIR` | `./data` / `./media` / `./cache` |
| `YTDLP_BIN` | `yt-dlp` |
| `KEEP_MAX_HEIGHT` | `1080` |
| `ADMIN_SESSION_DAYS` | `30` (1 to 400) |
| `CACHE_TTL_DAYS` / `CACHE_MAX_GB` | `7` / `20` |
| `OFFLINE_MAX_GB` | `10` (the most a device keeps pinned) |
| `SYNC_INTERVAL` | `1h` (durations like `30m`, `1h30m`, `500ms`) |

Empty values mean the default. Invalid values stop the app at startup with a message naming each
problem. `ADMIN_PASSWORD` is ignored: accounts are created in the browser.

## Development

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

## Licence

Copyright (C) 2026 robertbeal

Tube Stop is free software: you can redistribute it and/or modify it under the terms of the GNU
General Public License as published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version (SPDX: `GPL-3.0-or-later`). It is distributed in the
hope that it will be useful, but WITHOUT ANY WARRANTY. See [LICENSE](LICENSE) for the full text.

Third-party code keeps its own licence: Bootstrap (MIT) is in `src/web/static/bootstrap-LICENSE.txt`. `yt-dlp` and `ffmpeg` are separate programs that Tube Stop runs; they are not part of this project or its licence.
