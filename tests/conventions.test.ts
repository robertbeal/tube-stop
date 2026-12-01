import { describe, expect, test } from "bun:test";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

const isProduction = (file: string) =>
    !(file.endsWith(".test.ts") || file.endsWith(".d.ts") || file.endsWith("test-helpers.ts"));

const production = (await Array.fromAsync(new Bun.Glob("src/**/*.{ts,tsx}").scan({ cwd: root }))).filter(isProduction);
const productionFiles = new Set(production);

const sources = new Map(
    await Promise.all(
        production.map(async (file): Promise<[string, string]> => [file, await Bun.file(join(root, file)).text()]),
    ),
);

const importPattern = /(?:from|import\(?)\s*["']([^"']+)["']/gu;

function specifiersIn(source: string): string[] {
    return [...source.matchAll(importPattern)].flatMap((match) => match[1] ?? []);
}

function resolveImport(file: string, specifier: string): string | undefined {
    if (!specifier.startsWith(".")) {
        return undefined;
    }
    const target = relative(root, resolve(root, dirname(file), specifier));
    return productionFiles.has(target) ? target : undefined;
}

function importsOf(file: string): string[] {
    return specifiersIn(sources.get(file) ?? "").flatMap((specifier) => resolveImport(file, specifier) ?? []);
}

function importersOf(file: string): string[] {
    return production.filter((candidate) => importsOf(candidate).includes(file));
}

function featureOf(file: string): string {
    const parts = file.split("/");
    return parts.length === 2 ? "app" : (parts[1] ?? "app");
}

function consumingFeatures(file: string, seen = new Set<string>()): Set<string> {
    seen.add(file);
    const features = new Set<string>();
    for (const importer of importersOf(file).filter((candidate) => !seen.has(candidate))) {
        const importerFeature = featureOf(importer);
        if (importerFeature === "shared") {
            for (const feature of consumingFeatures(importer, seen)) {
                features.add(feature);
            }
        } else {
            features.add(importerFeature);
        }
    }
    return features;
}

describe("conventions", () => {
    describe("import detection", () => {
        test.each([
            ["an import", 'import { a } from "../sync/a.ts";'],
            ["a type import", 'import type { A } from "../sync/a.ts";'],
            ["a re-export", 'export * from "../sync/a.ts";'],
            ["a side-effect import", 'import "../sync/a.ts";'],
            ["a dynamic import", 'const a = await import("../sync/a.ts");'],
            ["an import of a file", 'import page from "../sync/a.ts" with { type: "file" };'],
        ])("finds the specifier of %s", (_description, source) => {
            expect(specifiersIn(source)).toEqual(["../sync/a.ts"]);
        });

        test("ignores quoted text that is not an import", () => {
            expect(specifiersIn('const text = "imported from nowhere";')).toEqual([]);
        });

        test("ignores packages and files that are not code of the app", () => {
            expect(resolveImport("src/sync/sync.ts", "hono")).toBeUndefined();
            expect(resolveImport("src/sync/sync.ts", "../missing.ts")).toBeUndefined();
        });
    });

    describe("features", () => {
        test.each([
            ["src/main.ts", "app"],
            ["src/admin/routes.tsx", "admin"],
            ["src/shared/db/videos.ts", "shared"],
        ])("%s belongs to %s", (file, feature) => {
            expect(featureOf(file)).toBe(feature);
        });
    });

    describe("src/shared holds only code used by more than one feature", () => {
        test("has no module used by fewer than two features: move it next to the feature that uses it", () => {
            const usedByFewer = production
                .filter((file) => featureOf(file) === "shared")
                .filter((file) => consumingFeatures(file).size < 2)
                .map((file) => `${file} is used by ${[...consumingFeatures(file)].join(", ") || "nothing"}`);

            expect(usedByFewer).toEqual([]);
        });
    });
});
