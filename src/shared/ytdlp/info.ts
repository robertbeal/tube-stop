import type { Channel, Video, VideoId } from "./types.ts";

/** What `yt-dlp -J` prints for a video, channel or playlist. Every field may be missing. */
export type Info = {
    _type?: string;
    id?: string;
    title?: string;
    channel?: string;
    uploader?: string;
    channel_id?: string;
    duration?: number;
    timestamp?: number;
    upload_date?: string;
    entries?: Info[];
};

const videoIdPattern = /^[A-Za-z0-9_-]{11}$/u;
const compactDate = /^(\d{4})(\d{2})(\d{2})$/u;
const videosSuffix = / - Videos$/u;

/** The one way to make a `VideoId`: anything that is not a YouTube video id gives undefined. */
export function parseVideoId(value: string | undefined): VideoId | undefined {
    return value !== undefined && isVideoId(value) ? value : undefined;
}

function isVideoId(value: string): value is VideoId {
    return videoIdPattern.test(value);
}

/** The first of the values that is not missing or empty, as yt-dlp leaves some fields blank rather than out. */
function firstNonEmpty(...values: (string | undefined)[]): string {
    return values.find((value) => value !== undefined && value !== "") ?? "";
}

function publishedAt(info: Info): number {
    const uploadDate = info.upload_date?.replace(compactDate, "$1-$2-$3") ?? "";
    const timestamp = info.timestamp ?? 0;
    const seconds = timestamp === 0 ? Date.parse(uploadDate) / 1000 : timestamp;
    return Number.isNaN(seconds) ? 0 : Math.trunc(seconds);
}

/** The video, or undefined when yt-dlp gave no valid YouTube video id. */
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
