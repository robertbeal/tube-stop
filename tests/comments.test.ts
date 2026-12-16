import { describe, expect, test } from "bun:test";
import { findComments } from "./comments.ts";

const dollar = "$";

const textsOf = (source: string, language: "script" | "css" = "script") =>
    findComments(source, language).map((span) => source.slice(span.start, span.end));

describe("findComments", () => {
    test("finds line, block and doc comments", () => {
        expect(textsOf("// one\nconst a = 1; // two\n/* three */\n/** four */\nexport {};")).toEqual([
            "// one",
            "// two",
            "/* three */",
            "/** four */",
        ]);
    });

    test("finds lint and type suppression directives, so none can be added", () => {
        expect(
            textsOf(
                "// biome-ignore lint/style/noVar: reason\nvar a = 1;\n// @ts-expect-error reason\n// @ts-ignore\n",
            ),
        ).toEqual(["// biome-ignore lint/style/noVar: reason", "// @ts-expect-error reason", "// @ts-ignore"]);
    });

    test("finds a comment inside a function body and inside a JSX expression", () => {
        expect(textsOf("function f() {\n    // inside\n}\nconst x = <p>{/* note */}</p>;")).toEqual([
            "// inside",
            "/* note */",
        ]);
    });

    test("ignores comment markers inside strings and template literals", () => {
        expect(textsOf(`const a = 'http://x'; const b = "/* y */"; const c = \`// z ${dollar}{1}\`;`)).toEqual([]);
    });

    test("finds a comment inside a template literal placeholder", () => {
        expect(textsOf(`const a = \`${dollar}{1 /* here */}\`;`)).toEqual(["/* here */"]);
    });

    test("ignores comment markers inside regular expressions", () => {
        expect(textsOf("const a = /\\/\\/[/*]/u; const b = x / 2; // real")).toEqual(["// real"]);
    });

    test("finds block comments in a stylesheet, where a double slash is not a comment", () => {
        expect(textsOf("a { background: url(//x); } /* note */", "css")).toEqual(["/* note */"]);
    });
});

describe("the code", () => {
    test("has no comments: say what matters in a test name, or make the code clear", async () => {
        const found: string[] = [];
        const paths = new Bun.Glob("{src,tests}/**/*.{ts,tsx,js,css}").scan(".");
        for await (const path of paths) {
            const source = await Bun.file(path).text();
            const language = path.endsWith(".css") ? "css" : "script";
            const spans = path.endsWith("bootstrap.min.css") ? [] : findComments(source, language);
            found.push(...spans.map((span) => `${path}:${source.slice(0, span.start).split("\n").length}`));
        }
        expect(found).toEqual([]);
    });
});
