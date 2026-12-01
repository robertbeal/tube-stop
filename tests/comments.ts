type Span = { start: number; end: number };

type Language = "script" | "css";

const regexFollows = new Set(["return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do"]);
const regexFollowsSymbol = new Set("(,=:[!&|?{;+-*%<>~^");
const wordCharacter = /[\w$]/u;
const whitespace = /\s/u;
const regexFlag = /[a-z]/u;

class Scanner {
    readonly spans: Span[] = [];
    private position = 0;
    private previousSymbol = "";
    private previousWord = "";

    private readonly source: string;
    private readonly language: Language;

    constructor(source: string, language: Language) {
        this.source = source;
        this.language = language;
    }

    scan(untilBrace: boolean): void {
        let depth = 0;
        while (this.position < this.source.length) {
            const character = this.source.charAt(this.position);
            if (character === "}" && untilBrace && depth === 0) {
                this.position += 1;
                return;
            }
            if (!this.skipNonCode(character)) {
                depth += this.advance(character);
            }
        }
    }

    private skipComment(character: string): boolean {
        const next = this.source.charAt(this.position + 1);
        if (character === "/" && next === "*") {
            this.record(this.source.indexOf("*/", this.position + 2), 2);
            return true;
        }
        if (character === "/" && next === "/" && this.language === "script") {
            this.record(this.source.indexOf("\n", this.position), 0);
            return true;
        }
        return false;
    }

    private record(end: number, closerLength: number): void {
        const stop = end === -1 ? this.source.length : end + closerLength;
        this.spans.push({ start: this.position, end: stop });
        this.position = stop;
    }

    private skipNonCode(character: string): boolean {
        if (this.skipComment(character)) {
            return true;
        }
        if (character === '"' || character === "'") {
            this.skipQuoted(character);
        } else if (character === "`" && this.language === "script") {
            this.skipTemplate();
        } else if (character === "/" && this.language === "script" && this.regexAllowed()) {
            this.skipRegex();
        } else {
            return false;
        }
        this.previousSymbol = "a";
        this.previousWord = "";
        return true;
    }

    private regexAllowed(): boolean {
        return (
            this.previousSymbol === "" ||
            regexFollowsSymbol.has(this.previousSymbol) ||
            regexFollows.has(this.previousWord)
        );
    }

    private advance(character: string): number {
        this.position += 1;
        if (whitespace.test(character)) {
            return 0;
        }
        if (!wordCharacter.test(character)) {
            this.previousWord = "";
        } else if (wordCharacter.test(this.previousSymbol)) {
            this.previousWord += character;
        } else {
            this.previousWord = character;
        }
        this.previousSymbol = character;
        if (character === "{") {
            return 1;
        }
        return character === "}" ? -1 : 0;
    }

    private skipQuoted(quote: string): void {
        this.position += 1;
        while (this.position < this.source.length && !this.source.startsWith(quote, this.position)) {
            this.position += this.source.startsWith("\\", this.position) ? 2 : 1;
        }
        this.position += 1;
    }

    private skipTemplate(): void {
        this.position += 1;
        while (this.position < this.source.length && !this.source.startsWith("`", this.position)) {
            if (this.source.startsWith("\\", this.position)) {
                this.position += 2;
            } else if (this.source.startsWith("${", this.position)) {
                this.position += 2;
                this.scan(true);
            } else {
                this.position += 1;
            }
        }
        this.position += 1;
    }

    private skipRegex(): void {
        this.position += 1;
        let inClass = false;
        while (this.position < this.source.length && (inClass || !this.source.startsWith("/", this.position))) {
            const character = this.source[this.position];
            if (character === "\\") {
                this.position += 1;
            } else if (character === "[") {
                inClass = true;
            } else if (character === "]") {
                inClass = false;
            }
            this.position += 1;
        }
        this.position += 1;
        while (regexFlag.test(this.source.charAt(this.position))) {
            this.position += 1;
        }
    }
}

export function findComments(source: string, language: Language): Span[] {
    const scanner = new Scanner(source, language);
    scanner.scan(false);
    return scanner.spans;
}
