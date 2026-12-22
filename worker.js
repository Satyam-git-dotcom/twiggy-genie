import html from "./public/index.html";
import food from "./public/food.jpg";
import { handle } from "./server.js";
export default {
  fetch: (request, env) =>
    new URL(request.url).pathname === "/food.jpg"
      ? new Response(food, {
          headers: {
            "Content-Type": "image/jpeg",
            "Cache-Control": "public,max-age=86400",
          },
        })
      : handle(request, env.DB, html, env),
};
