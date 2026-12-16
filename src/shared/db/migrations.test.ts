import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { migrations } from "./schema.ts";

const releasedMigrationHashes = [
    "9684643d32aaed58d52e546a944d9c0902273c9a97b785747a357b8baaf9b53a",
    "f4fd2ff726db4c7a1280b28f30f921c4dc625245112f945cd2a71d79b3a41875",
    "9ce8b79aa19905515253ef923e5b8e0701ea65d556894c523dcf36cdeefbacb9",
    "65f7743351cfb87477e99e16404876151c887c8dd84fd053b3bf432bc2e06e72",
    "e061adeacbaf8bc342a1f769d3d24d7bc40cb3d7f679c44d64c8b36027a5d8d8",
];

const hashOf = (migration: string) => createHash("sha256").update(migration).digest("hex");

describe("migrations", () => {
    test("none that has been released is edited or removed: append a new migration instead", () => {
        expect(migrations.slice(0, releasedMigrationHashes.length).map(hashOf)).toEqual(releasedMigrationHashes);
    });
});
