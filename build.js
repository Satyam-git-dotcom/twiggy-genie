import assets from "./assets.js";
import { readFileSync } from "node:fs";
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
  plugins: [
    {
      name: "client-files",
      setup(builder) {
        builder.onResolve({ filter: /^browser-assets$/ }, () => ({
          path: "all",
          namespace: "browser-assets",
        }));
        builder.onLoad({ filter: /.*/, namespace: "browser-assets" }, () => ({
          contents:
            "export default " +
            JSON.stringify(
              Object.fromEntries(
                Object.entries(assets).map(([url, path]) => [
                  "/" + url,
                  readFileSync(path, url.endsWith(".jpg") ? "base64" : "utf8"),
                ]),
              ),
            ),
        }));
      },
    },
  ],
  loader: { ".html": "text", ".jpg": "binary", ".css": "text", ".txt": "text" },
});
cpSync("drizzle", "dist/drizzle", { recursive: true });
if (existsSync(".openai/hosting.json"))
  cpSync(".openai/hosting.json", "dist/.openai/hosting.json");
