import { readdir, rm, rmdir, stat } from "node:fs/promises";
import { basename, dirname, extname, join, resolve, sep } from "node:path";

export async function removeMedia(root: string, path: string): Promise<Error[]> {
    const file = resolve(root, path);

    if (!file.startsWith(join(root, sep))) {
        return [];
    }

    const directory = dirname(file);
    const stem = basename(file, extname(file));
    const siblings = await readdir(directory).catch(() => []);
    const targets = [
        file,
        ...siblings.filter((name) => name.startsWith(`${stem}.`)).map((name) => join(directory, name)),
    ];

    const results = await Promise.allSettled(targets.map((target) => rm(target, { force: true })));
    if (directory !== root) {
        await rmdir(directory).catch(() => undefined);
    }

    return results.filter((result) => result.status === "rejected").map((result) => result.reason);
}

export async function directorySize(root: string): Promise<number> {
    const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
    const sizes = await Promise.all(
        entries
            .filter((entry) => entry.isFile())
            .map((entry) =>
                stat(join(entry.parentPath, entry.name)).then(
                    (info) => info.size,
                    () => 0,
                ),
            ),
    );
    return sizes.reduce((total, size) => total + size, 0);
}
