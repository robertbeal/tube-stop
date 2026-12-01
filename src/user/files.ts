import { stat } from "node:fs/promises";

type ByteRange = { start: number; end: number } | "unsatisfiable" | undefined;

const rangeHeader = /^bytes=(\d*)-(\d*)$/u;

export function parseRange(header: string | null, size: number): ByteRange {
    const match = rangeHeader.exec(header ?? "");
    if (match === null || (match[1] === "" && match[2] === "")) {
        return undefined;
    }
    const [first, last] = [match[1] ?? "", match[2] ?? ""];
    const range =
        first === ""
            ? { start: Math.max(0, size - Number(last)), end: size - 1 }
            : { start: Number(first), end: last === "" ? size - 1 : Math.min(Number(last), size - 1) };
    return range.start >= size || range.start > range.end ? "unsatisfiable" : range;
}

export async function serveFile(
    request: Request,
    path: string,
    extraHeaders: Record<string, string> = {},
): Promise<Response> {
    const info = await stat(path).catch(() => undefined);
    if (info === undefined || !info.isFile()) {
        return new Response("not found", { status: 404 });
    }
    const file = Bun.file(path);
    const lastModified = new Date(Math.floor(info.mtimeMs / 1000) * 1000);
    const headers = new Headers(extraHeaders);
    headers.set("Last-Modified", lastModified.toUTCString());
    headers.set("Accept-Ranges", "bytes");
    headers.set("Content-Type", file.type);

    const since = Date.parse(request.headers.get("if-modified-since") ?? "");
    if (!Number.isNaN(since) && lastModified.getTime() <= since) {
        return new Response(null, { status: 304, headers });
    }

    const range = parseRange(request.headers.get("range"), info.size);
    if (range === "unsatisfiable") {
        headers.set("Content-Range", `bytes */${info.size}`);
        return new Response("requested range not satisfiable", { status: 416, headers });
    }
    if (range === undefined) {
        headers.set("Content-Length", String(info.size));
        return new Response(file, { status: 200, headers });
    }
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${info.size}`);
    headers.set("Content-Length", String(range.end - range.start + 1));
    return new Response(file.slice(range.start, range.end + 1), { status: 206, headers });
}
