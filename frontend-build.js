import assets from "./assets.js";
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
const url = new URL(process.env.RENDER_ORIGIN);
if (
  url.protocol !== "https:" ||
  url.hostname === "localhost" ||
  url.pathname !== "/"
)
  throw Error("Set RENDER_ORIGIN to the Render HTTPS origin");
mkdirSync("frontend-dist", { recursive: true });
const page = readFileSync("public/index.html", "utf8");
if (!page.includes('fetch("/api/"')) throw Error("API base missing");
writeFileSync(
  "frontend-dist/index.html",
  page.replace(
    'fetch("/api/"',
    "fetch(" + JSON.stringify(url.origin + "/api/"),
  ),
);
for (const [url, file] of Object.entries(assets))
  copyFileSync(file, "frontend-dist/" + url);
