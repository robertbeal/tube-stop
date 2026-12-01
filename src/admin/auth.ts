import { timingSafeEqual } from "node:crypto";
import { logger } from "../shared/logger.ts";

export const sessionCookieName = "tubestop_admin";
export const loginPath = "/admin/login";
export const setupPath = "/admin/setup";

const maxFailedLogins = 5;
const failedLoginWindowMs = 60 * 1000;
const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

type Session = {
    userId: number;
    expiresAt: number;
};

export type Sessions = {
    byToken: Map<string, Session>;
    lifetimeMs: number;
};

export const createSessions = (lifetimeMs: number): Sessions => ({ byToken: new Map(), lifetimeMs });

export function createSession(sessions: Sessions, userId: number): { token: string; expiresAt: number } {
    const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    const now = Date.now();
    for (const [existing, session] of sessions.byToken) {
        if (now >= session.expiresAt) {
            sessions.byToken.delete(existing);
        }
    }
    const expiresAt = now + sessions.lifetimeMs;
    sessions.byToken.set(token, { userId, expiresAt });
    return { token, expiresAt };
}

export function lookupSession(sessions: Sessions, token: string): number | undefined {
    const session = sessions.byToken.get(token);
    if (session === undefined) {
        return undefined;
    }
    if (Date.now() >= session.expiresAt) {
        sessions.byToken.delete(token);
        return undefined;
    }
    return session.userId;
}

export function removeSession(sessions: Sessions, token: string): void {
    sessions.byToken.delete(token);
}

export function removeOtherSessions(sessions: Sessions, userId: number, keep: string): void {
    for (const [token, session] of sessions.byToken) {
        if (session.userId === userId && token !== keep) {
            sessions.byToken.delete(token);
        }
    }
}

export type LoginLimiter = {
    failures: number[];
};

export const createLoginLimiter = (): LoginLimiter => ({ failures: [] });

const recentFailures = (limiter: LoginLimiter): number[] => {
    const cutoff = Date.now() - failedLoginWindowMs;
    return limiter.failures.filter((failure) => failure > cutoff);
};

export function isLoginBlocked(limiter: LoginLimiter): boolean {
    limiter.failures = recentFailures(limiter);
    return limiter.failures.length >= maxFailedLogins;
}

export function recordLoginFailure(limiter: LoginLimiter): void {
    limiter.failures = [...recentFailures(limiter), Date.now()];
}

export function normaliseCode(typed: string): string {
    return typed.toUpperCase().replace(/[ -]/gu, "");
}

export type SetupCode = {
    code: string;
};

export function currentSetupCode(setupCode: SetupCode): string {
    if (setupCode.code === "") {
        setupCode.code = Array.from(
            crypto.getRandomValues(new Uint8Array(8)),
            (byte) => codeAlphabet[byte % codeAlphabet.length],
        ).join("");
        logger.info(
            `No admin account exists yet. Open /admin and enter this setup code: ${setupCode.code.slice(0, 4)}-${setupCode.code.slice(4)}`,
        );
    }
    return setupCode.code;
}

export function setupCodeMatches(setupCode: SetupCode, typed: string): boolean {
    const wanted = Buffer.from(currentSetupCode(setupCode));
    const given = Buffer.from(normaliseCode(typed));
    return given.length === wanted.length && timingSafeEqual(given, wanted);
}

export function clearSetupCode(setupCode: SetupCode): void {
    setupCode.code = "";
}

const backslashOrLineBreak = /[\\\r\n]/u;

export function safeNext(next: string): string {
    const fallback = "/admin";
    if (!next.startsWith(fallback) || backslashOrLineBreak.test(next)) {
        return fallback;
    }
    const rest = next.slice(fallback.length);
    if (rest !== "" && !rest.startsWith("/") && !rest.startsWith("?")) {
        return fallback;
    }
    const parsed = URL.parse(next, "http://placeholder.invalid");
    if (parsed === null || parsed.host !== "placeholder.invalid") {
        return fallback;
    }
    const insideAuthPages = [loginPath, setupPath].some((page) => parsed.pathname.startsWith(page));
    return insideAuthPages ? fallback : next;
}

const maxUsernameLength = 64;

const controlCharacters = /\p{Cc}/u;

export function usernameProblem(username: string): string | undefined {
    if (username === "") {
        return "Choose a username.";
    }
    if ([...username].length > maxUsernameLength) {
        return `The username can be at most ${maxUsernameLength} characters.`;
    }
    if (controlCharacters.test(username)) {
        return "The username cannot contain control characters.";
    }
    return undefined;
}

export function capitalise(text: string): string {
    return text.slice(0, 1).toUpperCase() + text.slice(1);
}
