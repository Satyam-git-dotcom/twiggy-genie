import { groupOrder } from "./group.js";
import { interpret, localReply } from "./language.js";
import { audit } from "./audit.js";
import { plan } from "./planner.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport as Transport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { zodToJsonSchema as schema } from "zod-to-json-schema";
import { specs, execute, profile, check } from "./commerce.js";
import { genie } from "./genie.js";
const tools = Object.entries(specs).map(
  ([name, [description, input, out]]) => ({
    name,
    description,
    inputSchema: schema(z.object(input).strict()),
    outputSchema: { type: "object", ...schema(out, { $refStrategy: "none" }) },
  }),
);
const message = (e) =>
  e instanceof z.ZodError
    ? "Invalid input: " +
      e.issues.map((i) => i.path.join(".") + " " + i.message).join(", ")
    : e.message;
async function mcp(request, run) {
  const server = new Server(
    { name: "twiggy", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      const result = await run(params.name, params.arguments ?? {});
      return {
        structuredContent: result,
        content: [{ type: "text", text: JSON.stringify(result) }],
      };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: message(e) }] };
    }
  });
  const t = new Transport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(t);
  return t.handleRequest(request);
}
const bytes = new TextEncoder(),
  hex = (b) =>
    Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join(
      "",
    );
const digest = async (x) =>
  hex(await crypto.subtle.digest("SHA-256", bytes.encode(x)));
async function password(x, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    bytes.encode(x),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: bytes.encode(salt),
        iterations: 100000,
      },
      key,
      256,
    ),
  );
}
const json = (body) =>
  Response.json(body, { headers: { "cache-control": "no-store" } });
export async function handle(req, db, html, config = {}) {
  const url = new URL(req.url),
    route = url.pathname.replace(/^\/v1(?=\/)/, ""),
    path = route === "/mcp/" || route === "/api/mcp" ? "/mcp" : route,
    sql = (q, ...params) => db.prepare(q).bind(...params);
  try {
    if (path === "/admin")
      return Response.redirect(
        "https://twiggy-admin-sv26.freshazalea1.chatgpt.site/",
        302,
      );
    if (path === "/internal/account-report") {
      try {
        return await audit(req, db, config.ADMIN_DIGEST, digest);
      } catch {
        return Response.json({ error: "Report unavailable" }, { status: 503 });
      }
    }
    if (path === "/")
      return new Response(html, {
        headers: {
          "content-type": "text/html;charset=utf-8",
          "x-frame-options": "DENY",
        },
      });
    if (
      req.headers.get("origin") &&
      req.headers.get("origin") !== url.origin &&
      req.headers.get("origin") !== config.FRONTEND_ORIGIN &&
      path !== "/mcp"
    )
      return new Response(null, { status: 403 });
    if (req.method !== "POST" && path !== "/api/profile")
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    const body =
      path === "/mcp" || req.method !== "POST" ? {} : await req.json();
    if (["/api/eval/token", "/api/signup", "/api/login"].includes(path)) {
      const test = path === "/api/eval/token";
      const email = test
        ? null
        : z.string().email().max(254).parse(body.email).toLowerCase();
      const pass = test
        ? null
        : z.string().min(8).max(128).parse(body.password);
      let id = crypto.randomUUID();
      if (path === "/api/login") {
        const row = await sql(
          "SELECT id,password FROM users WHERE email=?",
          email,
        ).first();
        const hash = await password(pass, row?.id ?? id);
        check(row && hash === row.password, "Incorrect credentials");
        id = row.id;
      } else {
        const state = {
          profile: profile.parse(test ? body : body.profile),
          lines: {},
          orders: [],
        };
        const result = await sql(
          "INSERT OR IGNORE INTO users(id,email,password,state) VALUES(?,?,?,?)",
          id,
          email,
          test ? null : await password(pass, id),
          JSON.stringify(state),
        ).run();
        check(result.meta.changes, "Email already registered");
      }
      const token = crypto.randomUUID() + crypto.randomUUID();
      await sql(
        "INSERT INTO sessions VALUES(?,?,?)",
        await digest(token),
        id,
        Date.now() + 86400000,
      ).run();
      if (!test)
        await sql(
          "INSERT INTO account_events(owner,kind,occurred) VALUES(?,?,?)",
          id,
          path === "/api/login" ? "login" : "signup",
          Date.now(),
        ).run();
      return json({ token });
    }
    const token = (
      (path !== "/mcp" && req.headers.get("X-Twiggy-Session")) ||
      req.headers.get("authorization")
    )?.match(/^Bearer (.+)$/i)?.[1];
    const key = token && (await digest(token));
    const row =
      key &&
      (await sql(
        "SELECT id,state,revision FROM users JOIN sessions ON owner=id WHERE digest=? AND expires>?",
        key,
        Date.now(),
      ).first());
    if (!row)
      return Response.json(
        { error: "Sign in again" },
        { status: 401, headers: { "WWW-Authenticate": "Bearer" } },
      );
    const s = JSON.parse(row.state);
    async function save() {
      const state = JSON.stringify(s);
      if (state === row.state) return;
      const r = await sql(
        "UPDATE users SET state=?, revision=revision+1 WHERE id=? AND revision=?",
        state,
        row.id,
        row.revision,
      ).run();
      check(
        r.meta.changes,
        "Cart changed concurrently. Refresh and try again.",
      );
    }
    function run(name, args) {
      check(Object.hasOwn(specs, name), "Unknown tool");
      return specs[name][2].parse(execute(s, name, args));
    }
    async function commit(name, args) {
      const out = run(name, args);
      await save();
      return out;
    }
    if (path === "/api/group")
      return json(await groupOrder(body, { s, row, sql, save, digest }));
    if (path === "/mcp") return await mcp(req, commit);
    if (path === "/api/logout") {
      await sql("DELETE FROM sessions WHERE digest=?", key).run();
      await sql(
        "INSERT INTO account_events(owner,kind,occurred) SELECT id,'logout',? FROM users WHERE id=? AND email IS NOT NULL",
        Date.now(),
        row.id,
      ).run();
      return json({ ok: true });
    }
    if (path === "/api/profile") {
      if (req.method === "POST") {
        s.profile = profile.parse(body);
        s.lines = {};
        delete s.group;
        s.pending = s.chat = s.preferences = null;
        await save();
      }
      return json(s.profile);
    }
    if (path === "/api/chat") {
      const input = z.string().trim().min(1).max(500).parse(body.message);
      return new Response(
        new ReadableStream({
          async start(controller) {
            const emit = (x) =>
              controller.enqueue(
                bytes.encode("data: " + JSON.stringify(x) + "\n\n"),
              );
            try {
              async function call(name, args = {}) {
                emit({ tool: name, args });
                const resp = await mcp(
                  new Request(url.origin + "/mcp", {
                    method: "POST",
                    headers: {
                      "content-type": "application/json",
                      accept: "application/json, text/event-stream",
                    },
                    body: JSON.stringify({
                      jsonrpc: "2.0",
                      id: 1,
                      method: "tools/call",
                      params: { name, arguments: args },
                    }),
                  }),
                  run,
                );
                const { result, error } = await resp.json();
                check(
                  result && !result.isError,
                  error?.message || result?.content[0].text,
                );
                return result.structuredContent;
              }
              const translated = interpret(input);
              const decision = await plan(translated, s, config, body.plan);
              emit({
                planner: decision.source,
                intent: decision.intent,
                usage: decision.usage,
              });
              const reply = await genie(decision.text, s, call);
              const cart = await call("view_cart");
              await save();
              emit({ cart, kind: reply.kind, order: reply.order });
              for (const chunk of localReply(
                reply,
                body.language === "hi" ||
                  /[अ-ह]|\b(kuch|haan|dikhao|chahiye|karo|mujhe|mat|andar)\b/i.test(
                    input,
                  ),
              ).match(/\S+\s*/g) || []) {
                emit({ chunk });
                await new Promise((resolve) => setTimeout(resolve, 14));
              }
            } catch (e) {
              emit({ error: message(e) });
            } finally {
              controller.close();
            }
          },
        }),
        {
          headers: {
            "content-type": "text/event-stream",
            "cache-control": "no-store",
          },
        },
      );
    }
    if (path === "/api/events") {
      const id = body.order_id;
      return new Response(
        new ReadableStream({
          async start(c) {
            let last;
            try {
              while (!req.signal.aborted) {
                const current = await sql(
                  "SELECT state FROM users WHERE id=?",
                  row.id,
                ).first();
                const o = execute(JSON.parse(current.state), "track_order", {
                  order_id: id,
                });
                if (last !== o.status) {
                  last = o.status;
                  c.enqueue(
                    bytes.encode("data: " + JSON.stringify(o) + "\n\n"),
                  );
                }
                if (["DELIVERED", "CANCELLED"].includes(last)) break;
                await new Promise((resolve) => setTimeout(resolve, 2000));
              }
            } finally {
              c.close();
            }
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    }
    return json(await commit(path.replace(/^\/api\//, ""), body));
  } catch (e) {
    return Response.json({ error: message(e) }, { status: 400 });
  }
}
