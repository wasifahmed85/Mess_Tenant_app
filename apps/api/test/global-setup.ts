import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";

const PORT = 54330;

/** A throwaway PostgreSQL server, migrated with the real migration files. */
export default async function setup() {
  const databaseDir = mkdtempSync(join(tmpdir(), "messmate-pg-"));
  const pg = new EmbeddedPostgres({
    databaseDir,
    user: "messmate",
    password: "messmate-test",
    port: PORT,
    persistent: false,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("messmate_test");
  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: `postgresql://messmate:messmate-test@localhost:${PORT}/messmate_test` },
    stdio: "pipe",
  });
  return async () => {
    await pg.stop();
    rmSync(databaseDir, { recursive: true, force: true });
  };
}
