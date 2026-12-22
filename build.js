import { build } from "esbuild";
import { cpSync, existsSync } from "node:fs";
await build({
  entryPoints: ["worker.js"],
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  outfile: "dist/server/index.js",
  minify: true,
  loader: { ".html": "text", ".jpg": "binary" },
});
cpSync("drizzle", "dist/drizzle", { recursive: true });
if (existsSync(".openai/hosting.json"))
  cpSync(".openai/hosting.json", "dist/.openai/hosting.json");
