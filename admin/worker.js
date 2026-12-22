import html from "./index.html";
const headers = {
  "cache-control": "private, no-store",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const email = req.headers.get("oai-authenticated-user-email");
    const deny = () =>
      new Response("Owner access required", { status: 403, headers });
    if (
      !env.OWNER_EMAIL ||
      !env.ADMIN_KEY ||
      !req.headers.get("oai-authenticated-user-id") ||
      !email ||
      email.toLowerCase() !== env.OWNER_EMAIL.toLowerCase()
    )
      return deny();
    if (url.pathname === "/" && req.method === "GET")
      return new Response(html, {
        headers: { ...headers, "content-type": "text/html;charset=utf-8" },
      });
    if (
      url.pathname !== "/report" ||
      req.method !== "POST" ||
      req.headers.get("origin") !== url.origin ||
      req.headers.get("x-admin-read") !== "1"
    )
      return deny();
    try {
      const { page } = await req.json();
      if (!Number.isSafeInteger(page) || page < 0 || page > 100000)
        return deny();
      const r = await fetch(
        (env.REPORT_ORIGIN ||
          "https://twiggy-genie-sv26.freshazalea1.chatgpt.site") +
          "/internal/account-report",
        {
          method: "POST",
          redirect: "error",
          headers: {
            "content-type": "application/json",
            "x-twiggy-admin": env.ADMIN_KEY,
          },
          body: JSON.stringify({ page }),
        },
      );
      if (!r.ok) throw Error();
      return Response.json(await r.json(), { headers });
    } catch {
      return new Response("Report unavailable", { status: 503, headers });
    }
  },
};
