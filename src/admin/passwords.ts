const minPasswordLength = 8;
const maxPasswordLength = 72;
const defaultCost = 12;

const minCost = 4;
const maxCost = 31;

export class PasswordRuleError extends Error {}

function passwordProblem(password: string): string | undefined {
    const length = Buffer.byteLength(password);
    if (length < minPasswordLength) {
        return `password must be at least ${minPasswordLength} characters`;
    }
    if (length > maxPasswordLength) {
        return `password must be at most ${maxPasswordLength} bytes`;
    }
    return undefined;
}

const bcryptPrefix = /^\$2[abxy]\$(\d\d)\$/u;

function costOf(hash: string): number | undefined {
    const match = bcryptPrefix.exec(hash);
    return match ? Number(match[1]) : undefined;
}

export type PasswordHasher = {
    cost: number;
    unknownUserHash: Promise<string>;
};

export function createPasswordHasher(cost: number = defaultCost): PasswordHasher {
    if (!Number.isInteger(cost) || cost < minCost || cost > maxCost) {
        throw new Error(`bcrypt cost ${cost} is outside ${minCost}-${maxCost}`);
    }
    return { cost, unknownUserHash: Bun.password.hash("a password nobody has", { algorithm: "bcrypt", cost }) };
}

export async function hashPassword(hasher: PasswordHasher, password: string): Promise<string> {
    const problem = passwordProblem(password);
    if (problem !== undefined) {
        throw new PasswordRuleError(problem);
    }
    return await Bun.password.hash(password, { algorithm: "bcrypt", cost: hasher.cost });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
    if (Buffer.byteLength(password) > maxPasswordLength) {
        return false;
    }
    try {
        return await Bun.password.verify(password, hash);
    } catch {
        return false;
    }
}

export async function spendTimeVerifying(hasher: PasswordHasher, password: string): Promise<void> {
    await verifyPassword(await hasher.unknownUserHash, password);
}

export function needsUpgrade(hasher: PasswordHasher, hash: string): boolean {
    const cost = costOf(hash);
    return cost === undefined || cost < hasher.cost;
}
