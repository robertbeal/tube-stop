import { afterAll, afterEach, beforeEach, mock, setSystemTime, spyOn } from "bun:test";
import { mkdir, rm } from "node:fs/promises";
import { config } from "../src/shared/config.ts";
import { database } from "../src/shared/db/database.ts";
import { logger } from "../src/shared/logger.ts";
import { thumbnailDir } from "../src/shared/thumbnails.ts";
import { removeTemporaryDirectories, testStart } from "./helpers.ts";

const originalConfig = { ...config };

beforeEach(async () => {
    for (const table of ["videos", "channels", "topics", "users", "sqlite_sequence"]) {
        database.run(`DELETE FROM ${table}`);
    }
    await Promise.all(
        [config.mediaDir, config.cacheDir, thumbnailDir].map(async (directory) => {
            await rm(directory, { recursive: true, force: true });
            await mkdir(directory, { recursive: true });
        }),
    );
    setSystemTime(testStart);
});

beforeEach(() => {
    spyOn(logger, "info").mockImplementation(() => undefined);
    spyOn(logger, "error").mockImplementation(() => undefined);
});

afterEach(() => {
    mock.restore();
    setSystemTime();
    Object.assign(config, originalConfig);
});

afterAll(async () => {
    await removeTemporaryDirectories();
    await rm(process.env.TUBESTOP_TEST_ROOT ?? "", { recursive: true, force: true });
});
