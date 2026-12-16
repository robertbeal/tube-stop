# Tube Stop

A curated, ad-free, comment-free YouTube viewer for kids. A parent allows whole channels or single videos; the child can only browse and watch what is allowed. No search.

## Features

- **Curation:** Allow, block, or inherit videos from allowed channels. Add channels (50 newest videos synced hourly) or individual videos.
- **Removing:** *Remove* on a video from an allowed channel blocks it (and deletes its files) so the next sync cannot bring it back. Any other video is deleted. Removing a channel hides its videos and deletes their cache files, but keeps kept files.
- **Watch once:** First play downloads a 720p copy to local cache, then auto-deletes after `CACHE_TTL_DAYS` or when storage exceeds `CACHE_MAX_GB`.
- **Keep videos:** Download and store videos permanently at up to `KEEP_MAX_HEIGHT`. Point Jellyfin at `MEDIA_DIR` to watch from there.
- **Pin to device:** Install the web app on a tablet or laptop. Pin videos for offline viewing; they play locally without server access.
- **Pinning requirements:** the app must be served over `https://` or `localhost`, because browsers do not offer service workers on plain `http://` to other machines. Pins live in the browser's own storage, which it may clear when space runs short; installing the app makes that less likely. Avoid private windows, and do not let the browser clear site data on close (Firefox-based browsers such as LibreWolf and IronFox can: add an exception for the site). A device keeps at most `OFFLINE_MAX_GB` of pins.
- **Recently added:** Home page shows the last 10 items a parent added (one newest video per channel).
- **No external contact:** Thumbnails served locally; child's browser never reaches YouTube.

## Running

Once it is running, the child's view is at http://localhost:8080/ and the admin area at http://localhost:8080/admin.

### Docker

```yaml
services:
  tube-stop:
    image: ghcr.io/robertbeal/tube-stop:latest
    restart: unless-stopped
    user: "4217:4217"   # owner of ./tube-stop on the host
    ports:
      - "8080:8080"
    volumes:
      - ./tube-stop:/app
    environment:
      CACHE_MAX_GB: 20
      KEEP_MAX_HEIGHT: 1080
```

Everything is kept under `/app`: `data/` (the database and thumbnails), `media/` (kept videos, one folder per channel: point Jellyfin here, read-only) and `cache/` (watch-once copies, deleted automatically). To put one somewhere else, mount it over its folder, for example `./videos:/app/media`. Keeping them under one mount is the simplest, and lets files move between the folders instantly.

The app never runs as root. By default it runs as user 1000, but set `user:` to the owner of the folder you mount (`ls -ldn tube-stop` shows the numbers). If the folder does not exist, Docker creates it owned by root, and the app stops with `cannot open the database in /app/data: EACCES`: create it first with `mkdir tube-stop && chown 4217:4217 tube-stop`. With a named volume (`tube-stop:/app`), Docker gives the app ownership itself and you can leave out `user:`.

The image has the app, `ffmpeg` and `yt-dlp`, for `amd64` and `arm64`. Pick a tag:

| Tag | Use it to |
|---|---|
| `latest` | follow the newest release |
| `1.2` | stay on one minor version, and get its fixes |
| `1.2.3` | stay on exactly one version |

YouTube changes often, so a new `yt-dlp` is released as a new version of the app within a day. Pull again (or use something like Watchtower) to get it. The image says which `yt-dlp` it has in its `yt-dlp.version` label.

### Binary

Download a compiled app from [GitHub Releases](https://github.com/robertbeal/tube-stop/releases) (~50 MB, with a `SHA256SUMS` file). Requires `yt-dlp` and `ffmpeg` on `PATH`.

```bash
./tube-stop
./tube-stop reset-admin  # reset the admin account
```

Use the `amd64` or `arm64` binary for your machine, or `-musl` on Alpine (after `apk add libstdc++ libgcc`).

### From source

Requires [Bun](https://bun.sh), `yt-dlp` and `ffmpeg` on `PATH`.

```bash
bun install
bun start
```

## First run & admin setup

**First run:** No default password. While no admin account exists, `/admin` shows a setup page. The app prints a one-time **setup code** (like `7K2P-Q9XM`) to the log. Enter it plus a username and password to create the account. After that, the setup page returns 404.

**Passwords** (min 8 characters) are hashed, never stored. Unknown usernames take as long to check as wrong passwords. Change your password from the admin page; it signs out all other sessions.

**Sessions** are HttpOnly, SameSite=Strict cookies that last `ADMIN_SESSION_DAYS` (default 30, range 1–400). Failed logins are rate-limited (5 wrong attempts per minute). The app needs HTTPS for security in production (use a reverse proxy with `X-Forwarded-Proto: https` if behind one).

**Reset admin:** On the host machine:

```bash
bun src/main.ts reset-admin
```

In Docker: `docker exec <container> tube-stop reset-admin`

This deletes the account only; videos, channels and settings stay.

## Configuration

| Environment variable | Default | Notes |
|---|---|---|
| `HOST` / `PORT` | `0.0.0.0` / `8080` | Listening address |
| `DATA_DIR` / `MEDIA_DIR` / `CACHE_DIR` | `./data` / `./media` / `./cache` | Storage locations |
| `YTDLP_BIN` | `yt-dlp` | Path to yt-dlp |
| `KEEP_MAX_HEIGHT` | `1080` | Video download quality (pixels) |
| `ADMIN_SESSION_DAYS` | `30` | Session lifetime (1–400 days) |
| `CACHE_TTL_DAYS` / `CACHE_MAX_GB` | `7` / `20` | Watch-once cache lifetime |
| `OFFLINE_MAX_GB` | `10` | Max pinned videos per device |
| `SYNC_INTERVAL` | `1h` | Channel sync frequency (`30m`, `1h30m`, `500ms`, etc) |

Invalid values stop the app at startup. Empty values use the default. `ADMIN_PASSWORD` is ignored: accounts are created in the browser.

## Contributing

This is a **Bun stack**. See [`CONTRIBUTING.md`](CONTRIBUTING.md) for setup, testing, and release procedures.

## Licence

Copyright (C) 2026 robertbeal

Tube Stop is free software: you can redistribute it and/or modify it under the terms of the GNU
General Public License as published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version (SPDX: `GPL-3.0-or-later`). It is distributed in the
hope that it will be useful, but WITHOUT ANY WARRANTY. See [LICENSE](LICENSE) for the full text.

Third-party code keeps its own licence: Bootstrap (MIT) is in `src/web/static/bootstrap-LICENSE.txt`. `yt-dlp` and `ffmpeg` are separate programs that Tube Stop runs; they are not part of this project or its licence.
