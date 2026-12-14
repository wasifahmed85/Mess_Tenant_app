/** Local PostgreSQL for development, without installing anything system-wide. */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const databaseDir = fileURLToPath(new URL("../.pgdata", import.meta.url));
const pg = new EmbeddedPostgres({
  databaseDir,
  user: "messmate",
  password: "messmate-local",
  port: 54329,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});

const fresh = !existsSync(databaseDir);
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase("messmate");
console.log("PostgreSQL ready on port 54329. Press Ctrl+C to stop.");

for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void pg.stop().then(() => process.exit(0)));
setInterval(() => {}, 1 << 30);
