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
if (client) await client.query(schema);
const adapter = client ? postgres(client) : sqlite();
const app = express();
app.get("/healthz", async (req, res) => {
  if (client) await client.query("SELECT 1");
  res.json({ ok: true });
});
app.use((req, res, next) => {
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
app.get("/food.jpg", (req, res) =>
  res.sendFile("public/food.jpg", { root: process.cwd() }),
);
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
