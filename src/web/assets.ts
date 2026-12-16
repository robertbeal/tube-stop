import playerStylesPath from "../user/player.css" with { type: "file" };
import bootstrapStyles from "./static/bootstrap.min.css" with { type: "file" };
import bootstrapLicense from "./static/bootstrap-LICENSE.txt" with { type: "file" };
import icon192 from "./static/icons/icon-192.png" with { type: "file" };
import icon512 from "./static/icons/icon-512.png" with { type: "file" };
import iconMaskable512 from "./static/icons/icon-maskable-512.png" with { type: "file" };
import siteStyles from "./static/style.css" with { type: "file" };
import { javascriptFrom } from "./transpile.ts" with { type: "macro" };

const script = (source: string) => new Blob([source], { type: "text/javascript;charset=utf-8" });

export const playerScript = script(javascriptFrom("../user/player.ts"));
export const playerStyles = Bun.file(playerStylesPath);
export const serviceWorkerSource = script(javascriptFrom("./static/sw.ts"));

export const staticFiles: Record<string, Blob> = {
    "/static/bootstrap-LICENSE.txt": Bun.file(bootstrapLicense),
    "/static/bootstrap.min.css": Bun.file(bootstrapStyles),
    "/static/forms.js": script(javascriptFrom("./static/forms.ts")),
    "/static/icons/icon-192.png": Bun.file(icon192),
    "/static/icons/icon-512.png": Bun.file(icon512),
    "/static/icons/icon-maskable-512.png": Bun.file(iconMaskable512),
    "/static/offline.js": script(javascriptFrom("./static/offline.ts")),
    "/static/style.css": Bun.file(siteStyles),
    "/static/theme.js": script(javascriptFrom("./static/theme.ts")),
};

export const precachedFiles: Record<string, Blob> = {
    ...Object.fromEntries(Object.entries(staticFiles).filter(([route]) => !route.endsWith(".txt"))),
    "/player.css": playerStyles,
    "/player.js": playerScript,
};
