import html from "./public/index.html";
import { handle } from "./server.js";
import assets from "browser-assets";
export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (!Object.hasOwn(assets, path)) return handle(request, env.DB, html, env);
    const ext = path.split(".").pop();
    const payload =
      ext === "jpg"
        ? Uint8Array.from(atob(assets[path]), (x) => x.charCodeAt(0))
        : assets[path];
    return new Response(payload, {
      headers: {
        "Content-Type": {
          js: "text/javascript",
          jpg: "image/jpeg",
          css: "text/css",
          txt: "text/plain",
        }[ext],
      },
    });
  },
};
