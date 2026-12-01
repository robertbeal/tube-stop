import { spyOn } from "bun:test";
import type { Hono } from "hono";
import { createPasswordHasher, hashPassword } from "../src/admin/passwords.ts";
import { createFirstUser } from "../src/admin/users.ts";
import { config } from "../src/shared/config.ts";
import type { NewVideo, User } from "../src/shared/db/types.ts";
import { allowVideo } from "../src/shared/db/videos.ts";
import { logger } from "../src/shared/logger.ts";
import { thumbnailDir } from "../src/shared/thumbnails.ts";
import * as resolveModule from "../src/shared/ytdlp/resolve.ts";
import type { Resolved, VideoId } from "../src/shared/ytdlp/types.ts";
import * as syncModule from "../src/sync/sync.ts";
import { createApp } from "../src/web/app.tsx";
import { fetchStub } from "./helpers.ts";

export const adminUsername = "parent";
export const adminPassword = "correct horse battery";

export type Environment = {
    app: Hono;
    mediaDir: string;
    cacheDir: string;
    thumbDir: string;
    /** Messages the app logged. */
    logs: string[];
    /** How many times each worker was woken. */
    triggers: { sync: number };
    /** The images the fake thumbnail server was asked for, and whether it should fail. */
    imageServer: { requests: string[]; failing: boolean };
    /** The URLs the resolver was asked about. */
    resolved: string[];
    admin: User | null;
};

export type EnvironmentOptions = {
    /** Create the admin account `parent` / `correct horse battery` (the default). Pass false to test first-run setup. */
    withAdmin?: boolean;
    /** Answers admin "add" requests; by default every URL fails to resolve. */
    resolve?: (url: string) => Promise<Resolved>;
    sessionLifetimeMs?: number;
};

/** A complete app on the test database and folders, with fakes for everything outside the process. */
export async function buildEnvironment(options: EnvironmentOptions = {}): Promise<Environment> {
    const hasher = createPasswordHasher(4); // the cheapest bcrypt keeps tests fast
    const admin =
        options.withAdmin === false ? null : createFirstUser(adminUsername, await hashPassword(hasher, adminPassword));

    const logs: string[] = [];
    spyOn(logger, "info").mockImplementation((message) => void logs.push(message));
    spyOn(logger, "error").mockImplementation((message) => void logs.push(message));
    const triggers = { sync: 0 };
    const imageServer: { requests: string[]; failing: boolean } = { requests: [], failing: false };
    const resolved: string[] = [];
    spyOn(resolveModule, "resolveUrl").mockImplementation(async (_binary, url) => {
        resolved.push(url);
        return (options.resolve ?? (() => Promise.reject(new Error("no resolver in this test"))))(url);
    });
    spyOn(syncModule, "syncChannels").mockImplementation(async () => {
        triggers.sync += 1;
    });
    spyOn(globalThis, "fetch").mockImplementation(
        fetchStub(async (input) => {
            imageServer.requests.push(String(input));
            return imageServer.failing
                ? new Response("nope", { status: 500 })
                : new Response("JPEG", { headers: { "content-type": "image/jpeg" } });
        }),
    );

    const app = createApp({ hasher, sessionLifetimeMs: options.sessionLifetimeMs });
    return {
        app,
        mediaDir: config.mediaDir,
        cacheDir: config.cacheDir,
        thumbDir: thumbnailDir,
        logs,
        triggers,
        imageServer,
        resolved,
        admin,
    };
}

export type RequestOptions = {
    method?: string;
    /** Sent as a url-encoded form body. */
    form?: Record<string, string> | URLSearchParams | undefined;
    headers?: Record<string, string>;
    /** A cookie header value, such as the one returned by `logIn`. */
    cookie?: string | undefined;
};

export function send(environment: Environment, path: string, options: RequestOptions = {}): Promise<Response> {
    const headers = new Headers(options.headers);
    if (options.cookie !== undefined) {
        headers.set("cookie", options.cookie);
    }
    if (options.form !== undefined) {
        headers.set("content-type", "application/x-www-form-urlencoded");
    }
    return Promise.resolve(
        environment.app.request(path, {
            method: options.method ?? (options.form === undefined ? "GET" : "POST"),
            headers,
            body: options.form === undefined ? undefined : new URLSearchParams(options.form).toString(),
        }),
    );
}

/** The `name=value` part of the session cookie a response set, for sending back as a cookie header. */
export function sessionCookie(response: Response): string | undefined {
    const header = response.headers.getSetCookie().find((cookie) => cookie.startsWith("tubestop_admin="));
    return header?.split(";")[0];
}

/** Logs in as the admin and returns the cookie header value. */
export async function logIn(environment: Environment): Promise<string> {
    const response = await send(environment, "/admin/login", {
        form: { username: adminUsername, password: adminPassword },
    });
    const cookie = sessionCookie(response);
    if (response.status !== 303 || cookie === undefined) {
        throw new Error(`login failed with status ${response.status}`);
    }
    return cookie;
}

/** Adds a video the child may watch. */
export function allow(video: Partial<NewVideo> & { youtubeId: VideoId }): void {
    allowVideo({
        channelYoutubeId: "",
        channelName: "",
        title: "A video",
        duration: 0,
        publishedAt: 0,
        ...video,
    });
}
