import type { LoginLimiter, Sessions, SetupCode } from "../admin/auth.ts";
import type { PasswordHasher } from "../admin/passwords.ts";

export type AppOptions = {
    hasher?: PasswordHasher;
    sessionLifetimeMs?: number | undefined;
};

export type Services = Required<AppOptions> & {
    sessions: Sessions;
    limiter: LoginLimiter;
    setupCode: SetupCode;
};
