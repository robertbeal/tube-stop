import type { Page, Video, VideoPage } from "../shared/db/types.ts";

export const kidPageSize = 24;
export const adminPageSize = 100;
const maxPageNumber = 1_000_000;

export type Pagination = {
    number: number;
    from: number;
    to: number;
    total: number;
    previousUrl: string;
    nextUrl: string;
};

const wholeNumber = /^\d+$/u;

export function requestedPage(raw: string | undefined): number {
    const number = wholeNumber.test(raw ?? "") ? Number(raw) : 0;
    return number < 1 ? 1 : Math.min(number, maxPageNumber);
}

export function paginate(requested: number, size: number, total: number, link: (page: number) => string): Pagination {
    const lastPage = Math.max(1, Math.ceil(total / size));
    const number = Math.min(Math.max(requested, 1), lastPage);
    return {
        number,
        from: total > 0 ? (number - 1) * size + 1 : 0,
        to: total > 0 ? Math.min(number * size, total) : 0,
        total,
        previousUrl: number > 1 ? link(number - 1) : "",
        nextUrl: number < lastPage ? link(number + 1) : "",
    };
}

export function listLink(path: string, channel: string): (page: number) => string {
    return (page) => {
        const parameters: [string, string][] = [];
        if (channel !== "") {
            parameters.push(["channel", channel]);
        }
        if (page > 1) {
            parameters.push(["page", String(page)]);
        }
        const query = new URLSearchParams(parameters).toString();
        return query === "" ? path : `${path}?${query}`;
    };
}

export function loadPage(
    fetchPage: (page: Page) => VideoPage,
    requested: number,
    size: number,
    link: (page: number) => string,
): { videos: Video[]; pages: Pagination } {
    const first = fetchPage({ limit: size, offset: (requested - 1) * size });
    const pages = paginate(requested, size, first.total, link);
    const videos =
        pages.number === requested
            ? first.videos
            : fetchPage({ limit: size, offset: (pages.number - 1) * size }).videos;
    return { videos, pages };
}
