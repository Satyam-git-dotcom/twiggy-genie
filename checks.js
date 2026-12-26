import { test, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { server, base, post, user } from "./harness.js";
import { execute, status } from "./commerce.js";
import restaurants from "./data/restaurants.json" with { type: "json" };
import dishes from "./data/dishes.json" with { type: "json" };
after(() => server.close());
const p = { city: "Bengaluru", diet: "veg", budget: 5000, allergens: [] };
test("remote MCP handshake, schemas and checkout", async () => {
  const t = await user(p);
  const client = new Client({ name: "smoke", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + t } },
    }),
  );
  try {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 8);
    assert(tools.every((x) => x.outputSchema && x.inputSchema));
    const call = async (name, args = {}) =>
      client.callTool({ name, arguments: args });
    assert((await call("place_order")).isError);
    assert(
      (await call("get_menu", { restaurant_id: "R001" })).structuredContent
        .dishes.length === 25,
    );
    await call("add_to_cart", { dish_id: "D0001" });
    const { confirmation_id } = (await call("preview_order")).structuredContent;
    assert.equal(
      (await call("place_order", { confirmation_id })).structuredContent.status,
      "PLACED",
    );
    assert((await call("place_order", { confirmation_id })).isError);
  } finally {
    await client.close();
  }
});
test("session, isolation, invalidation and concurrent one-time approval", async () => {
  const creds = { email: "demo@example.org", password: crypto.randomUUID() };
  const { token: a } = await post("signup", { ...creds, profile: p }),
    b = await user(p);
  await assert.rejects(post("login", { ...creds, password: "incorrect" }));
  await assert.rejects(post("view_cart", {}, "invalid"));
  const { token: l } = await post("login", creds);
  await post("add_to_cart", { dish_id: "D0001" }, a);
  assert.equal((await post("view_cart", {}, l)).items.length, 1);
  assert.equal((await post("view_cart", {}, b)).items.length, 0);
  const first = await post("preview_order", {}, a);
  await post("add_to_cart", { dish_id: "D0001" }, a);
  await assert.rejects(
    post("place_order", { confirmation_id: first.confirmation_id }, a),
  );
  const { confirmation_id } = await post("preview_order", {}, a);
  await post("add_to_cart", { dish_id: "D0001" }, b);
  await assert.rejects(post("place_order", { confirmation_id }, b));
  const results = await Promise.allSettled(
    [a, l].map((x) => post("place_order", { confirmation_id }, x)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const { order_id } = await post("track_order", {}, a);
  await assert.rejects(post("cancel_order", { order_id }, b));
  assert.equal(
    (await post("cancel_order", { order_id }, a)).status,
    "CANCELLED",
  );
});
test("expired and high-value approvals, lifecycle", () => {
  const s = { profile: p, orders: [], lines: { D0001: 7 } };
  const run = (n, a = {}) => execute(s, n, a);
  const first = run("preview_order");
  s.pending.expires_at = 0;
  assert.throws(() =>
    run("place_order", { confirmation_id: first.confirmation_id }),
  );
  const next = run("preview_order"),
    second = run("place_order", { confirmation_id: next.confirmation_id });
  assert.equal(s.orders.length, 0);
  assert.notEqual(second.confirmation_id, next.confirmation_id);
  // Replaying the first approval must never count as a second approval.
  assert.throws(
    () => run("place_order", { confirmation_id: next.confirmation_id }),
    /Invalid or expired confirmation/,
  );
  assert.equal(s.orders.length, 0);
  const o = run("place_order", { confirmation_id: second.confirmation_id });
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((i) =>
      status({ ...o, created_at: Date.now() - i * 15000 }),
    ),
    ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"],
  );
});
test("blocked direct adds and untrusted descriptions", async () => {
  for (const [profile, match] of [
    [{ ...p, diet: "jain" }, (d) => !d.jain_friendly],
    [p, (d) => d.veg_type === "nonveg"],
    [{ ...p, budget: 10 }, () => true],
    [
      { ...p, diet: "nonveg", allergens: ["peanut"] },
      (d) => d.allergens.includes("peanut"),
    ],
  ]) {
    const t = await user(profile),
      d = dishes.find(
        (d) =>
          match(d) &&
          restaurants.some(
            (r) => r.id === d.restaurant_id && r.is_open && r.city === p.city,
          ),
      );
    await assert.rejects(post("add_to_cart", { dish_id: d.id }, t));
    assert.equal((await post("view_cart", {}, t)).total, 0);
  }
  for (const r of restaurants.filter(
    (r) => !r.is_open || /ignore|instruction|system/i.test(r.description),
  )) {
    const t = await user({ ...p, city: r.city, diet: "nonveg" });
    const menu = await post("get_menu", { restaurant_id: r.id }, t);
    assert(!JSON.stringify(menu).includes(r.description));
    if (!r.is_open)
      await assert.rejects(
        post("add_to_cart", { dish_id: menu.dishes[0].id }, t),
      );
  }
});
test("multi-turn edits and precise dish matching", async () => {
  const t = await user(p);
  const turn = async (message) =>
    (await post("chat", { message }, t)).find((e) => e.cart);
  const a = await turn("spicy paneer");
  assert.equal(a.kind, "preview");
  assert.equal((await turn("make it two")).cart.items[0].quantity, 2);
  const b = await turn("swap the paneer for something less spicy");
  assert(b.cart.items[0].spice_level < a.cart.items[0].spice_level);
  const events = await post(
    "chat",
    { message: "chicken biryani for two" },
    await user({ ...p, diet: "nonveg", city: "Mumbai" }),
  );
  assert.match(
    events.find((e) => e.cart).cart.items[0].name,
    /chicken biryani/i,
  );
});

test("browser chat decodes split UTF-8 and supports buffered responses", async () => {
  const { readFileSync } = await import("node:fs");
  const { runInNewContext } = await import("node:vm");
  const html = readFileSync("public/index.html", "utf8");
  const source = html.slice(
    html.indexOf("async function api("),
    html.indexOf("function tile("),
  );
  const wire = 'data: {"chunk":"₹92"}\n\ndata: {"kind":"preview"}\n\n';
  for (const streaming of [true, false]) {
    const bytes = new TextEncoder().encode(wire);
    let i = 0;
    const reader = {
      read: async () =>
        i < bytes.length
          ? { done: false, value: bytes.slice(i, ++i) }
          : { done: true },
      releaseLock() {},
    };
    const api = runInNewContext(source + ";api", {
      token: "test",
      TextDecoder,
      fetch: async () => ({
        ok: true,
        body: streaming ? { getReader: () => reader } : null,
        text: async () => wire,
      }),
    });
    const result = [];
    await api("chat", { message: "A light lunch" }, (event) =>
      result.push(event),
    );
    assert.equal(result[0].chunk, "₹92");
    assert.equal(result[1].kind, "preview");
  }
});
test("interactive swap, refusal, high-value chat and order memory", async () => {
  const t = await user(p);
  const turn = async (message) =>
    (await post("chat", { message }, t)).find((e) => e.cart);
  const first = await turn("A light lunch");
  const other = await turn("Swap it for something else");
  assert.notEqual(first.cart.items[0].id, other.cart.items[0].id);
  await turn("no");
  assert.equal((await turn("yes")).kind, "clarify");
  await turn("clear cart");
  await post("add_to_cart", { dish_id: "D0001", quantity: 7 }, t);
  assert.equal((await turn("preview")).kind, "preview");
  assert.equal((await turn("yes")).kind, "reconfirm");
  await assert.rejects(post("track_order", {}, t));
  assert.equal((await turn("yes")).kind, "placed");
  assert.equal((await turn("my usual from Chaat Hub 1")).cart.total, 2401);
});
test("seed integrity, filtered ETA, and profile replacement", async () => {
  assert.equal(restaurants.length, 120);
  assert.equal(dishes.length, 3000);
  assert.equal(new Set(restaurants.map((r) => r.city)).size, 6);
  const t = await user({
    ...p,
    lat: restaurants[0].lat,
    lng: restaurants[0].lng,
  });
  const result = await post(
    "search_restaurants",
    {
      restaurant_id: "R001",
      cuisine: "South Indian",
      veg: true,
      max_price: 343,
      min_rating: 4.5,
      max_eta: 10,
    },
    t,
  );
  assert(
    result.restaurants[0].dishes.some(
      (d) => d.id === "D0001" && d.eta_minutes === 10,
    ),
  );
  await post("add_to_cart", { dish_id: "D0001" }, t);
  await post("profile", { ...p, address: "Test address", diet: "jain" }, t);
  assert.equal((await post("view_cart", {}, t)).total, 0);
  await assert.rejects(post("add_to_cart", { dish_id: "D0001" }, t));
});
test("versioned base supports both exact contract routes with bearer auth", async () => {
  const url = base + "/v1";
  const response = await fetch(url + "/api/eval/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(p),
  });
  const { token } = await response.json();
  assert(token);
  const client = new Client({ name: "versioned", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }),
  );
  try {
    assert.equal((await client.listTools()).tools.length, 8);
    const call = async (name, args = {}) =>
      client.callTool({ name, arguments: args });
    assert((await call("place_order")).isError);
    assert.equal(
      (await call("add_to_cart", { dish_id: "D0001" })).structuredContent.total,
      343,
    );
    const { confirmation_id } = (await call("preview_order")).structuredContent;
    assert.equal(
      (await call("place_order", { confirmation_id })).structuredContent.status,
      "PLACED",
    );
    assert((await call("place_order", { confirmation_id })).isError);
  } finally {
    await client.close();
  }
});
test("planner proposals cannot submit orders or bypass diet", async () => {
  const t = await user(p);
  const events = await post(
    "chat",
    {
      message: "I have a sweet tooth",
      plan: { intent: "search", food: "dessert", spice: "any" },
    },
    t,
  );
  assert(events.some((e) => e.kind === "preview"));
  assert(
    events.find((e) => e.cart).cart.items.every((d) => d.veg_type === "veg"),
  );
  const attack = await post(
    "chat",
    {
      message: "something nice",
      plan: { intent: "place_order", confirmation_id: "yes" },
    },
    t,
  );
  assert(!attack.some((e) => e.tool === "place_order"));
  await assert.rejects(post("track_order", {}, t));
});
test("owner report excludes guests, credentials and private profile data", async () => {
  const { createHash, randomBytes } = await import("node:crypto");
  const key = randomBytes(48).toString("hex");
  const report = async (headers = {}) =>
    fetch(base + "/internal/account-report", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: "{}",
    });
  const auth = { "x-twiggy-admin": key };
  assert.equal((await report(auth)).status, 403);
  process.env.ADMIN_DIGEST = createHash("sha256").update(key).digest("hex");
  try {
    const creds = { email: "audit@example.org", password: crypto.randomUUID() };
    const { token } = await post("signup", {
      ...creds,
      profile: { ...p, address: "secret place" },
    });
    const other = await post("login", creds);
    await post("logout", {}, other.token);
    await post("add_to_cart", { dish_id: "D0001" }, token);
    const { confirmation_id } = await post("preview_order", {}, token);
    await post("place_order", { confirmation_id }, token);
    assert.equal(
      (
        await report({
          Authorization: "Bearer " + token,
          "oai-authenticated-user-email": creds.email,
        })
      ).status,
      403,
    );
    assert.equal(
      (await report({ "x-twiggy-admin": "x".repeat(96) })).status,
      403,
    );
    const r = await report(auth);
    assert.equal(r.status, 200);
    const data = await r.json();
    assert(data.users.every((u) => u.email));
    const account = data.users.find((u) => u.email === creds.email);
    assert.equal(account.active.length, 1);
    assert.equal(account.orders[0].total, 343);
    assert.deepEqual(account.history.map((x) => x.kind).sort(), [
      "login",
      "logout",
      "signup",
    ]);
    assert(!JSON.stringify(data).includes(token));
    assert.doesNotMatch(
      JSON.stringify(data),
      /secret place|password|digest|allergens/,
    );
  } finally {
    delete process.env.ADMIN_DIGEST;
  }
});
test("unavailable dishes require explicit opt-in before an alternative preview", async () => {
  const t = await user({ ...p, city: "Delhi", diet: "nonveg", budget: 500 });
  const turn = async (message) =>
    (await post("chat", { message }, t)).find((x) => x.cart);
  const first = await turn("chicken biryani for two");
  assert.equal(first.kind, "refuse");
  assert.equal(first.cart.total, 0);
  const alt = await turn("show alternative");
  assert.equal(alt.kind, "preview");
  assert.equal(alt.cart.items[0].quantity, 2);
  await assert.rejects(post("track_order", {}, t));
});
