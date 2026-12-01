import { setSystemTime } from "bun:test";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseChannelId } from "../src/shared/db/channels.ts";
import { parseTopicId } from "../src/shared/db/topics.ts";
import type { ChannelId, TopicId } from "../src/shared/db/types.ts";
import { parseVideoId } from "../src/shared/ytdlp/info.ts";
import type { VideoId } from "../src/shared/ytdlp/types.ts";

/** The fake time every test starts at. Tests move it with `advanceTime` or `setSystemTime`. */
export const testStart = new Date("2026-01-01T12:00:00Z");
export const testStartSeconds = testStart.getTime() / 1000;

/** Moves the fake clock forward. */
export function advanceTime(milliseconds: number): void {
    setSystemTime(new Date(Date.now() + milliseconds));
}

const directories: string[] = [];

/** Removes every directory made by `temporaryDirectory`. The test setup runs this once, after all tests. */
export async function removeTemporaryDirectories(): Promise<void> {
    await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })));
}

/** A fresh temporary directory, removed after the test run. */
export async function temporaryDirectory(): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), "tubestop-"));
    directories.push(directory);
    return directory;
}

export type Stub = {
    /** Path of the fake yt-dlp executable. */
    binary: string;
    /** Reads the arguments of the most recent call, one per element. */
    arguments: () => Promise<string[]>;
};

/**
 * Writes a fake yt-dlp: a shell script that records its arguments (one per line) and then
 * runs `body`, which can print JSON or a file path, or exit non-zero.
 */
export async function stubYtDlp(body: string): Promise<Stub> {
    const directory = await temporaryDirectory();
    const binary = join(directory, "yt-dlp");
    const argumentsFile = join(directory, "arguments.txt");
    await Bun.write(binary, `#!/bin/sh\nprintf '%s\\n' "$@" > '${argumentsFile}'\n${body}\n`);
    await chmod(binary, 0o755);
    return {
        binary,
        arguments: async () => (await Bun.file(argumentsFile).text()).trimEnd().split("\n"),
    };
}

/** A video id for a test: a literal that must be a valid YouTube video id. */
export function testVideoId(value: string): VideoId {
    const id = parseVideoId(value);
    if (id === undefined) {
        throw new Error(`"${value}" is not a valid video id`);
    }
    return id;
}

/** A channel row number for a test, such as one that does not exist. */
export function testChannelId(value: number): ChannelId {
    const id = parseChannelId(String(value));
    if (id === undefined) {
        throw new Error(`${value} is not a valid channel id`);
    }
    return id;
}

/** A topic row number for a test, such as one that does not exist. */
export function testTopicId(value: number): TopicId {
    const id = parseTopicId(String(value));
    if (id === undefined) {
        throw new Error(`${value} is not a valid topic id`);
    }
    return id;
}

/** The value, or a failed test when it is missing. */
export function defined<Value>(value: Value | undefined): Value {
    if (value === undefined) {
        throw new Error("expected a value, but it was missing");
    }
    return value;
}

/** A stand-in for the global `fetch`, which also carries the `preconnect` that Bun adds to it. */
export function fetchStub(
    handler: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
): typeof fetch {
    return Object.assign(handler, { preconnect: fetch.preconnect });
}

/** A random 11-character video id, as YouTube uses. */
export function randomVideoId(): VideoId {
    return testVideoId(
        Buffer.from(crypto.getRandomValues(new Uint8Array(9)))
            .toString("base64url")
            .slice(0, 11),
    );
}

/** Orders strings alphabetically, for comparing lists whose order does not matter. */
export const alphabetically = (first: string, second: string): number => first.localeCompare(second);
