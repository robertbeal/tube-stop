import { stat } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { config } from "../shared/config.ts";
import {
    claimCache,
    claimDownload,
    clearCache,
    failCache,
    failDownload,
    finishCache,
    finishDownload,
    getCacheEntries,
    resetDownloading,
} from "../shared/db/queue.ts";
import type { Video } from "../shared/db/types.ts";
import { errorMessage } from "../shared/errors.ts";
import { logger } from "../shared/logger.ts";
import { removeMedia } from "../shared/storage.ts";
import { downloadToCache, downloadToLibrary } from "../shared/ytdlp/download.ts";

const cacheHeight = 720;
const pollIntervalMs = 1000;
const janitorIntervalMs = 60 * 60 * 1000;

export async function runDownloads(signal: AbortSignal): Promise<void> {
    resetDownloading();
    await Promise.all([
        loop(signal, () => processPin(signal)),
        loop(signal, () => processCache(signal)),
        janitorLoop(signal),
    ]);
}

async function loop(signal: AbortSignal, processNext: () => Promise<boolean>): Promise<void> {
    while (!signal.aborted) {
        let more = true;
        while (more) {
            more = await processNext().catch((error) => logFailure(error));
        }
        await delay(pollIntervalMs, undefined, { signal }).catch(() => undefined);
    }
}

function logFailure(error: unknown): false {
    logger.error(`download: ${errorMessage(error)}`);
    return false;
}

async function janitorLoop(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
        await janitor();
        await delay(janitorIntervalMs, undefined, { signal }).catch(() => undefined);
    }
}

export async function processPin(signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) {
        return false;
    }
    const id = claimDownload();
    if (id === null) {
        return false;
    }
    logger.info(`download: pinning ${id}`);
    try {
        const path = await downloadToLibrary(config.ytdlpBin, id, config.mediaDir, config.keepMaxHeight, signal);
        const kept = finishDownload(id, path);
        if (kept) {
            logger.info(`download: pinned ${id} -> ${path}`);
        } else {
            await discard(config.mediaDir, path);
        }
    } catch (error) {
        logger.error(`download: ${id} failed: ${errorMessage(error)}`);
        if (signal.aborted) {
            return false;
        }
        failDownload(id, errorMessage(error));
    }
    return true;
}

export async function processCache(signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) {
        return false;
    }
    const id = claimCache();
    if (id === null) {
        return false;
    }
    logger.info(`cache: fetching ${id}`);
    try {
        const path = await downloadToCache(config.ytdlpBin, id, config.cacheDir, cacheHeight, signal);
        const stored = finishCache(id, path);
        if (!stored) {
            await discard(config.cacheDir, path);
        }
    } catch (error) {
        logger.error(`cache: ${id} failed: ${errorMessage(error)}`);
        if (signal.aborted) {
            return false;
        }
        failCache(id, errorMessage(error));
    }
    return true;
}

async function discard(root: string, path: string): Promise<void> {
    const failures = await removeMedia(root, path);
    for (const failure of failures) {
        logger.error(`download: delete ${path}: ${failure.message}`);
    }
}

export async function janitor(): Promise<void> {
    const inspected = await Promise.all(
        getCacheEntries().map(async (video) => ({ video, size: await fileSize(video.cachePath) })),
    );
    const vanished = inspected.filter(({ size }) => size === undefined);
    const present = inspected.flatMap(({ video, size }) => (size === undefined ? [] : [{ video, size }]));
    const expired = present.filter(({ video }) => isRedundant(video) || isStale(video));
    const survivors = present.filter((entry) => !expired.includes(entry));

    for (const { video } of vanished) {
        clearCache(video.youtubeId);
    }
    const toEvict = [...expired, ...overBudget(survivors, config.cacheMaxBytes)];
    await Promise.all(toEvict.map(({ video }) => evict(video)));
}

const isRedundant = (video: Video): boolean => video.pinned && video.downloadStatus === "ready";

const isStale = (video: Video): boolean => Date.now() - video.lastPlayedAt * 1000 > config.cacheTtlMs;

async function evict(video: Video): Promise<void> {
    logger.info(`janitor: evicting ${video.youtubeId}`);
    await discard(config.cacheDir, video.cachePath);
    clearCache(video.youtubeId);
}

function fileSize(path: string): Promise<number | undefined> {
    return stat(path).then(
        (info) => info.size,
        () => undefined,
    );
}

type SizedEntry = {
    video: Video;
    size: number;
};

function overBudget(entries: SizedEntry[], maxBytes: number): SizedEntry[] {
    const total = entries.reduce((sum, { size }) => sum + size, 0);
    return entries.reduce<{ remaining: number; evict: SizedEntry[] }>(
        (state, entry) =>
            state.remaining > maxBytes
                ? { remaining: state.remaining - entry.size, evict: [...state.evict, entry] }
                : state,
        { remaining: total, evict: [] },
    ).evict;
}
