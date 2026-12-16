import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { allow, buildEnvironment, type Environment, logIn, send } from "../../tests/harness.ts";
import { claimDownload, finishDownload, pinVideo } from "../shared/db/queue.ts";
import { allowPianoVideo, makeCacheReady, videoId } from "../user/test-helpers.ts";
import { precachedFiles } from "./assets.ts";

type RenderedPage = {
    name: string;
    body: string;
};

async function allPages(): Promise<RenderedPage[]> {
    const render = async (source: Environment, path: string, pageCookie?: string) =>
        (await send(source, path, { cookie: pageCookie })).text();
    const setupBody = await render(await buildEnvironment({ withAdmin: false }), "/admin/setup");
    const environment = await buildEnvironment();
    allowPianoVideo(videoId, "Song");
    const cookie = await logIn(environment);
    return [
        { name: "child grid", body: await render(environment, "/") },
        { name: "player", body: await render(environment, `/watch/${videoId}`) },
        { name: "login", body: await render(environment, "/admin/login") },
        { name: "setup", body: setupBody },
        { name: "admin", body: await render(environment, "/admin", cookie) },
    ];
}

function titleOf(body: string): string {
    return /<title>(.*?)<\/title>/s.exec(body)?.[1] ?? "";
}

function navbarOf(body: string): string {
    return body.slice(body.indexOf('<nav class="navbar'), body.indexOf("</nav>"));
}

describe("every page", () => {
    test("uses bootstrap and follows the device theme", async () => {
        for (const page of await allPages()) {
            for (const wanted of [
                'href="/static/bootstrap.min.css"',
                'href="/static/style.css"',
                'src="/static/theme.js"',
                'name="viewport"',
                'name="color-scheme"',
                'class="navbar ',
                page.name === "player" ? "back-button" : "navbar-brand",
            ]) {
                expect(page.body, `${page.name} page is missing ${wanted}`).toContain(wanted);
            }
            expect(
                page.body.indexOf("theme.js"),
                `${page.name} loads the theme script after the stylesheet, so the wrong theme could flash`,
            ).toBeLessThan(page.body.indexOf("bootstrap.min.css"));
        }
    });

    test("loads nothing from outside the app", async () => {
        const external = /(?:src|href|action)="(?:https?:)?\/\//;
        for (const page of await allPages()) {
            expect(page.body, `${page.name} page loads or links something external`).not.toMatch(external);
        }
    });

    test("has a distinct title ending with the app name", async () => {
        const titles = Object.fromEntries((await allPages()).map((page) => [page.name, titleOf(page.body)]));

        for (const [name, title] of Object.entries(titles)) {
            expect(title, `${name} title`).toEndWith("Tube Stop");
        }
        expect(titles.login).not.toBe(titles.admin);
        expect(titles.setup).not.toBe(titles.login);
        expect(titles.player).not.toBe(titles["child grid"]);
    });
});

describe("static assets", () => {
    test.each([
        ["/static/bootstrap.min.css", "text/css", "Bootstrap  v5.3", 100_000],
        ["/static/bootstrap-LICENSE.txt", "text/plain", "MIT License", 500],
        ["/static/theme.js", "text/javascript", "prefers-color-scheme", 100],
        ["/static/style.css", "text/css", ".video-card", 100],
        ["/static/forms.js", "text/javascript", "spinner-border", 500],
        ["/player.js", "text/javascript", "loopToggle", 500],
        ["/player.css", "text/css", ".player-controls", 500],
    ])("%s is served as %s", async (path, contentType, mustContain, minimumBytes) => {
        const environment = await buildEnvironment();

        const response = await send(environment, path);
        const body = await response.text();

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toStartWith(contentType);
        expect(body.length).toBeGreaterThanOrEqual(minimumBytes);
        expect(body).toContain(mustContain);
    });

    test("every script is served as plain JavaScript, with no TypeScript left in it", async () => {
        const environment = await buildEnvironment();
        const parser = new Bun.Transpiler({ loader: "js" });
        for (const path of [...Object.keys(precachedFiles).filter((route) => route.endsWith(".js")), "/sw.js"]) {
            const body = await (await send(environment, path)).text();
            expect(() => parser.transformSync(body), path).not.toThrow();
        }
    });

    test("a file that is not in the static folder is not found", async () => {
        const environment = await buildEnvironment();
        for (const path of ["/static/nothing.css", "/static/", "/static/..%2Fapp.tsx", "/static/.hidden"]) {
            expect((await send(environment, path)).status, path).toBe(404);
        }
    });
});

describe("the child's navbar", () => {
    test("offers only the home link", async () => {
        const environment = await buildEnvironment();
        allowPianoVideo(videoId, "Song");

        for (const path of ["/", `/watch/${videoId}`]) {
            const navbar = navbarOf(await (await send(environment, path)).text());
            expect(navbar, path).toContain('href="/"');
            expect(navbar, path).not.toContain("<form");
            expect(navbar, path).not.toContain("/admin");
        }
    });
});

describe("the admin navbar", () => {
    test("holds who is logged in and the logout button", async () => {
        const environment = await buildEnvironment();
        const cookie = await logIn(environment);

        const navbar = navbarOf(await (await send(environment, "/admin", { cookie })).text());

        for (const wanted of ["Logged in as", "<strong>parent</strong>", 'action="/admin/logout"', "Log out"]) {
            expect(navbar).toContain(wanted);
        }
    });
});

describe("the player page", () => {
    test("contains every element the player script looks for", async () => {
        const script = await Bun.file(join(import.meta.dir, "../user/player.ts")).text();
        const environment = await buildEnvironment();
        allowPianoVideo(videoId, "Song");
        const body = await (await send(environment, `/watch/${videoId}`)).text();

        const wanted = [...script.matchAll(/byId\(["']([^"']+)["'],/gu)].map((match) => match[1]);

        expect(wanted.length, "the pattern needs updating if player.ts changed").toBeGreaterThanOrEqual(15);
        for (const id of wanted) {
            expect(body, `player.ts looks for #${id}`).toContain(`id="${id}"`);
        }
    });

    test("shows the local thumbnail as the poster while the video loads", async () => {
        const environment = await buildEnvironment();
        allowPianoVideo(videoId, "Song");

        const body = await (await send(environment, `/watch/${videoId}`)).text();

        expect(body).toContain(`poster="/thumb/${videoId}"`);
    });

    test("every control has a spoken name", async () => {
        const environment = await buildEnvironment();
        allowPianoVideo(videoId, "Song");
        await makeCacheReady(environment, videoId, "data");

        const body = await (await send(environment, `/watch/${videoId}`)).text();
        const player = body.slice(body.indexOf('id="player"'), body.indexOf('class="watch-details"'));

        const unnamed = [...player.matchAll(/<(button|a)\b([^>]*)>(.*?)<\/\1>/gs)]
            .filter(([, , attributes]) => !/aria-label="[^"]+"/.test(attributes ?? ""))
            .filter(([, , , content]) => (content ?? "").replace(/<[^>]*>/g, "").trim() === "")
            .map(([tag]) => tag);
        expect(unnamed, "buttons and links with no name").toEqual([]);
        expect(player).toMatch(/<input[^>]*type="range"[^>]*aria-label="Seek"/);
        expect(body).toContain('role="region" aria-label="Video player: Song"');
        for (const name of ["Play", "Back 10 seconds", "Forward 10 seconds", "Full screen", "Back to videos"]) {
            expect(player, name).toContain(`aria-label="${name}"`);
        }
    });

    test("speed and loop open from a button that says whether they are open", async () => {
        const environment = await buildEnvironment();
        allowPianoVideo(videoId, "Song");

        const body = await (await send(environment, `/watch/${videoId}`)).text();

        expect(body).toMatch(/id="settingsButton"[^>]*aria-expanded="false"[^>]*aria-controls="settings"/);
        expect(body).toMatch(/id="settings"[^>]*hidden/);
        expect(body).toContain('aria-pressed="false"');
        expect(body).toContain('<legend class="h6">Speed</legend>');
        expect(body.match(/type="radio"[^>]*name="speed"/g)).toHaveLength(5);
    });

    test("the controls are switched off until the video is ready, and the browser's controls stay without the script", async () => {
        const environment = await buildEnvironment();
        allowPianoVideo(videoId, "Song");

        const notReady = await (await send(environment, `/watch/${videoId}`)).text();
        await makeCacheReady(environment, videoId, "data");
        const ready = await (await send(environment, `/watch/${videoId}`)).text();

        expect(notReady).toMatch(/id="transport"[^>]*inert/);
        expect(ready).not.toMatch(/id="transport"[^>]*inert/);
        expect(ready).toMatch(/<video[^>]*controls/);
        expect(ready).toMatch(/id="controls"[^>]*hidden/);
    });

    test("the way back is in the top bar, not below the video", async () => {
        const environment = await buildEnvironment();
        allowPianoVideo(videoId, "Song");

        const body = await (await send(environment, `/watch/${videoId}`)).text();

        expect(navbarOf(body)).toContain('aria-label="Back to videos"');
        expect(body.slice(body.indexOf('class="watch-details"'))).not.toContain("Back");
    });

    test("the title is the video title and is escaped", async () => {
        const environment = await buildEnvironment();
        allow({ youtubeId: videoId, title: "Tom & <b>Jerry</b>", channelName: "Cartoons" });

        const body = await (await send(environment, `/watch/${videoId}`)).text();

        expect(body).toContain("<title>Tom &amp; &lt;b&gt;Jerry&lt;/b&gt; · Tube Stop</title>");
        expect(body).not.toContain("<b>Jerry</b>");
    });

    test("the waiting and failure messages are hidden until needed", async () => {
        const environment = await buildEnvironment();
        allowPianoVideo(videoId, "Song");

        const notReady = await (await send(environment, `/watch/${videoId}`)).text();
        await makeCacheReady(environment, videoId, "data");
        const ready = await (await send(environment, `/watch/${videoId}`)).text();

        const waitingShown = /id="wait"[^>]*role="status"\s*>/;
        expect(notReady).toMatch(waitingShown);
        expect(ready).not.toMatch(waitingShown);
        expect(notReady).toMatch(/id="fail"[^>]*hidden/);
    });
});

describe("video cards", () => {
    test("shows the duration and a star for saved videos", async () => {
        const environment = await buildEnvironment();
        allow({ youtubeId: videoId, title: "Song", duration: 3661 });
        pinVideo(videoId);
        claimDownload();
        finishDownload(videoId, join(environment.mediaDir, "song.mp4"));

        const body = await (await send(environment, "/")).text();

        expect(body).toContain("1:01:01");
        expect(body).toContain('title="Saved"');
    });
});
