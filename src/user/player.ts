{
    const byId = <T extends HTMLElement>(elementId: string, kind: new () => T): T => {
        const found = document.getElementById(elementId);
        if (found instanceof kind) {
            return found;
        }
        throw new Error(`#${elementId} is missing from the page`);
    };
    const v = byId("v", HTMLVideoElement);
    const player = byId("player", HTMLElement);
    const controls = byId("controls", HTMLElement);
    const transport = byId("transport", HTMLElement);
    const surface = byId("surface", HTMLElement);
    const playPause = byId("playPause", HTMLButtonElement);
    const skipBack = byId("skipBack", HTMLButtonElement);
    const skipForward = byId("skipForward", HTMLButtonElement);
    const seek = byId("seek", HTMLInputElement);
    const seekTrack = byId("seekTrack", HTMLElement);
    const elapsed = byId("elapsed", HTMLElement);
    const durationText = byId("duration", HTMLElement);
    const settingsButton = byId("settingsButton", HTMLButtonElement);
    const settings = byId("settings", HTMLElement);
    const fullscreenButton = byId("fullscreenButton", HTMLButtonElement);
    const markA = byId("markA", HTMLButtonElement);
    const markB = byId("markB", HTMLButtonElement);
    const toggle = byId("loopToggle", HTMLButtonElement);
    const clear = byId("clearLoop", HTMLButtonElement);
    const info = byId("loopInfo", HTMLElement);
    const announce = byId("announce", HTMLElement);
    const speeds = settings.querySelectorAll<HTMLInputElement>('input[name="speed"]');
    const wait = byId("wait", HTMLElement);
    const fail = byId("fail", HTMLElement);
    const notPinned = byId("offline-fail", HTMLElement);
    const skipSeconds = 10;
    const seekSeconds = 5;
    const hideAfterMs = 3000;

    v.controls = false;
    controls.hidden = false;

    let a: number | null = null;
    let b: number | null = null;
    let looping = false;

    const fmt = (t: number) => {
        const s = Math.max(0, Math.floor(t));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const rest = String(s % 60).padStart(2, "0");
        return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
    };

    const spoken = (t: number) => {
        const s = Math.max(0, Math.floor(t));
        const unit = (n: number, name: string) => (n > 0 ? [`${n} ${name}${n === 1 ? "" : "s"}`] : []);
        const parts = [
            ...unit(Math.floor(s / 3600), "hour"),
            ...unit(Math.floor((s % 3600) / 60), "minute"),
            ...unit(s % 60, "second"),
        ];
        return parts.length > 0 ? parts.join(" ") : "0 seconds";
    };

    const say = (message: string) => {
        announce.textContent = "";
        setTimeout(() => {
            announce.textContent = message;
        }, 50);
    };

    const length = () => (Number.isFinite(v.duration) ? v.duration : 0);
    const percent = (t: number) => (length() > 0 ? Math.min(100, (t / length()) * 100) : 0);

    let spokenSecond = -1;
    function renderTime() {
        const total = length();
        seek.max = String(Math.floor(total));
        seek.value = String(Math.floor(v.currentTime));
        elapsed.textContent = fmt(v.currentTime);
        durationText.textContent = fmt(total);
        seekTrack.style.setProperty("--progress", `${percent(v.currentTime)}%`);
        const second = Math.floor(v.currentTime);
        if (second !== spokenSecond) {
            spokenSecond = second;
            seek.setAttribute("aria-valuetext", `${spoken(v.currentTime)} of ${spoken(total)}`);
        }
    }

    function renderLoop() {
        toggle.disabled = !(a !== null && b !== null && b > a);
        toggle.setAttribute("aria-pressed", String(looping));
        toggle.classList.toggle("active", looping);
        info.textContent = (a === null ? "" : `Start ${fmt(a)}`) + (b === null ? "" : `  End ${fmt(b)}`);
        seekTrack.style.setProperty("--loop-start", `${a === null ? 0 : percent(a)}%`);
        seekTrack.style.setProperty("--loop-end", `${a !== null && b !== null ? percent(b) : 0}%`);
    }

    function renderPlayState() {
        const { ended } = v;
        const playing = !(v.paused || ended);
        player.classList.toggle("is-playing", playing);
        player.classList.toggle("is-ended", ended);
        let label = "Play";
        if (ended) {
            label = "Replay";
        } else if (playing) {
            label = "Pause";
        }
        playPause.setAttribute("aria-label", label);
    }

    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const keyboardFocusInside = () => {
        const active = document.activeElement;
        return active !== null && controls.contains(active) && active.matches(":focus-visible");
    };

    function scheduleHide() {
        clearTimeout(hideTimer);
        const staysVisible = v.paused || v.ended || !settings.hidden || reducedMotion.matches || keyboardFocusInside();
        if (!staysVisible) {
            hideTimer = setTimeout(() => player.classList.add("controls-hidden"), hideAfterMs);
        }
    }

    function showControls() {
        player.classList.remove("controls-hidden");
        scheduleHide();
    }

    let wasHidden = false;
    controls.addEventListener(
        "pointerdown",
        () => {
            wasHidden = player.classList.contains("controls-hidden");
        },
        true,
    );
    controls.addEventListener(
        "click",
        (event) => {
            if (wasHidden) {
                event.preventDefault();
                event.stopPropagation();
                wasHidden = false;
                showControls();
            }
        },
        true,
    );

    player.addEventListener("pointermove", showControls);
    controls.addEventListener("focusin", showControls);
    for (const name of ["play", "pause", "ended"]) {
        v.addEventListener(name, () => {
            renderPlayState();
            showControls();
        });
    }

    surface.addEventListener("click", () => {
        if (player.classList.contains("controls-hidden")) {
            showControls();
        } else {
            togglePlay();
        }
    });

    function startIfAllowed() {
        let allowed: boolean;
        try {
            allowed = typeof navigator.getAutoplayPolicy !== "function" || navigator.getAutoplayPolicy(v) === "allowed";
        } catch {
            allowed = true;
        }
        if (allowed) {
            v.play().catch(() => undefined);
        }
    }

    function togglePlay() {
        if (v.ended) {
            v.currentTime = 0;
        }
        if (v.paused || v.ended) {
            v.play().catch(() => undefined);
        } else {
            v.pause();
        }
    }

    function skipBy(seconds: number) {
        v.currentTime = Math.min(Math.max(0, v.currentTime + seconds), length() || v.currentTime + seconds);
        renderTime();
    }

    playPause.addEventListener("click", togglePlay);
    skipBack.addEventListener("click", () => skipBy(-skipSeconds));
    skipForward.addEventListener("click", () => skipBy(skipSeconds));
    seek.addEventListener("input", () => {
        v.currentTime = seek.valueAsNumber;
        renderTime();
        showControls();
    });
    seek.addEventListener("keydown", (event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            skipBy(event.key === "ArrowLeft" ? -seekSeconds : seekSeconds);
        }
    });

    for (const name of ["timeupdate", "durationchange", "loadedmetadata", "seeked"]) {
        v.addEventListener(name, renderTime);
    }
    v.addEventListener("loadedmetadata", () => {
        v.playbackRate = Number.parseFloat(
            settings.querySelector<HTMLInputElement>('input[name="speed"]:checked')?.value ?? "1",
        );
        renderLoop();
    });

    function closeSettings(returnFocus: boolean) {
        settings.hidden = true;
        settingsButton.setAttribute("aria-expanded", "false");
        if (returnFocus) {
            settingsButton.focus();
        }
        scheduleHide();
    }

    settingsButton.addEventListener("click", () => {
        if (settings.hidden) {
            settings.hidden = false;
            settingsButton.setAttribute("aria-expanded", "true");
            settings.querySelector<HTMLInputElement>('input[name="speed"]:checked')?.focus();
            showControls();
        } else {
            closeSettings(true);
        }
    });
    document.addEventListener("click", (event) => {
        const inside =
            event.target instanceof Node && (settings.contains(event.target) || settingsButton.contains(event.target));
        if (!(settings.hidden || inside)) {
            closeSettings(false);
        }
    });

    for (const radio of speeds) {
        radio.addEventListener("change", () => {
            v.playbackRate = Number.parseFloat(radio.value);
            say(`Speed ${radio.value} times`);
        });
    }

    markA.addEventListener("click", () => {
        a = v.currentTime;
        if (b !== null && b <= a) {
            b = null;
        }
        looping = false;
        renderLoop();
        say(`Loop start set at ${spoken(a)}`);
    });
    markB.addEventListener("click", () => {
        if (a === null || v.currentTime <= a) {
            say("Set the start first, then set the end later in the video");
            return;
        }
        b = v.currentTime;
        looping = true;
        renderLoop();
        say(`Loop on, from ${spoken(a)} to ${spoken(b)}`);
    });
    toggle.addEventListener("click", () => {
        looping = !looping;
        renderLoop();
        say(looping ? "Loop on" : "Loop off");
    });
    clear.addEventListener("click", () => {
        a = null;
        b = null;
        looping = false;
        renderLoop();
        say("Loop cleared");
    });
    v.addEventListener("timeupdate", () => {
        if (looping && a !== null && b !== null && v.currentTime >= b) {
            v.currentTime = a;
        }
    });

    const fullscreenElement = () => document.fullscreenElement ?? document.webkitFullscreenElement ?? null;
    const canFullscreen =
        typeof player.requestFullscreen === "function" ||
        player.webkitRequestFullscreen !== undefined ||
        v.webkitEnterFullscreen !== undefined;
    fullscreenButton.hidden = !canFullscreen;

    async function toggleFullscreen() {
        if (fullscreenElement() !== null) {
            const exit = document.exitFullscreen ?? document.webkitExitFullscreen;
            exit?.call(document);
        } else if (typeof player.requestFullscreen === "function") {
            await player.requestFullscreen().catch(() => undefined);
            await Promise.resolve()
                .then(() => screen.orientation.lock("landscape"))
                .catch(() => undefined);
        } else if (player.webkitRequestFullscreen !== undefined) {
            player.webkitRequestFullscreen();
        } else if (v.webkitEnterFullscreen !== undefined) {
            v.webkitEnterFullscreen();
        }
    }

    function renderFullscreen() {
        const on = fullscreenElement() !== null;
        player.classList.toggle("is-fullscreen", on);
        fullscreenButton.setAttribute("aria-label", on ? "Exit full screen" : "Full screen");
        if (!on) {
            Promise.resolve()
                .then(() => screen.orientation.unlock())
                .catch(() => undefined);
        }
    }

    fullscreenButton.addEventListener("click", () => void toggleFullscreen());
    document.addEventListener("fullscreenchange", renderFullscreen);
    document.addEventListener("webkitfullscreenchange", renderFullscreen);

    player.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !settings.hidden) {
            event.preventDefault();
            closeSettings(true);
            return;
        }
        if (event.altKey || event.ctrlKey || event.metaKey) {
            return;
        }
        const target = event.target instanceof Element ? event.target : null;
        const onControl = target?.closest("button, input, a, select") ?? null;
        if (event.key === "ArrowLeft" && onControl === null) {
            skipBy(-skipSeconds);
        } else if (event.key === "ArrowRight" && onControl === null) {
            skipBy(skipSeconds);
        } else if ((event.key === "k" || event.key === " ") && onControl === null) {
            event.preventDefault();
            togglePlay();
        } else if (event.key === "f" && !(target?.matches("input[type=text]") ?? false)) {
            void toggleFullscreen();
        } else {
            return;
        }
        showControls();
    });

    renderTime();
    renderLoop();
    renderPlayState();
    scheduleHide();

    const { id } = v.dataset;
    const post = (path: string) => fetch(path, { method: "POST" });

    v.addEventListener("play", () => post(`/api/videos/${id}/played`).catch(() => undefined), { once: true });

    const watchedFraction = 0.9;
    const creditsSeconds = 30;
    const playedFraction = 0.5;
    const maxStepSeconds = 2;
    let playedSeconds = 0;
    let lastTime: number | null = null;
    let reportedWatched = false;

    const reportWatchedWhenDone = () => {
        const total = length();
        if (reportedWatched || total <= 0) {
            return;
        }
        const nearEnd = v.currentTime >= Math.min(total * watchedFraction, total - creditsSeconds) || v.ended;
        if (nearEnd && playedSeconds >= total * playedFraction) {
            reportedWatched = true;
            post(`/api/videos/${id}/watched`).catch(() => {
                reportedWatched = false;
            });
        }
    };

    v.addEventListener("timeupdate", () => {
        const step = lastTime === null ? 0 : v.currentTime - lastTime;
        lastTime = v.currentTime;
        if (!v.paused && step > 0 && step <= maxStepSeconds) {
            playedSeconds += step;
        }
        reportWatchedWhenDone();
    });
    v.addEventListener("seeking", () => {
        lastTime = null;
    });
    v.addEventListener("ended", reportWatchedWhenDone);

    const showNotPinned = () => {
        wait.hidden = true;
        fail.hidden = true;
        notPinned.hidden = false;
        transport.inert = true;
        say("This video isn't pinned, so it can't play without a connection");
        for (const name of ["online", "tubestop:reachable"]) {
            window.addEventListener(name, () => location.reload(), { once: true });
        }
    };

    const serverReachable = async () => {
        try {
            const response = await fetch("/api/offline", { cache: "no-store", signal: AbortSignal.timeout(5000) });
            return response.status < 500;
        } catch {
            return false;
        }
    };

    const onVideoError = async () => {
        if (notPinned.hidden && !(await serverReachable())) {
            showNotPinned();
        }
    };

    v.addEventListener("error", () => void onVideoError());

    const pinnedHere = async () => {
        try {
            return Boolean(await (await caches.open("tubestop-videos")).match(`/video/${id}`));
        } catch {
            return false;
        }
    };

    if (v.dataset.ready === "true") {
        startIfAllowed();
    } else {
        const poll = async () => {
            try {
                const s: { ready?: boolean; failed?: boolean } = await (await fetch(`/status/${id}`)).json();
                if (s.ready === true) {
                    v.src = `/video/${id}`;
                    wait.hidden = true;
                    transport.inert = false;
                    say("The video is ready");
                    startIfAllowed();
                    return;
                }
                if (s.failed === true) {
                    wait.hidden = true;
                    fail.hidden = false;
                    return;
                }
            } catch {
                if (!(await serverReachable())) {
                    showNotPinned();
                    return;
                }
            }
            setTimeout(() => void poll(), 2000);
        };

        const prepare = async () => {
            fail.hidden = true;
            wait.hidden = false;
            try {
                await post(`/api/videos/${id}/prepare`);
            } catch {
                if (await serverReachable()) {
                    setTimeout(() => void prepare(), 2000);
                } else {
                    showNotPinned();
                }
                return;
            }
            void poll();
        };

        byId("retry", HTMLElement).addEventListener("click", (e) => {
            e.preventDefault();
            void prepare();
        });
        void pinnedHere().then((here) => {
            if (here) {
                v.src = `/video/${id}`;
                wait.hidden = true;
                transport.inert = false;
                startIfAllowed();
            } else {
                void prepare();
            }
        });
    }
}
