export type VideoId = string & { readonly brand: "VideoId" };

export type Channel = {
    id: string;
    name: string;
};

export type Video = {
    id: VideoId;
    title: string;
    channel: Channel;
    duration: number;
    publishedAt: number;
};

export type Resolved = Video | Channel;

export const isVideo = (resolved: Resolved): resolved is Video => "channel" in resolved;
