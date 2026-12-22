import express from "express";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { handle } from "./server.js";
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
const app = express();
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
