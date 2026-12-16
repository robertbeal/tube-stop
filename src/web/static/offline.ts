type PinState = "waiting" | "preparing" | "downloading" | "saved" | "failed";

type PinView = {
    id: string;
    title: string;
    channel: string;
    channelId?: string;
    duration: number;
    topics?: string[];
    watchedAt: number;
    publishedAt?: number;
    pinnedAt: number;
    state: PinState;
    done?: number;
    total?: number;
};

type Known = { id: string; title: string; channel: string; duration: number };

type Outgoing =
    | { type: "sync"; reachable: boolean; downloads: boolean }
    | { type: "pin"; id: string; title: string; channel: string; duration: number }
    | { type: "remember"; videos: Known[] }
    | { type: "unpin"; id: string };

type StateMessage = { type: "state"; pins: PinView[]; full: string[] };

type Context =
    | { kind: "topic"; slug: string }
    | { kind: "channel"; id: string }
    | { kind: "other" }
    | { kind: "watched" }
    | { kind: "all" };

(() => {
    const root = document.documentElement;
    const filterKey = "tubestop-pinned-only";

    const read = (key: string) => {
        try {
            return localStorage.getItem(key);
        } catch {
            return null;
        }
    };
    const write = (key: string, value: string) => {
        try {
            localStorage.setItem(key, value);
        } catch {
            return false;
        }
        return true;
    };

    if (!("serviceWorker" in navigator && "caches" in window)) {
        root.classList.remove("pinned-only");
        return;
    }

    const onWatchPage = location.pathname.startsWith("/watch/");
    const onHomePage = location.pathname === "/" && location.search === "";
    const limitKey = "tubestop-max-bytes";
    const listsKey = "tubestop-lists-fetched";
    const defaultLimit = 10 * 2 ** 30;
    const listsEveryMs = 10 * 60 * 1000;
    const recheckMs = 15 * 1000;

    let worker: ServiceWorker | null = null;
    let ready = false;
    let pins: PinView[] = [];
    let full = new Set<string>();
    let offline = false;
    let pinnedOnly = read(filterKey) === "1";
    let viewKey = "";

    const elementById = <T extends HTMLElement>(id: string, kind: new () => T): T | null => {
        const found = document.getElementById(id);
        return found instanceof kind ? found : null;
    };

    const filterButton = document.getElementById("pinnedToggle");

    const make = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string, text?: string) => {
        const element = document.createElement(tag);
        element.className = className;
        if (text !== undefined) {
            element.textContent = text;
        }
        return element;
    };
    const maxBytes = () => Number(read(limitKey)) || defaultLimit;
    const post = (message: Outgoing) => worker?.postMessage({ ...message, maxBytes: maxBytes() });
    const percent = (pin: PinView) => {
        const total = pin.total ?? 0;
        return total > 0 ? Math.floor(((pin.done ?? 0) / total) * 100) : 0;
    };
    const working = (pin: PinView) => pin.state === "preparing" || pin.state === "downloading";
    const main = document.querySelector("main");

    const formatDuration = (seconds: number) => {
        if (!(seconds > 0)) {
            return "";
        }
        const pad = (value: number) => String(value).padStart(2, "0");
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}` : `${minutes}:${pad(seconds % 60)}`;
    };

    const statusBadge = make("div", "offline-status badge text-bg-dark");
    statusBadge.setAttribute("role", "status");
    statusBadge.hidden = true;
    document.body.append(statusBadge);

    const bar = make("div", "connection-bar text-bg-primary");
    bar.setAttribute("role", "status");
    const barInner = make("div", "connection-bar-inner");
    const barText = make("div", "connection-bar-text");
    barInner.append(barText);
    bar.append(barInner);
    document.body.prepend(bar);
    new ResizeObserver(() => root.style.setProperty("--connection-bar-height", `${bar.offsetHeight}px`)).observe(bar);

    function pinnedCard(pin: PinView, tag: "li" | "div", wrapperClass: string) {
        const wrapper = make(tag, wrapperClass);
        const card = make("a", "card video-card h-100 text-decoration-none");
        card.href = `/watch/${encodeURIComponent(pin.id)}`;
        card.dataset.videoId = pin.id;
        const frame = make("div", "position-relative");
        const ratio = make("div", "ratio ratio-16x9");
        const picture = make("img", "card-img-top");
        picture.src = `/thumb/${encodeURIComponent(pin.id)}`;
        picture.alt = "";
        picture.loading = "lazy";
        ratio.append(picture);
        frame.append(ratio);
        if (pin.duration > 0) {
            frame.append(
                make("span", "badge text-bg-dark position-absolute bottom-0 end-0 m-2", formatDuration(pin.duration)),
            );
        }
        if (pin.watchedAt > 0) {
            frame.append(make("span", "badge text-bg-success position-absolute top-0 end-0 m-2", "✓ Watched"));
        }
        const body = make("div", "card-body p-2");
        body.append(
            make("h2", "card-title h6 mb-1 video-title", pin.title),
            make("p", "card-text small text-body-secondary mb-0", pin.channel),
        );
        card.append(frame, body);
        wrapper.append(card);
        return wrapper;
    }

    const topicLink = /^\/topic\/([^/?]+)/u;

    function contextOfLink(href: string): Context {
        const topic = topicLink.exec(href);
        if (topic !== null) {
            return { kind: "topic", slug: decodeURIComponent(topic[1] ?? "") };
        }
        if (href === "/other") {
            return { kind: "other" };
        }
        return href === "/watched" ? { kind: "watched" } : { kind: "all" };
    }

    function contextOfPage(): Context {
        const channel = new URLSearchParams(location.search).get("channel");
        return location.pathname === "/" && channel !== null && channel !== ""
            ? { kind: "channel", id: channel }
            : contextOfLink(location.pathname);
    }

    function isIn(pin: PinView, context: Context) {
        switch (context.kind) {
            case "topic":
                return (pin.topics ?? []).includes(context.slug);
            case "other":
                return (pin.topics ?? []).length === 0;
            case "watched":
                return pin.watchedAt > 0;
            case "channel":
                return pin.channelId === context.id;
            case "all":
                return true;
            default:
                return true;
        }
    }

    const hidingWatched = () =>
        document.querySelector<HTMLInputElement>(".hide-watched-form input[name='hide']")?.value === "0";

    const publishedOf = (pin: PinView) => pin.publishedAt ?? Number.NaN;

    function pinnedIn(context: Context) {
        const hide = hidingWatched() && context.kind !== "watched";
        const newest = (a: PinView, b: PinView) =>
            context.kind === "watched"
                ? b.watchedAt - a.watchedAt
                : publishedOf(b) - publishedOf(a) || b.pinnedAt - a.pinnedAt;
        return pins.filter((pin) => isIn(pin, context) && !(hide && pin.watchedAt > 0)).sort(newest);
    }

    function renderPinnedView() {
        if (!(pinnedOnly && filterButton !== null)) {
            root.classList.remove("pinned-only");
            document.getElementById("pinned-view")?.remove();
            viewKey = "";
            return;
        }
        if (!(ready && main !== null)) {
            return;
        }
        root.classList.add("pinned-only");
        const key = JSON.stringify([
            location.href,
            hidingWatched(),
            pins.map((pin) => [
                pin.id,
                pin.title,
                pin.topics,
                pin.channelId,
                pin.watchedAt,
                pin.publishedAt,
                pin.duration,
            ]),
        ]);
        if (key === viewKey && document.getElementById("pinned-view") !== null) {
            return;
        }
        viewKey = key;
        document.getElementById("pinned-view")?.remove();
        const view = make("div", "");
        view.id = "pinned-view";
        for (const shelf of main.querySelectorAll(":scope > .shelf:not([data-shelf])")) {
            const found = pinnedIn(contextOfLink(shelf.querySelector(".shelf-heading")?.getAttribute("href") ?? ""));
            const copy = shelf.cloneNode(true);
            if (found.length > 0 && copy instanceof HTMLElement) {
                copy.hidden = false;
                copy.querySelector(".shelf-row")?.replaceChildren(
                    ...found.map((pin) => pinnedCard(pin, "li", "shelf-item")),
                );
                view.append(copy);
            }
        }
        const grid = main.querySelector(":scope > .row");
        const inGrid = grid === null ? [] : pinnedIn(contextOfPage());
        const gridCopy = grid?.cloneNode(false);
        if (gridCopy instanceof HTMLElement && inGrid.length > 0) {
            gridCopy.append(...inGrid.map((pin) => pinnedCard(pin, "div", "col")));
            view.append(gridCopy);
        }
        if (view.children.length === 0) {
            view.append(make("p", "text-body-secondary", "No pinned videos here."));
        }
        main.append(view);
    }

    function renderFilterButton() {
        if (filterButton === null) {
            return;
        }
        filterButton.hidden = worker === null;
        filterButton.setAttribute("aria-pressed", String(pinnedOnly));
        filterButton.classList.toggle("btn-success", pinnedOnly);
        filterButton.classList.toggle("btn-outline-secondary", !pinnedOnly);
        const label = document.getElementById("pinnedToggleLabel");
        if (label !== null) {
            label.textContent = pinnedOnly ? "Show all" : "Pinned only";
        }
    }

    filterButton?.addEventListener("click", () => {
        pinnedOnly = !pinnedOnly;
        write(filterKey, pinnedOnly ? "1" : "0");
        render();
    });

    function badgeText(pin: PinView) {
        if (pin.state === "saved") {
            return "📌 Pinned";
        }
        return pin.state === "downloading" ? `Pinning ${percent(pin)}%` : "Pinning…";
    }

    function renderBadges() {
        for (const card of document.querySelectorAll<HTMLElement>("a.video-card[data-video-id]")) {
            const pin = pins.find((candidate) => candidate.id === card.dataset.videoId);
            const frame = card.querySelector(".position-relative");
            let badge = frame?.querySelector(".pin-badge");
            if (pin !== undefined && frame !== null) {
                if (badge === null || badge === undefined) {
                    badge = make("span", "pin-badge badge position-absolute bottom-0 start-0 m-2");
                    frame.append(badge);
                }
                badge.classList.toggle("text-bg-primary", pin.state === "saved");
                badge.classList.toggle("text-bg-warning", pin.state !== "saved");
                badge.textContent = badgeText(pin);
            } else {
                badge?.remove();
            }
        }
    }

    function renderServerButtons() {
        if (offline && !bar.classList.contains("is-visible")) {
            barText.textContent = "📡 No connection. Only pinned videos will play.";
        }
        bar.classList.toggle("is-visible", offline);
        for (const button of document.querySelectorAll<HTMLButtonElement>(".hide-watched-form button")) {
            button.disabled = offline;
            button.title = offline ? "Needs a connection" : "";
        }
    }

    const pinButton = elementById("pinButton", HTMLButtonElement);
    const pinMessage = document.getElementById("pinMessage");

    function pinButtonText(pin: PinView | undefined) {
        if (pin === undefined) {
            return "📌 Pin";
        }
        switch (pin.state) {
            case "saved":
                return "📌 Pinned";
            case "downloading":
                return `📌 Pinning… ${percent(pin)}%`;
            case "failed":
                return "📌 Couldn't pin. Try again";
            default:
                return "📌 Pinning…";
        }
    }

    function pinMessageText(id: string, pin: PinView | undefined) {
        if (full.has(id)) {
            return "There's no room left on this device. Unpin a video first.";
        }
        if (offline && pin === undefined) {
            return "Pinning needs a connection.";
        }
        if (pin?.state === "saved") {
            return "On this device. It plays without a connection.";
        }
        if (pin?.state === "waiting") {
            return offline ? "It will be pinned when the server can be reached." : "Waiting for its turn.";
        }
        return pin !== undefined && working(pin) ? "Keep this page open, or leave: it carries on." : "";
    }

    function renderPinButton() {
        if (pinButton === null) {
            return;
        }
        const id = pinButton.dataset.id ?? "";
        const pin = pins.find((candidate) => candidate.id === id);
        pinButton.hidden = worker === null;
        pinButton.disabled = offline && pin === undefined;
        pinButton.setAttribute("aria-pressed", String(pin !== undefined));
        pinButton.classList.toggle("btn-primary", pin !== undefined);
        pinButton.classList.toggle("btn-outline-primary", pin === undefined);
        pinButton.textContent = pinButtonText(pin);
        if (pinMessage !== null) {
            pinMessage.textContent = pinMessageText(id, pin);
        }
    }

    function renderStatus() {
        const left = offline ? [] : pins.filter((pin) => pin.state !== "saved" && pin.state !== "failed");
        const current = left.find((pin) => pin.state === "downloading");
        statusBadge.hidden = onWatchPage || left.length === 0;
        const videos = left.length === 1 ? "1 video" : `${left.length} videos`;
        const progress = current === undefined ? "…" : `: ${percent(current)}%`;
        statusBadge.textContent = `Pinning ${videos}${progress}`;
    }

    function render() {
        root.classList.toggle("offline", offline);
        renderFilterButton();
        renderPinnedView();
        renderBadges();
        renderServerButtons();
        renderPinButton();
        renderStatus();
    }

    pinButton?.addEventListener("click", () => {
        const id = pinButton.dataset.id ?? "";
        const pin = pins.find((candidate) => candidate.id === id);
        if (pin !== undefined && pin.state !== "failed") {
            post({ type: "unpin", id });
        } else {
            post({
                type: "pin",
                id,
                title: pinButton.dataset.title ?? "",
                channel: pinButton.dataset.channel ?? "",
                duration: Number(pinButton.dataset.duration),
            });
            navigator.storage?.persist?.().catch(() => undefined);
        }
    });

    function remember(from: ParentNode) {
        const videos: Known[] = [...from.querySelectorAll<HTMLElement>("a.video-card[data-title]")].map((card) => ({
            id: card.dataset.videoId ?? "",
            title: card.dataset.title ?? "",
            channel: card.dataset.channel ?? "",
            duration: Number(card.dataset.duration),
        }));
        if (pinButton !== null) {
            videos.push({
                id: pinButton.dataset.id ?? "",
                title: pinButton.dataset.title ?? "",
                channel: pinButton.dataset.channel ?? "",
                duration: Number(pinButton.dataset.duration),
            });
        }
        if (videos.length > 0) {
            post({ type: "remember", videos });
        }
    }

    async function keepLists() {
        if (!onHomePage || offline || Date.now() - (Number(read(listsKey)) || 0) < listsEveryMs) {
            return;
        }
        write(listsKey, String(Date.now()));
        const links = new Set<string>();
        for (const heading of document.querySelectorAll("main .shelf-heading[href]")) {
            const href = heading.getAttribute("href");
            if (href !== null) {
                links.add(href);
            }
        }
        const pages = await caches.open("tubestop-pages");
        for (const link of links) {
            try {
                const response = await fetch(link, { cache: "no-store" });
                if (response.ok) {
                    await pages.put(new URL(link, location.href).href, response.clone());
                    remember(new DOMParser().parseFromString(await response.text(), "text/html"));
                }
            } catch {
                return;
            }
        }
    }

    async function checkServer() {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        try {
            const response = await fetch("/api/offline", { cache: "no-store", signal: controller.signal });
            if (response.status >= 500) {
                return false;
            }
            if (response.ok) {
                const body: { maxBytes?: number } = await response.json();
                write(limitKey, String(body.maxBytes));
            }
            return true;
        } catch {
            return false;
        } finally {
            clearTimeout(timer);
        }
    }

    async function sync() {
        const reachable = await checkServer();
        const wasOffline = offline;
        offline = !reachable;
        render();
        if (wasOffline && reachable) {
            window.dispatchEvent(new Event("tubestop:reachable"));
        }
        post({ type: "sync", reachable, downloads: !onWatchPage });
        remember(document);
        void keepLists();
    }

    navigator.serviceWorker.addEventListener("message", (event) => {
        const data: StateMessage | null | undefined = event.data;
        if (data?.type === "state") {
            ({ pins } = data);
            full = new Set(data.full);
            ready = true;
            render();
        }
    });

    setTimeout(() => {
        if (!ready) {
            root.classList.remove("pinned-only");
        }
    }, 4000);

    navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then((registration) => {
            worker = registration.active;
            window.addEventListener("online", () => void sync());
            window.addEventListener("offline", () => void sync());
            setInterval(() => {
                if (offline) {
                    void sync();
                }
            }, recheckMs);
            return sync();
        })
        .catch(() => root.classList.remove("pinned-only"));
})();
