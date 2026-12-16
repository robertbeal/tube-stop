import { readFileSync } from "node:fs";

const transpiler = new Bun.Transpiler({ loader: "ts" });

export function javascriptFrom(path: string): string {
    return transpiler.transformSync(readFileSync(new URL(path, import.meta.url), "utf8"));
}
