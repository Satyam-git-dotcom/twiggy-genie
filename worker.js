import html from "./public/index.html";
import { handle } from "./server.js";
export default { fetch: (request, env) => handle(request, env.DB, html) };
