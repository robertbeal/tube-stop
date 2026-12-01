import type { VideoId } from "../ytdlp/types.ts";

type Status = "none" | "queued" | "downloading" | "ready" | "failed";

type Rule = "allow" | "block" | "inherit";

export type ChannelId = number & { readonly brand: "ChannelId" };

export type TopicId = number & { readonly brand: "TopicId" };

export type Topic = {
    id: TopicId;
    slug: string;
    name: string;
    emoji: string;
    color: string;
};

export type Shelf = {
    topic: Topic;
    videos: Video[];
    total: number;
};

export type Channel = {
    id: ChannelId;
    youtubeId: string;
    name: string;
    lastSyncedAt: number;
    videoCount: number;
};

export type Video = {
    youtubeId: VideoId;
    channelYoutubeId: string;
    channelName: string;
    title: string;
    duration: number;
    rule: Rule;
    pinned: boolean;
    filePath: string;
    downloadStatus: Status;
    downloadError: string;
    cacheStatus: Status;
    cachePath: string;
    cacheError: string;
    lastPlayedAt: number;
    playCount: number;
    watchedAt: number;
    publishedAt: number;
    channelAllowed: boolean;
    watchable: boolean;
};

export type NewVideo = {
    youtubeId: VideoId;
    channelYoutubeId: string;
    channelName: string;
    title: string;
    duration: number;
    publishedAt: number;
};

export type User = {
    id: number;
    username: string;
    passwordHash: string;
};

export type Page = {
    limit: number;
    offset: number;
};

export type VideoPage = {
    videos: Video[];
    total: number;
};

export type Removal = {
    filePath: string;
    cachePath: string;
    blocked: boolean;
};

export class NotFoundError extends Error {
    constructor() {
        super("not found");
    }
}

export class AlreadySetUpError extends Error {
    constructor() {
        super("an admin account already exists");
    }
}
