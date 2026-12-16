{
    const status = document.createElement("div");
    status.className = "visually-hidden";
    status.setAttribute("role", "status");
    document.body.append(status);

    const busy = new Map<HTMLButtonElement, ChildNode[]>();

    document.addEventListener("submit", (event) => {
        const candidate =
            event.submitter ??
            (event.target instanceof Element ? event.target.querySelector('button[type="submit"]') : null);
        if (event.defaultPrevented || !(candidate instanceof HTMLButtonElement) || busy.has(candidate)) {
            return;
        }
        const label = candidate.dataset.busyLabel ?? "Working…";
        const spinner = document.createElement("span");
        spinner.className = "spinner-border spinner-border-sm me-2";
        spinner.setAttribute("aria-hidden", "true");

        busy.set(candidate, [...candidate.childNodes]);
        candidate.replaceChildren(spinner, label);
        candidate.disabled = true;
        status.textContent = label;
    });

    addEventListener("pageshow", (event) => {
        if (!event.persisted) {
            return;
        }
        for (const [button, content] of busy) {
            button.replaceChildren(...content);
            button.disabled = false;
        }
        busy.clear();
        status.textContent = "";
    });
}
