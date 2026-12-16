import type { Channel, Video, VideoId } from "./types.ts";

export type Info = {
    _type?: string | undefined;
    id?: string | undefined;
    title?: string | undefined;
    channel?: string | undefined;
    uploader?: string | undefined;
    channel_id?: string | undefined;
    duration?: number | undefined;
    timestamp?: number | undefined;
    upload_date?: string | undefined;
    entries?: Info[] | undefined;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const textOf = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

const numberOf = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) ? value : undefined;

function toInfo(record: Record<string, unknown>): Info {
    const { _type: kind, id, title, channel, uploader, channel_id, duration, timestamp, upload_date, entries } = record;
    return {
        _type: textOf(kind),
        id: textOf(id),
        title: textOf(title),
        channel: textOf(channel),
        uploader: textOf(uploader),
        channel_id: textOf(channel_id),
        duration: numberOf(duration),
        timestamp: numberOf(timestamp),
        upload_date: textOf(upload_date),
        entries: Array.isArray(entries) ? entries.filter(isRecord).map(toInfo) : undefined,
    };
}

export function parseInfo(output: string): Info {
    const parsed: unknown = JSON.parse(output);
    if (!isRecord(parsed)) {
        throw new Error("yt-dlp did not print a JSON object");
    }
    return toInfo(parsed);
}

const videoIdPattern = /^[A-Za-z0-9_-]{11}$/u;
const compactDate = /^(\d{4})(\d{2})(\d{2})$/u;
const videosSuffix = / - Videos$/u;

export function parseVideoId(value: string | undefined): VideoId | undefined {
    return value !== undefined && isVideoId(value) ? value : undefined;
}

function isVideoId(value: string): value is VideoId {
    return videoIdPattern.test(value);
}

function firstNonEmpty(...values: (string | undefined)[]): string {
    return values.find((value) => value !== undefined && value !== "") ?? "";
}

function publishedAt(info: Info): number {
    const uploadDate = info.upload_date?.replace(compactDate, "$1-$2-$3") ?? "";
    const timestamp = info.timestamp ?? 0;
    const seconds = timestamp === 0 ? Date.parse(uploadDate) / 1000 : timestamp;
    return Number.isNaN(seconds) ? 0 : Math.trunc(seconds);
}

export function toVideo(info: Info): Video | undefined {
    const id = parseVideoId(info.id);
    if (id === undefined) {
        return undefined;
    }
    return {
        id,
        title: info.title ?? "",
        channel: {
            id: info.channel_id ?? "",
            name: firstNonEmpty(info.channel, info.uploader),
        },
        duration: Math.trunc(info.duration ?? 0),
        publishedAt: publishedAt(info),
    };
}

export function toChannel(info: Info): Channel {
    const id = firstNonEmpty(info.channel_id, info.entries?.[0]?.channel_id);

    if (id === "") {
        throw new Error("could not determine channel from URL");
    }

    const name = firstNonEmpty(info.channel, info.uploader, (info.title ?? "").replace(videosSuffix, ""));
    return { id, name };
}
