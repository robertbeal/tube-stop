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

const timeout = (ms) =>
    new Promise((resolve) => {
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

async function page(event) {
    const { request } = event;
    const cache = await caches.open(PAGES);
    const kept = await cache.match(request.url);
    try {
        const response = await Promise.race([fetch(request), timeout(kept ? pageTimeoutMs : unkeptTimeoutMs)]);
        if (response === null || (response.status >= 500 && kept)) {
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

const escapeHtml = (text) =>
    String(text).replace(
        /[&<>"']/gu,
        (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );

function shellPage(title, body) {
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

async function unkeptPage(url) {
    const watch = watchPath.exec(url.pathname);
    if (watch === null) {
        return shellPage(
            "Tube Stop",
            `<div class="alert alert-secondary" role="alert">This page isn't saved on this device.</div>`,
        );
    }
    const [, id] = watch;
    const known = (await getPin(id).catch(() => undefined)) ?? (await getKnown(id).catch(() => undefined)) ?? {};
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

async function thumbnail(request) {
    const cache = await caches.open(THUMBS);
    const kept = await cache.match(request.url);
    if (kept) {
        return kept;
    }
    const response = await fetch(request);
    if (response.ok) {
        await cache.put(request.url, response.clone());
    }
    return response;
}

async function video(request, url) {
    const kept = await (await caches.open(VIDEOS)).match(url.pathname);
    return kept ? part(request, kept) : fetchWithin(request, videoTimeoutMs);
}

async function fetchWithin(request, ms) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
        return await fetch(request, { signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

async function part(request, kept) {
    const blob = await kept.blob();
    const { size } = blob;
    const headers = { "Content-Type": kept.headers.get("Content-Type") || "video/mp4", "Accept-Ranges": "bytes" };
    const range = rangeHeader.exec(request.headers.get("Range") ?? "");
    if (range === null || (range[1] === "" && range[2] === "")) {
        return new Response(blob, { status: 200, headers: { ...headers, "Content-Length": String(size) } });
    }
    const start = range[1] === "" ? Math.max(0, size - Number(range[2])) : Number(range[1]);
    const end = range[1] === "" || range[2] === "" ? size - 1 : Math.min(Number(range[2]), size - 1);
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
    new Promise((resolve, reject) => {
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

async function store(storeName, mode, operation) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        const result = operation(transaction.objectStore(storeName));
        transaction.oncomplete = () => {
            db.close();
            resolve(Array.isArray(result) ? result.map((request) => request.result) : result.result);
        };
        transaction.onerror = () => {
            db.close();
            reject(transaction.error);
        };
    });
}

async function report(request) {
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

async function markWatchedHere(pathname) {
    const [, , , id, kind] = pathname.split("/");
    const pin = kind === "watched" ? await getPin(id) : undefined;
    if (pin && !pin.watchedAt) {
        await putPin({ ...pin, watchedAt: Math.floor(Date.now() / 1000) });
        broadcast().catch(() => undefined);
    }
}

let sending = null;

function sendKeptReports() {
    sending ??= (async () => {
        const [keys, paths] = await store("reports", "readonly", (reports) => [reports.getAllKeys(), reports.getAll()]);
        for (const [index, key] of keys.entries()) {
            try {
                const response = await fetch(paths[index], { method: "POST" });
                if (response.status >= 500) {
                    return;
                }
            } catch {
                return;
            }
            await store("reports", "readwrite", (reports) => reports.delete(key));
        }
    })().finally(() => {
        sending = null;
    });
    return sending;
}

const idOf = (request) => new URL(request.url).pathname.split("/").pop();
const allPins = () => store("pins", "readonly", (pins) => pins.getAll());
const getPin = (id) => store("pins", "readonly", (pins) => pins.get(id));
const putPin = (pin) => store("pins", "readwrite", (pins) => pins.put(pin));
const deletePin = (id) => store("pins", "readwrite", (pins) => pins.delete(id));
const getKnown = (id) => store("videos", "readonly", (videos) => videos.get(id));
const sleep = (ms) =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

class Gone extends Error {}
class Unfinished extends Error {}

let limit = 10 * 2 ** 30;
let held = null;
let running = null;
const progress = new Map();
const controllers = new Map();
const full = new Set();

async function heldVideos() {
    if (held === null) {
        held = new Map();
        const cache = await caches.open(VIDEOS);
        for (const request of await cache.keys()) {
            held.set(idOf(request), Number((await cache.match(request)).headers.get("Content-Length")) || 1);
        }
    }
    return held;
}

async function tell(message) {
    for (const client of await self.clients.matchAll({ type: "window" })) {
        client.postMessage(message);
    }
}

async function broadcast() {
    const kept = await heldVideos();
    const pins = (await allPins()).sort((a, b) => b.pinnedAt - a.pinnedAt);
    for (const pin of pins) {
        Object.assign(pin, kept.has(pin.id) ? { state: "saved" } : (progress.get(pin.id) ?? { state: "waiting" }));
    }
    await tell({ type: "state", pins, full: [...full] });
}

function setProgress(id, value) {
    progress.set(id, value);
    broadcast().catch(() => undefined);
}

async function removePin(id) {
    controllers.get(id)?.abort();
    await deletePin(id);
    await (await caches.open(VIDEOS)).delete(`/video/${id}`);
    (await heldVideos()).delete(id);
    progress.delete(id);
}

async function roomLeft() {
    const used = [...(await heldVideos()).values()].reduce((sum, size) => sum + size, 0);
    let budget = limit;
    const estimate = (await navigator.storage?.estimate?.()) ?? {};
    if (estimate.quota) {
        budget = Math.min(budget, Math.floor((estimate.quota - estimate.usage + used) * spareSpace));
    }
    return budget - used;
}

async function untilReady(id, signal) {
    const status = async () => {
        const response = await fetch(`/status/${id}`, { signal });
        if (response.status === 404) {
            throw new Gone();
        }
        return response.json();
    };
    if ((await status()).ready) {
        return;
    }
    await fetch(`/api/videos/${id}/prepare`, { method: "POST", signal });
    for (let waited = 0; waited < readyWaitMs; waited += pollMs) {
        await sleep(pollMs);
        const now = await status();
        if (now.ready) {
            return;
        }
        if (now.failed) {
            throw new Error("the server could not get the video");
        }
    }
    throw new Unfinished();
}

async function download(id) {
    const controller = new AbortController();
    controllers.set(id, controller);
    try {
        setProgress(id, { state: "preparing" });
        await untilReady(id, controller.signal);
        const [videos, pages, thumbs] = await Promise.all([VIDEOS, PAGES, THUMBS].map((name) => caches.open(name)));
        await Promise.allSettled([pages.add(`/watch/${id}`), thumbs.add(`/thumb/${id}`)]);
        const response = await fetch(`/video/${id}`, { cache: "no-store", signal: controller.signal });
        if (response.status === 404) {
            throw new Gone();
        }
        if (!(response.ok && response.body)) {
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
            new TransformStream({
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
        if (!(await getPin(id))) {
            await removePin(id);
        }
    } finally {
        controllers.delete(id);
        progress.delete(id);
    }
}

async function nextToDownload(tried) {
    const kept = await heldVideos();
    return (await allPins()).find((pin) => !(kept.has(pin.id) || tried.has(pin.id)));
}

async function downloadPinned(id) {
    try {
        await download(id);
    } catch (error) {
        if (error instanceof Unfinished) {
            return true;
        }
        if (error instanceof Gone) {
            await removePin(id);
        } else if (error.name === "QuotaExceededError") {
            await removePin(id);
            full.add(id);
        } else if (error instanceof TypeError) {
            return false;
        } else if (error.name !== "AbortError") {
            progress.set(id, { state: "failed" });
        }
    }
    return true;
}

function work() {
    running ??= (async () => {
        const tried = new Set();
        try {
            for (let next = await nextToDownload(tried); next; next = await nextToDownload(tried)) {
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

async function refreshPins(pins) {
    if (pins.length === 0) {
        return;
    }
    const response = await fetch(`/api/offline?ids=${pins.map((pin) => pin.id).join(",")}`, { cache: "no-store" });
    if (!response.ok) {
        return;
    }
    const fresh = new Map((await response.json()).videos.map((entry) => [entry.id, entry]));
    for (const pin of pins) {
        if (!fresh.has(pin.id)) {
            await removePin(pin.id);
        } else if (await getPin(pin.id)) {
            await putPin({ ...(await getPin(pin.id)), ...fresh.get(pin.id) });
        }
    }
}

async function tidy(reachable) {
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

async function remember(videos) {
    await store("videos", "readwrite", (known) =>
        videos.map(({ id, title, channel, duration }) => known.put({ id, title, channel, duration })),
    );
    const thumbs = await caches.open(THUMBS);
    for (const { id } of videos.slice(0, maxThumbnails)) {
        if (!(await thumbs.match(`/thumb/${id}`))) {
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
    const message = event.data;
    if (message?.maxBytes > 0) {
        limit = message.maxBytes;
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
