import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
mkdirSync("dist/server", { recursive: true });
mkdirSync("dist/.openai", { recursive: true });
copyFileSync(".openai/hosting.json", "dist/.openai/hosting.json");
writeFileSync(
  "dist/server/index.js",
  "const html=" +
    JSON.stringify(readFileSync("index.html", "utf8")) +
    ";\n" +
    readFileSync("worker.js", "utf8").replace(/^import html.*$/m, ""),
);
