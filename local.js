import assets from "./assets.js";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { handle } from "./server.js";
import { pool, postgres, schema } from "./postgres.js";
function sqlite() {
  const db = new DatabaseSync(process.env.DB_FILE || "twiggy.sqlite");
  if (!db.prepare("SELECT name FROM sqlite_master WHERE name='users'").get())
    db.exec(readFileSync("drizzle/0000.sql", "utf8"));
  db.exec(readFileSync("drizzle/0001.sql", "utf8"));
  const adapter = {
    prepare(q) {
      return {
        bind(...params) {
          const stmt = db.prepare(q);
          return {
            first: () => stmt.get(...params),
            all: () => ({ results: stmt.all(...params) }),
            run: () => ({ meta: stmt.run(...params) }),
          };
        },
      };
    },
  };
  return adapter;
}
if (process.env.RENDER && !process.env.DATABASE_URL)
  throw Error("Render requires DATABASE_URL");
const client = process.env.DATABASE_URL ? pool(process.env.DATABASE_URL) : null;
if (client) {
  try {
    await client.query(schema);
  } catch (e) {
    console.error("Database connection failed", e.code || "configuration");
    process.exit(1);
  }
}
const phase = process.env.CUTOVER_PHASE;
if (phase === "import") {
  const { restore } = await import("./import-data.js");
  const resp = await fetch(
    "https://twiggy-genie-sv26.freshazalea1.chatgpt.site/internal/frozen-snapshot",
    {
      method: "POST",
      headers: { "x-migration-key": process.env.MIGRATION_KEY },
      redirect: "error",
    },
  );
  if (!resp.ok) throw Error("Snapshot unavailable");
  const c = await client.connect();
  try {
    console.log("Imported counts", await restore(c, await resp.json()));
  } catch {
    console.error("Import aborted");
    process.exit(1);
  } finally {
    c.release();
  }
}
if (phase === "stage") {
  process.env.DB_FILE = ":memory:";
  const { plan } = await import("./planner.js");
  const result = await plan(
    "I've got a sweet tooth",
    { lines: {} },
    process.env,
  );
  console.log(
    "Planner preflight",
    result.source,
    result.intent,
    result.text.includes("dessert"),
  );
}
const adapter =
  phase === "stage" ? sqlite() : client ? postgres(client) : sqlite();
const app = express();
app.get("/healthz", async (req, res) => {
  if (client) await client.query("SELECT 1");
  res.json({ ok: true });
});
app.use((req, res, next) => {
  if (
    phase === "stage" &&
    !req.path.startsWith("/mcp") &&
    !["/api/eval/token", "/api/chat", "/api/view_cart"].includes(req.path)
  )
    return res.sendStatus(503);
  if (phase === "import") return res.sendStatus(503);

  if (
    process.env.FRONTEND_ORIGIN &&
    req.get("origin") === process.env.FRONTEND_ORIGIN &&
    req.path.startsWith("/api/")
  ) {
    res.set({
      "Access-Control-Allow-Origin": process.env.FRONTEND_ORIGIN,
      "Access-Control-Allow-Headers":
        "Content-Type, X-Twiggy-Session, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      Vary: "Origin",
    });
    if (req.method === "OPTIONS") return res.sendStatus(204);
  }
  next();
});
for (const [url, file] of Object.entries(assets))
  app.get("/" + url, (_, res) => res.sendFile(file, { root: process.cwd() }));
app.use(express.raw({ type: () => true, limit: "64kb" }));
app.use(async (req, res) => {
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  const r = await handle(
    new Request(
      (req.headers["x-forwarded-proto"] === "https" ? "https" : req.protocol) +
        "://" +
        req.headers.host +
        req.originalUrl,
      {
        method: req.method,
        headers: req.headers,
        body: req.body?.length ? req.body : undefined,
        signal: abort.signal,
      },
    ),
    adapter,
    readFileSync("public/index.html", "utf8"),
    process.env,
  );
  res.status(r.status).set(Object.fromEntries(r.headers));
  if (r.body) Readable.fromWeb(r.body).pipe(res);
  else res.end();
});
export const server = app.listen(Number(process.env.PORT ?? 3030), () =>
  console.log("http://localhost:" + server.address().port),
);
