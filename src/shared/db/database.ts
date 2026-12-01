import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { config } from "../config.ts";
import { errorMessage } from "../errors.ts";
import { migrations } from "./schema.ts";

export function openDatabase(path: string): Database {
    const database = new Database(path, { create: true, strict: true });
    database.run("PRAGMA busy_timeout = 5000");
    database.run("PRAGMA journal_mode = WAL");
    database.run("PRAGMA foreign_keys = ON");
    migrate(database);
    return database;
}

function migrate(connection: Database): void {
    const row = connection.query<{ user_version: number }, []>("PRAGMA user_version").get();
    const version = row?.user_version ?? 0;
    if (version > migrations.length) {
        throw new Error(`database schema version ${version} is newer than this build supports (${migrations.length})`);
    }
    for (const [index, migration] of migrations.slice(version).entries()) {
        const number = version + index + 1;
        connection
            .transaction(() => {
                connection.run(migration);
                connection.run(`PRAGMA user_version = ${number}`);
            })
            .immediate();
    }
}

function openDatabaseInDataDir(): Database {
    try {
        mkdirSync(config.dataDir, { recursive: true, mode: 0o755 });
        return openDatabase(join(config.dataDir, "tubestop.db"));
    } catch (error) {
        const hint =
            error instanceof Error && "code" in error && (error.code === "EACCES" || error.code === "EPERM")
                ? "\nThe user the app runs as must be able to write there (the container runs as user 1000)."
                : "";
        console.error(`cannot open the database in ${config.dataDir}: ${errorMessage(error)}${hint}`);
        process.exit(1);
    }
}

export const database = openDatabaseInDataDir();
