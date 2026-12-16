type Pin = {
    id: string;
    title: string;
    channel: string;
    duration: number;
    topics: string[];
    watchedAt: number;
    pinnedAt: number;
    channelId?: string;
    publishedAt?: number;
};

type Known = Pick<Pin, "id" | "title" | "channel" | "duration">;

type Progress =
    | { state: "waiting" }
    | { state: "preparing" }
    | { state: "downloading"; done: number; total: number }
    | { state: "saved" }
    | { state: "failed" };

type Incoming = { maxBytes?: number } & (
    | { type: "sync"; reachable: boolean; downloads: boolean }
    | { type: "pin"; id: string; title: string; channel: string; duration: number }
    | { type: "remember"; videos: Known[] }
    | { type: "unpin"; id: string }
);

type Status = { ready?: boolean; failed?: boolean };

const SHELL = `tubestop-shell-${BUILD}`;
const PAGES = "tubestop-pages";
const THUMBS = "tubestop-thumbs";
const VIDEOS = "tubestop-videos";

const pageTimeoutMs = 3000;
const unkeptTimeoutMs = 8000;
const videoTimeoutMs = 8000;
const reportTimeoutMs = 5000;
const spareSpace = 0.9;
const pollMs = 2000;
const readyWaitMs = 4 * 60 * 1000;
const maxThumbnails = 100;

const pagePath = /^\/(?:(?:topic|watch)\/[^/]+|other|watched)?$/u;
const reportPath = /^\/api\/videos\/[\w-]{11}\/(?:played|watched)$/u;
const watchPath = /^\/watch\/([\w-]+)$/u;
const rangeHeader = /^bytes=(\d*)-(\d*)$/u;

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches
            .open(SHELL)
            .then((cache) => cache.addAll(ASSETS))
            .then(() => self.skipWaiting()),
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        (async () => {
            for (const name of await caches.keys()) {
                if (name.startsWith("tubestop-shell-") && name !== SHELL) {
                    await caches.delete(name);
                }
            }
            await self.clients.claim();
        })(),
    );
});

const timeout = (ms: number) =>
    new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), ms);
    });

self.addEventListener("fetch", (event) => {
    const { request } = event;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) {
        return;
    }
    if (request.method === "POST" && reportPath.test(url.pathname)) {
        event.respondWith(report(request));
        return;
    }
    if (request.method !== "GET") {
        return;
    }
    if (url.pathname.startsWith("/video/")) {
        event.respondWith(video(request, url));
    } else if (url.pathname.startsWith("/thumb/")) {
        event.respondWith(thumbnail(request));
    } else if (ASSETS.includes(url.pathname)) {
        event.respondWith(caches.match(request, { cacheName: SHELL }).then((kept) => kept ?? fetch(request)));
    } else if (request.mode === "navigate" && pagePath.test(url.pathname)) {
        event.respondWith(page(event));
    }
});

async function page(event: FetchEvent) {
    const { request } = event;
    const cache = await caches.open(PAGES);
    const kept = await cache.match(request.url);
    try {
        const response = await Promise.race([
            fetch(request),
            timeout(kept === undefined ? unkeptTimeoutMs : pageTimeoutMs),
        ]);
        if (response === null || (response.status >= 500 && kept !== undefined)) {
            return kept ?? (await unkeptPage(new URL(request.url)));
        }
        if (response.ok) {
            event.waitUntil(cache.put(request.url, response.clone()));
        }
        return response;
    } catch {
        return kept ?? (await unkeptPage(new URL(request.url)));
    }
}

const htmlEscapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

const escapeHtml = (text: string) => text.replace(/[&<>"']/gu, (c) => htmlEscapes[c] ?? c);

function shellPage(title: string, body: string) {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark"><title>${escapeHtml(title)}</title>
<script src="/static/theme.js"></script><link rel="stylesheet" href="/static/bootstrap.min.css">
<link rel="stylesheet" href="/static/style.css"><link rel="stylesheet" href="/player.css"></head><body>
<div class="connection-bar text-bg-primary is-visible" role="status"><div class="connection-bar-inner">
<div class="connection-bar-text">📡 No connection. Only pinned videos will play.</div></div></div>
<nav class="navbar bg-body-tertiary border-bottom mb-3"><div class="container-xxl">
<a class="btn btn-primary btn-lg back-button" href="/">← Home</a></div></nav>
<main class="container-xxl pb-4">${body}</main>
<script>
const check = () => fetch("/api/offline", { cache: "no-store" }).then((r) => r.ok && location.reload(), () => {});
addEventListener("online", check);
setInterval(check, 5000);
</script></body></html>`;
    return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function unkeptPage(url: URL) {
    const watch = watchPath.exec(url.pathname);
    if (watch === null) {
        return shellPage(
            "Tube Stop",
            `<div class="alert alert-secondary" role="alert">This page isn't saved on this device.</div>`,
        );
    }
    const id = watch[1] ?? "";
    const known: Partial<Known> =
        (await getPin(id).catch(() => undefined)) ?? (await getKnown(id).catch(() => undefined)) ?? {};
    return shellPage(
        `${known.title ?? "Video"} · Tube Stop`,
        `<div class="player-frame"><div class="ratio ratio-16x9 rounded overflow-hidden bg-black">
<img src="/thumb/${escapeHtml(id)}" alt="" style="object-fit:cover;opacity:.35">
<div class="d-flex align-items-center justify-content-center text-center text-white p-3 fs-5" role="alert">
<div>📌 This video isn't pinned.<br>Pin it at home to watch it anywhere.</div></div></div>
<div class="watch-details mt-3"><h1 class="h4">${escapeHtml(known.title ?? "")}</h1>
<p class="text-body-secondary">${escapeHtml(known.channel ?? "")}</p></div></div>`,
    );
}

async function thumbnail(request: Request) {
    const cache = await caches.open(THUMBS);
    const kept = await cache.match(request.url);
    if (kept !== undefined) {
        return kept;
    }
    const response = await fetch(request);
    if (response.ok) {
        await cache.put(request.url, response.clone());
    }
    return response;
}

async function video(request: Request, url: URL) {
    const kept = await (await caches.open(VIDEOS)).match(url.pathname);
    return kept === undefined ? fetchWithin(request, videoTimeoutMs) : part(request, kept);
}

async function fetchWithin(request: Request, ms: number) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
        return await fetch(request, { signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

async function part(request: Request, kept: Response) {
    const blob = await kept.blob();
    const { size } = blob;
    const keptType = kept.headers.get("Content-Type");
    const headers = {
        "Content-Type": keptType === null || keptType === "" ? "video/mp4" : keptType,
        "Accept-Ranges": "bytes",
    };
    const range = rangeHeader.exec(request.headers.get("Range") ?? "");
    const [, from = "", to = ""] = range ?? [];
    if (range === null || (from === "" && to === "")) {
        return new Response(blob, { status: 200, headers: { ...headers, "Content-Length": String(size) } });
    }
    const start = from === "" ? Math.max(0, size - Number(to)) : Number(from);
    const end = from === "" || to === "" ? size - 1 : Math.min(Number(to), size - 1);
    if (start >= size || start > end) {
        return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    return new Response(blob.slice(start, end + 1), {
        status: 206,
        headers: {
            ...headers,
            "Content-Range": `bytes ${start}-${end}/${size}`,
            "Content-Length": String(end - start + 1),
        },
    });
}

const openDb = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
        const opening = indexedDB.open("tubestop", 3);
        opening.onupgradeneeded = () => {
            const db = opening.result;
            if (!db.objectStoreNames.contains("reports")) {
                db.createObjectStore("reports", { autoIncrement: true });
            }
            if (!db.objectStoreNames.contains("pins")) {
                db.createObjectStore("pins", { keyPath: "id" });
            }
            if (!db.objectStoreNames.contains("videos")) {
                db.createObjectStore("videos", { keyPath: "id" });
            }
        };
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error);
    });

async function transact<Requests, Result>(
    storeName: string,
    mode: IDBTransactionMode,
    operation: (objects: IDBObjectStore) => Requests,
    collect: (requests: Requests) => Result,
) {
    const db = await openDb();
    return new Promise<Result>((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        const requests = operation(transaction.objectStore(storeName));
        transaction.oncomplete = () => {
            db.close();
            resolve(collect(requests));
        };
        transaction.onerror = () => {
            db.close();
            reject(transaction.error);
        };
    });
}

const store = <Result>(
    storeName: string,
    mode: IDBTransactionMode,
    operation: (objects: IDBObjectStore) => IDBRequest<Result>,
) => transact(storeName, mode, operation, (request) => request.result);

const storeAll = <Result>(
    storeName: string,
    mode: IDBTransactionMode,
    operation: (objects: IDBObjectStore) => IDBRequest<Result>[],
) => transact(storeName, mode, operation, (requests) => requests.map((request) => request.result));

async function report(request: Request) {
    const { pathname } = new URL(request.url);
    const response = await fetchWithin(request, reportTimeoutMs).catch(() => undefined);
    if (response !== undefined) {
        if (response.ok) {
            markWatchedHere(pathname).catch(() => undefined);
        }
        return response;
    }
    await store("reports", "readwrite", (reports) => reports.add(pathname));
    await markWatchedHere(pathname);
    return new Response(null, { status: 202 });
}

async function markWatchedHere(pathname: string) {
    const [, , , id = "", kind] = pathname.split("/");
    const pin = kind === "watched" ? await getPin(id) : undefined;
    if (pin !== undefined && !(pin.watchedAt > 0)) {
        await putPin({ ...pin, watchedAt: Math.floor(Date.now() / 1000) });
        broadcast().catch(() => undefined);
    }
}

let sending: Promise<void> | null = null;

function sendKeptReports() {
    sending ??= (async () => {
        const { keys, paths } = await transact(
            "reports",
            "readonly",
            (reports) => ({ keys: reports.getAllKeys(), paths: reports.getAll() }),
            (requests) => ({ keys: requests.keys.result, paths: requests.paths.result }),
        );
        for (const [index, key] of keys.entries()) {
            const path: string | undefined = paths[index];
            if (path !== undefined) {
                try {
                    const response = await fetch(path, { method: "POST" });
                    if (response.status >= 500) {
                        return;
                    }
                } catch {
                    return;
                }
                await store("reports", "readwrite", (reports) => reports.delete(key));
            }
        }
    })().finally(() => {
        sending = null;
    });
    return sending;
}

const idOf = (request: Request) => new URL(request.url).pathname.split("/").pop() ?? "";
const allPins = (): Promise<Pin[]> => store("pins", "readonly", (pins) => pins.getAll());
const getPin = (id: string): Promise<Pin | undefined> => store("pins", "readonly", (pins) => pins.get(id));
const putPin = (pin: Pin) => store("pins", "readwrite", (pins) => pins.put(pin));
const deletePin = (id: string) => store("pins", "readwrite", (pins) => pins.delete(id));
const getKnown = (id: string): Promise<Known | undefined> => store("videos", "readonly", (videos) => videos.get(id));
const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
    });

class Gone extends Error {}
class Unfinished extends Error {}

let limit = 10 * 2 ** 30;
let held: Map<string, number> | null = null;
let running: Promise<void> | null = null;
const progress = new Map<string, Progress>();
const controllers = new Map<string, AbortController>();
const full = new Set<string>();

async function heldVideos() {
    if (held === null) {
        held = new Map();
        const cache = await caches.open(VIDEOS);
        for (const request of await cache.keys()) {
            const length = (await cache.match(request))?.headers.get("Content-Length");
            held.set(idOf(request), Number(length ?? 0) || 1);
        }
    }
    return held;
}

async function tell(message: unknown) {
    for (const client of await self.clients.matchAll({ type: "window" })) {
        client.postMessage(message);
    }
}

async function broadcast() {
    const kept = await heldVideos();
    const stored = (await allPins()).sort((a, b) => b.pinnedAt - a.pinnedAt);
    const pins = stored.map((pin) => {
        const state: Progress = kept.has(pin.id) ? { state: "saved" } : (progress.get(pin.id) ?? { state: "waiting" });
        return Object.assign(pin, state);
    });
    await tell({ type: "state", pins, full: [...full] });
}

function setProgress(id: string, value: Progress) {
    progress.set(id, value);
    broadcast().catch(() => undefined);
}

async function removePin(id: string) {
    controllers.get(id)?.abort();
    await deletePin(id);
    await (await caches.open(VIDEOS)).delete(`/video/${id}`);
    (await heldVideos()).delete(id);
    progress.delete(id);
}

async function roomLeft() {
    const used = [...(await heldVideos()).values()].reduce((sum, size) => sum + size, 0);
    let budget = limit;
    const estimate: StorageEstimate = (await navigator.storage?.estimate?.()) ?? {};
    if (estimate.quota !== undefined && estimate.quota > 0) {
        budget = Math.min(budget, Math.floor((estimate.quota - (estimate.usage ?? 0) + used) * spareSpace));
    }
    return budget - used;
}

async function untilReady(id: string, signal: AbortSignal) {
    const status = async (): Promise<Status> => {
        const response = await fetch(`/status/${id}`, { signal });
        if (response.status === 404) {
            throw new Gone();
        }
        return response.json();
    };
    if ((await status()).ready === true) {
        return;
    }
    await fetch(`/api/videos/${id}/prepare`, { method: "POST", signal });
    for (let waited = 0; waited < readyWaitMs; waited += pollMs) {
        await sleep(pollMs);
        const now = await status();
        if (now.ready === true) {
            return;
        }
        if (now.failed === true) {
            throw new Error("the server could not get the video");
        }
    }
    throw new Unfinished();
}

async function download(id: string) {
    const controller = new AbortController();
    controllers.set(id, controller);
    try {
        setProgress(id, { state: "preparing" });
        await untilReady(id, controller.signal);
        const [videos, pages, thumbs] = await Promise.all([
            caches.open(VIDEOS),
            caches.open(PAGES),
            caches.open(THUMBS),
        ]);
        await Promise.allSettled([pages.add(`/watch/${id}`), thumbs.add(`/thumb/${id}`)]);
        const response = await fetch(`/video/${id}`, { cache: "no-store", signal: controller.signal });
        if (response.status === 404) {
            throw new Gone();
        }
        if (!response.ok || response.body === null) {
            throw new Error(`the server answered ${response.status}`);
        }
        const total = Number(response.headers.get("Content-Length")) || 0;
        if (total > (await roomLeft())) {
            await response.body.cancel();
            await deletePin(id);
            full.add(id);
            return;
        }
        let done = 0;
        let lastTold = 0;
        setProgress(id, { state: "downloading", done, total });
        const counted = response.body.pipeThrough(
            new TransformStream<Uint8Array, Uint8Array>({
                transform(chunk, output) {
                    done += chunk.byteLength;
                    if (Date.now() - lastTold > 500) {
                        lastTold = Date.now();
                        setProgress(id, { state: "downloading", done, total });
                    }
                    output.enqueue(chunk);
                },
            }),
        );
        await videos.put(`/video/${id}`, new Response(counted, { status: 200, headers: response.headers }));
        (await heldVideos()).set(id, total || done || 1);
        if ((await getPin(id)) === undefined) {
            await removePin(id);
        }
    } finally {
        controllers.delete(id);
        progress.delete(id);
    }
}

async function nextToDownload(tried: Set<string>) {
    const kept = await heldVideos();
    return (await allPins()).find((pin) => !(kept.has(pin.id) || tried.has(pin.id)));
}

const errorName = (error: unknown) => (error instanceof Error ? error.name : "");

async function downloadPinned(id: string) {
    try {
        await download(id);
    } catch (error) {
        if (error instanceof Unfinished) {
            return true;
        }
        if (error instanceof Gone) {
            await removePin(id);
        } else if (errorName(error) === "QuotaExceededError") {
            await removePin(id);
            full.add(id);
        } else if (error instanceof TypeError) {
            return false;
        } else if (errorName(error) !== "AbortError") {
            progress.set(id, { state: "failed" });
        }
    }
    return true;
}

function work() {
    running ??= (async () => {
        const tried = new Set<string>();
        try {
            for (let next = await nextToDownload(tried); next !== undefined; next = await nextToDownload(tried)) {
                tried.add(next.id);
                if (!(await downloadPinned(next.id))) {
                    return;
                }
                await broadcast();
            }
        } finally {
            running = null;
            await broadcast().catch(() => undefined);
        }
    })();
    return running;
}

async function refreshPins(pins: { id: string }[]) {
    if (pins.length === 0) {
        return;
    }
    const response = await fetch(`/api/offline?ids=${pins.map((pin) => pin.id).join(",")}`, { cache: "no-store" });
    if (!response.ok) {
        return;
    }
    const body: { videos: (Partial<Pin> & { id: string })[] } = await response.json();
    const fresh = new Map<string, Partial<Pin> & { id: string }>();
    for (const entry of body.videos) {
        fresh.set(entry.id, entry);
    }
    for (const pin of pins) {
        const update = fresh.get(pin.id);
        const current = update === undefined ? undefined : await getPin(pin.id);
        if (update === undefined) {
            await removePin(pin.id);
        } else if (current !== undefined) {
            await putPin({ ...current, ...update });
        }
    }
}

async function tidy(reachable: boolean) {
    held = null;
    if (reachable) {
        await refreshPins(await allPins()).catch(() => undefined);
    }
    const wanted = new Set((await allPins()).map((pin) => pin.id));
    for (const id of Array.from((await heldVideos()).keys())) {
        if (!wanted.has(id)) {
            await removePin(id);
        }
    }
}

async function remember(videos: Known[]) {
    await storeAll("videos", "readwrite", (known) =>
        videos.map(({ id, title, channel, duration }) => known.put({ id, title, channel, duration })),
    );
    const thumbs = await caches.open(THUMBS);
    for (const { id } of videos.slice(0, maxThumbnails)) {
        if ((await thumbs.match(`/thumb/${id}`)) === undefined) {
            try {
                await thumbs.add(`/thumb/${id}`);
            } catch (error) {
                if (error instanceof TypeError) {
                    return;
                }
            }
        }
    }
}

self.addEventListener("message", (event) => {
    const message: Incoming | null | undefined = event.data;
    const maxBytes = message?.maxBytes ?? 0;
    if (maxBytes > 0) {
        limit = maxBytes;
    }
    event.waitUntil(
        (async () => {
            if (message?.type === "sync") {
                if (message.reachable) {
                    await sendKeptReports();
                }
                await tidy(message.reachable);
                await broadcast();
                if (message.reachable && message.downloads) {
                    await work();
                }
            } else if (message?.type === "pin") {
                const { id, title, channel, duration } = message;
                full.delete(id);
                await putPin({ id, title, channel, duration, topics: [], watchedAt: 0, pinnedAt: Date.now() });
                await broadcast();
                await refreshPins([{ id }]).catch(() => undefined);
                await broadcast();
                await work();
            } else if (message?.type === "remember") {
                await remember(message.videos);
            } else if (message?.type === "unpin") {
                await removePin(message.id);
                full.delete(message.id);
                await broadcast();
            }
        })(),
    );
});
